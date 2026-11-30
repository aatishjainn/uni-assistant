-- 010_faculty_notifications.sql
-- Moves HOD-to-faculty reminders (such as weekly attendance reminders) out of public/department notices
-- into a dedicated faculty_notifications table. Safe to run repeatedly.

CREATE TABLE IF NOT EXISTS faculty_notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  faculty_id UUID NOT NULL REFERENCES faculty(id) ON DELETE CASCADE,
  department_id UUID REFERENCES departments(id) ON DELETE CASCADE,
  subject_id UUID REFERENCES subjects(id) ON DELETE CASCADE,
  notification_type TEXT NOT NULL DEFAULT 'attendance_reminder',
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  week_start DATE,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_faculty_notifications_faculty
  ON faculty_notifications(faculty_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_faculty_notifications_subject_week
  ON faculty_notifications(subject_id, week_start);

-- Migrate any legacy weekly attendance reminder notices into faculty_notifications, then remove them from notices.
INSERT INTO faculty_notifications (
  faculty_id,
  department_id,
  subject_id,
  notification_type,
  title,
  message,
  week_start,
  created_by,
  created_at
)
SELECT fs.faculty_id,
       n.department_id,
       sub.id,
       'attendance_reminder',
       n.title,
       n.content,
       substring(n.title from 'Week of ([0-9]{4}-[0-9]{2}-[0-9]{2})')::date,
       n.created_by,
       COALESCE(n.published_at, now())
  FROM notices n
  JOIN subjects sub
    ON sub.subject_code = substring(n.title from '^Weekly Attendance Reminder: ([A-Za-z0-9_-]+)')
  JOIN courses c
    ON c.id = sub.course_id AND (n.department_id IS NULL OR c.department_id = n.department_id)
  JOIN faculty_subjects fs
    ON fs.subject_id = sub.id
 WHERE n.title LIKE 'Weekly Attendance Reminder:%'
   AND NOT EXISTS (
     SELECT 1
       FROM faculty_notifications fn
      WHERE fn.faculty_id = fs.faculty_id
        AND fn.subject_id = sub.id
        AND fn.title = n.title
   );

DELETE FROM notices
 WHERE title LIKE 'Weekly Attendance Reminder:%';
