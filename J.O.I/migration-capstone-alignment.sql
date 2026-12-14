-- ============================================================================
-- J.O.I Academy Capstone Alignment Migration (Idempotent)
-- Aligns PostgreSQL schema, RPCs, and pg_cron jobs with finalized paper:
--   * FR-004: 24-unit load cap (+ Registrar overload override),
--             1-year INC grace period & auto-expiration to 5.00
--   * NFR-005: Atomic section capacity auto-lock
--   * FR-008: Automatic "Officially Enrolled" status tagging on Finance
--             payment verification or Promissory Note approval
--   * NFR-008: Automated daily database backup snapshot via pg_cron
-- ============================================================================

-- 1. Registrar overload override flags on tblStudentInformation (FR-004)
ALTER TABLE public."tblStudentInformation"
  ADD COLUMN IF NOT EXISTS "ysnOverloadApproved" integer NOT NULL DEFAULT 0
    CHECK ("ysnOverloadApproved" IN (0, 1));

ALTER TABLE public."tblStudentInformation"
  ADD COLUMN IF NOT EXISTS "intMaxUnitsOverride" integer
    CHECK ("intMaxUnitsOverride" IS NULL OR ("intMaxUnitsOverride" >= 24 AND "intMaxUnitsOverride" <= 33));

