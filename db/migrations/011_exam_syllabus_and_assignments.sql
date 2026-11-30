-- 011_exam_syllabus_and_assignments.sql
-- Adds exam_category ('exam' | 'assignment') and teacher-editable syllabus fields to examinations.
-- Assignments do not require a classroom assignment. Safe to run repeatedly.

ALTER TABLE examinations
  ADD COLUMN IF NOT EXISTS exam_category TEXT NOT NULL DEFAULT 'exam',
  ADD COLUMN IF NOT EXISTS syllabus TEXT,
  ADD COLUMN IF NOT EXISTS syllabus_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS syllabus_updated_by UUID REFERENCES users(id) ON DELETE SET NULL;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'examinations_exam_category_check') THEN
    ALTER TABLE examinations
      ADD CONSTRAINT examinations_exam_category_check
      CHECK (exam_category IN ('exam', 'assignment'));
  END IF;
END $$;

UPDATE examinations
   SET exam_category = 'assignment'
 WHERE LOWER(exam_type) LIKE '%assignment%'
   AND exam_category <> 'assignment';
