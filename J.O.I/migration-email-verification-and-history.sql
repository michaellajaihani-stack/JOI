-- =========================================================================
-- J.O.I ACADEMY — Email Verification & YYYYXXXX Student ID Migration
-- Idempotent migration for tblAdmissions email verification tracking and
-- 8-digit YYYYXXXX student number generation trigger.
-- =========================================================================

ALTER TABLE public."tblStudentInformation"
  ADD COLUMN IF NOT EXISTS "strGender" text;

ALTER TABLE public."tblAdmissions"
  ADD COLUMN IF NOT EXISTS email_verified boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;

CREATE OR REPLACE FUNCTION public.joi_generate_student_no()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW."strStudentNo" IS NULL OR btrim(NEW."strStudentNo") = '' THEN
    NEW."strStudentNo" := EXTRACT(YEAR FROM COALESCE(NEW."dtmEnrolled", now()))::integer::text || lpad(NEW."lngStudentID"::text, 4, '0');
  END IF;
  RETURN NEW;
END;
$$;

-- Increase student admission document bucket limit to 20 MB and allow PDF, PNG, JPG
UPDATE storage.buckets
SET file_size_limit = 20971520,
    allowed_mime_types = ARRAY['application/pdf', 'image/png', 'image/jpeg']
WHERE id = 'joi-student-documents';