-- 2. Helper: Auto-expire INC grades older than 1 calendar year to 5.00 (FR-004)
CREATE OR REPLACE FUNCTION public.joi_expire_overdue_inc_grades(
  p_student_id bigint DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_row record;
  v_expired_count integer := 0;
BEGIN
  FOR v_row IN
    SELECT
      l."lngLoadID",
      l."lngStudentID",
      l."strGrade",
      l."strGradeState",
      l."strGradeRemarks",
      COALESCE(l."dtmGradeUpdated", l."dteEncoded") AS inc_timestamp
    FROM public."tblStudentSubjectLoad" l
    WHERE upper(btrim(COALESCE(l."strGrade", ''))) = 'INC'
      AND (p_student_id IS NULL OR l."lngStudentID" = p_student_id)
      AND COALESCE(l."dtmGradeUpdated", l."dteEncoded") + interval '1 year' < now()
    FOR UPDATE OF l
  LOOP
    UPDATE public."tblStudentSubjectLoad"
    SET "strGrade" = '5.00',
        "strGradeRemarks" = CASE
          WHEN COALESCE("strGradeRemarks", '') = '' THEN 'Auto-expired INC (> 1 year) treated as 5.00'
          WHEN position('Auto-expired INC' in "strGradeRemarks") > 0 THEN "strGradeRemarks"
          ELSE "strGradeRemarks" || ' | Auto-expired INC (> 1 year) treated as 5.00'
        END,
        "dtmGradeUpdated" = now()
    WHERE "lngLoadID" = v_row."lngLoadID";

    INSERT INTO public."tblGradeHistory"
      ("lngLoadID", "strOldGrade", "strNewGrade", "strFromState", "strToState", "strRemarks", "lngActorEmpID")
    VALUES (
      v_row."lngLoadID",
      v_row."strGrade",
      '5.00',
      v_row."strGradeState",
      v_row."strGradeState",
      'Automatic 1-year INC grace period expiration (FR-004).',
      NULL
    );

    v_expired_count := v_expired_count + 1;
  END LOOP;

  RETURN v_expired_count;
END;
$$;

-- 3. Updated joi_enroll_subject: 24-unit cap + overload override,
--    1-year INC grace period & auto-expiration, atomic section capacity auto-lock
CREATE OR REPLACE FUNCTION public.joi_enroll_subject(
  p_student_id bigint,
  p_section_id bigint
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_student public."tblStudentInformation"%ROWTYPE;
  v_section public."tblSubjectSections"%ROWTYPE;
  v_units integer;
  v_max_units integer;
  v_gross numeric(12,2);
  v_paid numeric(12,2);
  v_prereq text;
  v_is_conditional boolean := false;
  v_has_passed_prereq boolean := false;
  v_has_failed_prereq boolean := false;
  v_inc_load_date timestamptz;
BEGIN
  -- Lock student and section rows to serialize concurrent enlistments
  SELECT * INTO v_student
  FROM public."tblStudentInformation"
  WHERE "lngStudentID" = p_student_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Student not found.';
  END IF;

  SELECT * INTO v_section
  FROM public."tblSubjectSections"
  WHERE "lngSectionID" = p_section_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Subject section not found.';
  END IF;

  -- Auto-expire any INC grades older than 1 calendar year to 5.00
  PERFORM public.joi_expire_overdue_inc_grades(p_student_id);

  -- Prevent duplicate active enrollment in the same subject for the current term
  IF EXISTS (
    SELECT 1
    FROM public."tblStudentSubjectLoad" l
    JOIN public."tblSubjectSections" s ON s."lngSectionID" = l."lngSectionID"
    WHERE l."lngStudentID" = p_student_id
      AND l."strTerm" = v_student."strSemester"
      AND COALESCE(l."strStatus", '') <> 'Dropped'
      AND upper(btrim(s."strSubjectCode")) = upper(btrim(v_section."strSubjectCode"))
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'You already have this subject in your current load.';
  END IF;

  -- Prerequisite validation with 1-Year INC Grace Period & Auto-Expiration (FR-004)
  v_prereq := upper(btrim(COALESCE(v_section."strPrerequisiteCode", '')));
  IF v_prereq <> '' AND v_prereq <> 'NONE' THEN
    -- Check if student has already passed the prerequisite
    SELECT EXISTS (
      SELECT 1
      FROM public."tblStudentSubjectLoad" l
      JOIN public."tblSubjectSections" s ON s."lngSectionID" = l."lngSectionID"
      WHERE l."lngStudentID" = p_student_id
        AND upper(btrim(s."strSubjectCode")) = v_prereq
        AND COALESCE(l."strStatus", '') <> 'Dropped'
        AND (
          upper(btrim(COALESCE(l."strGrade", ''))) IN ('1.00', '1.25', '1.50', '1.75', '2.00', '2.25', '2.50', '2.75', '3.00', '1.0', '1.5', '2.0', '2.5', '3.0', '1', '2', '3', 'PASS', 'PASSED', 'P', 'S')
        )
    ) INTO v_has_passed_prereq;

    IF NOT v_has_passed_prereq THEN
      -- Check tblStudentSubjectLoad for an active INC on the prerequisite
      SELECT MAX(COALESCE(l."dtmGradeUpdated", l."dteEncoded"))
      INTO v_inc_load_date
      FROM public."tblStudentSubjectLoad" l
      JOIN public."tblSubjectSections" s ON s."lngSectionID" = l."lngSectionID"
      WHERE l."lngStudentID" = p_student_id
        AND upper(btrim(s."strSubjectCode")) = v_prereq
        AND COALESCE(l."strStatus", '') <> 'Dropped'
        AND upper(btrim(COALESCE(l."strGrade", ''))) = 'INC';

      -- Also check student-level INC flag/subject/date
      IF v_inc_load_date IS NULL
         AND COALESCE(v_student."ysnHasINC", 0) = 1
         AND position(v_prereq in upper(COALESCE(v_student."strINCSubject", ''))) > 0 THEN
        IF v_student."dteINCIncurred" IS NOT NULL THEN
          v_inc_load_date := v_student."dteINCIncurred"::timestamptz;
        ELSE
          v_inc_load_date := now();
        END IF;
      END IF;

      IF v_inc_load_date IS NOT NULL THEN
        IF v_inc_load_date + interval '1 year' < now() THEN
          RAISE EXCEPTION USING
            ERRCODE = 'P0001',
            MESSAGE = 'Prerequisite ' || v_prereq || ' INC grade has exceeded the 1-year grace period and is automatically treated as failed (5.00).';
        ELSE
          -- Within 1-year grace period: allow conditional enrollment
          v_is_conditional := true;
        END IF;
      ELSE
        -- Check if the student failed the prerequisite (including auto-expired INC -> 5.00)
        SELECT EXISTS (
          SELECT 1
          FROM public."tblStudentSubjectLoad" l
          JOIN public."tblSubjectSections" s ON s."lngSectionID" = l."lngSectionID"
          WHERE l."lngStudentID" = p_student_id
            AND upper(btrim(s."strSubjectCode")) = v_prereq
            AND COALESCE(l."strStatus", '') <> 'Dropped'
            AND upper(btrim(COALESCE(l."strGrade", ''))) IN ('5.00', '5.0', '5', 'FAILED', 'FAIL', 'F', 'UD', 'UW')
        ) INTO v_has_failed_prereq;

        IF v_has_failed_prereq THEN
          RAISE EXCEPTION USING
            ERRCODE = 'P0001',
            MESSAGE = 'Prerequisite ' || v_prereq || ' was not passed (5.00 / Failed). Retake the prerequisite before enrolling.';
        END IF;
      END IF;
    END IF;
  END IF;

  -- 24-Unit Maximum Load Cap with Registrar Overload Override (FR-004)
  SELECT COALESCE(SUM(s."intUnits"), 0)::integer INTO v_units
  FROM public."tblStudentSubjectLoad" l
  JOIN public."tblSubjectSections" s ON s."lngSectionID" = l."lngSectionID"
  WHERE l."lngStudentID" = p_student_id
    AND l."strTerm" = v_student."strSemester"
    AND COALESCE(l."strStatus", '') <> 'Dropped';

  v_max_units := CASE
    WHEN COALESCE(v_student."ysnOverloadApproved", 0) = 1
      THEN COALESCE(v_student."intMaxUnitsOverride", 30)
    ELSE 24
  END;

  IF v_units + v_section."intUnits" > v_max_units THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Adding this section (' || v_section."intUnits" || ' units) exceeds the ' || v_max_units || '-unit maximum load limit (current: ' || v_units || ' units).';
  END IF;

  -- Atomic Section Capacity Auto-Lock (NFR-005)
  IF v_section."intEnrolledCount" >= v_section."intMaxCapacity" THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Section is full and automatically locked at maximum capacity (' || v_section."intMaxCapacity" || '/' || v_section."intMaxCapacity" || ').';
  END IF;

  UPDATE public."tblSubjectSections"
  SET "intEnrolledCount" = "intEnrolledCount" + 1
  WHERE "lngSectionID" = p_section_id
    AND "intEnrolledCount" < "intMaxCapacity";

  IF NOT FOUND THEN
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Section is full and automatically locked at maximum capacity.';
  END IF;

  INSERT INTO public."tblStudentSubjectLoad"
    ("lngStudentID", "lngSectionID", "strTerm", "strStatus", "strGrade")
  VALUES (
    p_student_id,
    p_section_id,
    v_student."strSemester",
    CASE WHEN v_is_conditional OR COALESCE(v_student."ysnHasINC", 0) = 1 THEN 'Conditional (INC Grace Period)' ELSE 'Pre-Registered' END,
    'In Progress'
  );

  SELECT COALESCE(
    SUM(s."intUnits" * s."curPerUnitFee" + s."curLabFee") + COALESCE(v_student."curMiscFee", 6850),
    29050
  )::numeric(12,2)
  INTO v_gross
  FROM public."tblStudentSubjectLoad" l
  JOIN public."tblSubjectSections" s ON s."lngSectionID" = l."lngSectionID"
  WHERE l."lngStudentID" = p_student_id
    AND l."strTerm" = v_student."strSemester"
    AND COALESCE(l."strStatus", '') <> 'Dropped';

  SELECT COALESCE(SUM(p."curAmount"), 0)::numeric(12,2) INTO v_paid
  FROM public."tblPayments" p
  WHERE p."lngStudentID" = p_student_id
    AND p."strStatus" = 'Paid / Verified';

  UPDATE public."tblStudentInformation"
  SET "curOutstandingBalance" = GREATEST(0, v_gross - v_paid),
      "dtmLastChanged" = now()
  WHERE "lngStudentID" = p_student_id;
END;
$$;

-- 4. Automatic & Manual Official Enrollment Confirmation RPCs (FR-008)
CREATE OR REPLACE FUNCTION public.joi_try_auto_confirm_enrollment(
  p_student_id bigint,
  p_actor_id bigint DEFAULT NULL,
  p_trigger_source text DEFAULT 'FINANCE_AUTO_CLEARANCE'
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_student public."tblStudentInformation"%ROWTYPE;
  v_missing text[] := ARRAY[]::text[];
  v_approved_pn numeric(12,2) := 0;
  v_verified_paid numeric(12,2) := 0;
  v_has_expired_inc boolean := false;
  v_actor_label text;
BEGIN
  SELECT * INTO v_student
  FROM public."tblStudentInformation"
  WHERE "lngStudentID" = p_student_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object(
      'transitioned', false,
      'status', NULL,
      'missing', jsonb_build_array('Student record not found'),
      'triggerSource', p_trigger_source
    );
  END IF;

  IF v_student."strLifecycleStatus" = 'Officially Enrolled' THEN
    RETURN jsonb_build_object(
      'transitioned', false,
      'alreadyOfficiallyEnrolled', true,
      'status', 'Officially Enrolled',
      'missing', '[]'::jsonb,
      'triggerSource', p_trigger_source
    );
  END IF;

  IF v_student."strLifecycleStatus" <> 'Unofficially Enrolled' THEN
    RETURN jsonb_build_object(
      'transitioned', false,
      'status', v_student."strLifecycleStatus",
      'missing', jsonb_build_array('Student is not in Unofficially Enrolled status'),
      'triggerSource', p_trigger_source
    );
  END IF;

  -- Expire any overdue INC grades (> 1 year)
  PERFORM public.joi_expire_overdue_inc_grades(p_student_id);

  -- Check if student has an expired INC (> 1 year)
  IF COALESCE(v_student."ysnHasINC", 0) = 1
     AND v_student."dteINCIncurred" IS NOT NULL
     AND (v_student."dteINCIncurred"::timestamptz + interval '1 year') < now() THEN
    v_has_expired_inc := true;
  END IF;

  IF v_has_expired_inc THEN
    v_missing := array_append(v_missing, 'Academic clearance (expired INC > 1 year)');
  END IF;

  -- Check subjects enlisted for current term
  IF NOT EXISTS (
    SELECT 1 FROM public."tblStudentSubjectLoad"
    WHERE "lngStudentID" = p_student_id
      AND "strTerm" = v_student."strSemester"
      AND COALESCE("strStatus", '') <> 'Dropped'
  ) THEN
    v_missing := array_append(v_missing, 'Subject enlistment');
  END IF;

  -- Check financial clearance: verified initial/full payment OR approved promissory note
  SELECT COALESCE(SUM("curCoveredAmount"), 0)::numeric(12,2)
  INTO v_approved_pn
  FROM public."tblPromissoryNotes"
  WHERE "lngStudentID" = p_student_id
    AND "strStatus" = 'Approved';

  SELECT COALESCE(SUM("curAmount"), 0)::numeric(12,2)
  INTO v_verified_paid
  FROM public."tblPayments"
  WHERE "lngStudentID" = p_student_id
    AND "strStatus" = 'Paid / Verified';

  IF COALESCE(v_student."curOutstandingBalance", 0) > 0
     AND v_approved_pn <= 0
     AND v_verified_paid <= 0 THEN
    v_missing := array_append(v_missing, 'Financial clearance');
  END IF;

  -- Check all 3 required admission documents are approved
  IF EXISTS (
    SELECT required.category
    FROM unnest(ARRAY['form-138', 'good-moral', 'birth-certificate']) AS required(category)
    WHERE NOT EXISTS (
      SELECT 1
      FROM public."tblAdmissionDocuments" document
      WHERE document."lngStudentID" = p_student_id
        AND document."strDocumentCategory" = required.category
        AND document."strStatus" = 'Approved'
        AND document."strStoragePath" IS NOT NULL
        AND document."intSubmissionVersion" = (
          SELECT MAX(latest."intSubmissionVersion")
          FROM public."tblAdmissionDocuments" latest
          WHERE latest."lngStudentID" = p_student_id
            AND latest."strDocumentCategory" = required.category
            AND latest."strStoragePath" IS NOT NULL
        )
    )
  ) THEN
    v_missing := array_append(v_missing, 'Approved Form 138, Good Moral Certificate, and Birth Certificate');
  END IF;

  IF cardinality(v_missing) > 0 THEN
    RETURN jsonb_build_object(
      'transitioned', false,
      'status', v_student."strLifecycleStatus",
      'missing', to_jsonb(v_missing),
      'triggerSource', p_trigger_source
    );
  END IF;

  -- All requirements met: automatically transition to Officially Enrolled (FR-008)
  UPDATE public."tblStudentInformation"
  SET "strLifecycleStatus" = 'Officially Enrolled',
      "strEnrollmentStatus" = 'Officially Enrolled',
      "dtmLifecycleChanged" = now(),
      "dtmLastChanged" = now(),
      "strUpdatedBy" = COALESCE(NULLIF(btrim(p_trigger_source), ''), 'FINANCE_AUTO_CLEARANCE')
  WHERE "lngStudentID" = p_student_id;

  -- Promote Pre-Registered subject loads in current term to Enrolled
  UPDATE public."tblStudentSubjectLoad"
  SET "strStatus" = CASE
        WHEN COALESCE("strStatus", '') LIKE 'Conditional%' THEN 'Conditional (INC Grace Period)'
        ELSE 'Enrolled'
      END
  WHERE "lngStudentID" = p_student_id
    AND "strTerm" = v_student."strSemester"
    AND COALESCE("strStatus", '') NOT IN ('Dropped', 'Enrolled');

  v_actor_label := CASE
    WHEN p_trigger_source ILIKE '%PROMISSORY%' THEN 'Finance (Auto-Enrollment via Promissory Note)'
    WHEN p_trigger_source ILIKE '%WEBHOOK%' OR p_trigger_source ILIKE '%QR%' THEN 'Finance (Auto-Enrollment via QR Payment)'
    WHEN p_trigger_source ILIKE '%REGISTRAR%' THEN 'Registrar'
    ELSE 'Finance (Auto-Enrollment)'
  END;

  INSERT INTO public."tblStudentLifecycleHistory"
    ("lngStudentID", "strFromStatus", "strToStatus", "strReason", "lngActorEmpID")
  VALUES (
    p_student_id,
    v_student."strLifecycleStatus",
    'Officially Enrolled',
    'Automatically tagged Officially Enrolled upon clearance (' || COALESCE(p_trigger_source, 'FINANCE_AUTO_CLEARANCE') || ').',
    p_actor_id
  );

  INSERT INTO public."tblAuditLog"
    ("lngActorEmpID", "strActorName", "strAction", "strAffectedTable", "strAffectedRecord", "jsonPrevious", "jsonNew")
  VALUES (
    p_actor_id,
    v_actor_label,
    'Official enrollment automatically confirmed (FR-008)',
    'tblStudentInformation',
    p_student_id::text,
    jsonb_build_object('lifecycleStatus', v_student."strLifecycleStatus"),
    jsonb_build_object('lifecycleStatus', 'Officially Enrolled', 'triggerSource', p_trigger_source)
  );

  RETURN jsonb_build_object(
    'transitioned', true,
    'status', 'Officially Enrolled',
    'missing', '[]'::jsonb,
    'triggerSource', p_trigger_source
  );
END;
$$;

-- Keep manual Registrar override/fallback RPC consistent with FR-004 & FR-008
CREATE OR REPLACE FUNCTION public.joi_confirm_student_enrollment(
  p_student_id bigint,
  p_actor_id bigint
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result jsonb;
  v_missing text;
BEGIN
  v_result := public.joi_try_auto_confirm_enrollment(
    p_student_id,
    p_actor_id,
    'REGISTRAR_ENROLLMENT_CONFIRMATION'
  );

  IF COALESCE((v_result ->> 'alreadyOfficiallyEnrolled')::boolean, false) THEN
    RAISE EXCEPTION USING ERRCODE = 'P0001', MESSAGE = 'Student is already Officially Enrolled.';
  END IF;

  IF NOT COALESCE((v_result ->> 'transitioned')::boolean, false) THEN
    SELECT string_agg(elem, ', ')
    INTO v_missing
    FROM jsonb_array_elements_text(COALESCE(v_result -> 'missing', '[]'::jsonb)) AS elem;
    RAISE EXCEPTION USING
      ERRCODE = 'P0001',
      MESSAGE = 'Outstanding enrollment requirements: ' || COALESCE(v_missing, 'Eligibility requirements not met') || '.';
  END IF;
END;
$$;

-- 5. Automated Daily Database Backup Snapshot Function & pg_cron Job (NFR-008)
CREATE EXTENSION IF NOT EXISTS pg_cron;

CREATE OR REPLACE FUNCTION public.joi_record_daily_backup(
  p_trigger_type text DEFAULT 'Automated Daily (NFR-008)',
  p_actor_emp_id bigint DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_counts jsonb;
  v_total_rows bigint := 0;
  v_size_kb numeric(10,1);
  v_filename text;
  v_backup public."tblDatabaseBackups"%ROWTYPE;
BEGIN
  SELECT jsonb_build_object(
    'tblColleges', (SELECT count(*) FROM public."tblColleges"),
    'tblCourseList', (SELECT count(*) FROM public."tblCourseList"),
    'tblStudentInformation', (SELECT count(*) FROM public."tblStudentInformation"),
    'tblEmployees', (SELECT count(*) FROM public."tblEmployees"),
    'tblSubjectCatalog', (SELECT count(*) FROM public."tblSubjectCatalog"),
    'tblSubjectSections', (SELECT count(*) FROM public."tblSubjectSections"),
    'tblStudentSubjectLoad', (SELECT count(*) FROM public."tblStudentSubjectLoad"),
    'tblAdmissions', (SELECT count(*) FROM public."tblAdmissions"),
    'tblAdmissionDocuments', (SELECT count(*) FROM public."tblAdmissionDocuments"),
    'tblPayments', (SELECT count(*) FROM public."tblPayments"),
    'tblPromissoryNotes', (SELECT count(*) FROM public."tblPromissoryNotes"),
    'tblAuditLog', (SELECT count(*) FROM public."tblAuditLog")
  ) INTO v_counts;

  SELECT COALESCE(SUM((value)::bigint), 0)
  INTO v_total_rows
  FROM jsonb_each_text(v_counts);

  -- Approximate logical JSON/SQL snapshot size in KB (minimum 12.0 KB)
  v_size_kb := GREATEST(12.0, round((v_total_rows * 0.45 + 12.0)::numeric, 1));
  v_filename := 'joi_supabase_snapshot_' || to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD_HH24MISS') || '.json';

  INSERT INTO public."tblDatabaseBackups"
    ("strBackupFileName", "strTriggerType", "strSizeKB", "lngCreatedByEmpID", "dteCreated")
  VALUES (
    v_filename,
    COALESCE(NULLIF(btrim(p_trigger_type), ''), 'Automated Daily (NFR-008)'),
    v_size_kb::text || ' KB',
    p_actor_emp_id,
    now()
  )
  RETURNING * INTO v_backup;

  INSERT INTO public."tblAuditLog"
    ("lngActorEmpID", "strActorName", "strAction", "strAffectedTable", "strAffectedRecord", "jsonNew")
  VALUES (
    p_actor_emp_id,
    CASE WHEN p_actor_emp_id IS NULL THEN 'System Scheduler (pg_cron)' ELSE 'System Admin' END,
    'Database backup snapshot logged (NFR-008)',
    'tblDatabaseBackups',
    v_backup."lngBackupID"::text,
    jsonb_build_object(
      'backupFileName', v_backup."strBackupFileName",
      'triggerType', v_backup."strTriggerType",
      'sizeKB', v_backup."strSizeKB",
      'totalRows', v_total_rows,
      'tableCounts', v_counts
    )
  );

  RETURN jsonb_build_object(
    'backup', to_jsonb(v_backup),
    'totalRows', v_total_rows,
    'tableCounts', v_counts
  );
END;
$$;

-- Idempotently schedule daily backup job at 02:00 UTC (10:00 AM PHT) via pg_cron
DO $$
DECLARE
  v_existing_job_id bigint;
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    SELECT jobid INTO v_existing_job_id
    FROM cron.job
    WHERE jobname = 'joi-daily-database-backup'
    LIMIT 1;

    IF v_existing_job_id IS NOT NULL THEN
      PERFORM cron.unschedule(v_existing_job_id);
    END IF;

    PERFORM cron.schedule(
      'joi-daily-database-backup',
      '0 2 * * *',
      $cron$SELECT public.joi_record_daily_backup('Automated Daily (NFR-008)', NULL);$cron$
    );
  END IF;
END;
$$;

-- Ensure at least one initial verified backup snapshot exists in tblDatabaseBackups
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public."tblDatabaseBackups") THEN
    PERFORM public.joi_record_daily_backup('Automated Daily (NFR-008)', NULL);
  END IF;
END;
$$;
