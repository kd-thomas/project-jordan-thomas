-- Personal notification inbox and automation bookkeeping.
CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT,
  created_at TEXT NOT NULL,
  read_at TEXT
);
CREATE INDEX notifications_user ON notifications (user_id, company_id, created_at DESC);

ALTER TABLE alerts ADD COLUMN escalated_at TEXT;
ALTER TABLE hazards ADD COLUMN overdue_notified_at TEXT;
