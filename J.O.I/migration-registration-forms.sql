ALTER TABLE public."tblStudentInformation"
  ADD COLUMN IF NOT EXISTS "strGender" text,
  ADD COLUMN IF NOT EXISTS "strRegistrationStatus" text;

ALTER TABLE public."tblStudentInformation"
  DROP CONSTRAINT IF EXISTS "tblStudentInformation_strRegistrationStatus_check";
ALTER TABLE public."tblStudentInformation"
  ADD CONSTRAINT "tblStudentInformation_strRegistrationStatus_check"
  CHECK ("strRegistrationStatus" IS NULL OR "strRegistrationStatus" IN ('Regular', 'Irregular'));

ALTER TABLE public."tblSubjectSections"
  ADD COLUMN IF NOT EXISTS "intLectureUnits" integer,
  ADD COLUMN IF NOT EXISTS "intLabUnits" integer;

ALTER TABLE public."tblSubjectSections"
  DROP CONSTRAINT IF EXISTS "tblSubjectSections_intLectureUnits_check",
  DROP CONSTRAINT IF EXISTS "tblSubjectSections_intLabUnits_check";
ALTER TABLE public."tblSubjectSections"
  ADD CONSTRAINT "tblSubjectSections_intLectureUnits_check"
    CHECK ("intLectureUnits" IS NULL OR "intLectureUnits" >= 0),
  ADD CONSTRAINT "tblSubjectSections_intLabUnits_check"
    CHECK ("intLabUnits" IS NULL OR "intLabUnits" >= 0);

ALTER TABLE public."tblSystemConfig"
  ADD COLUMN IF NOT EXISTS "intPreRegistrationValidityDays" integer NOT NULL DEFAULT 7;

ALTER TABLE public."tblSystemConfig"
  DROP CONSTRAINT IF EXISTS "tblSystemConfig_intPreRegistrationValidityDays_check";
ALTER TABLE public."tblSystemConfig"
  ADD CONSTRAINT "tblSystemConfig_intPreRegistrationValidityDays_check"
  CHECK ("intPreRegistrationValidityDays" > 0);
