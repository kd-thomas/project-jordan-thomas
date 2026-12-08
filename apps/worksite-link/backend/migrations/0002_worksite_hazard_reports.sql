CREATE TABLE worksite_hazard_reports (
  worksite_id TEXT NOT NULL REFERENCES worksites(id),
  id TEXT NOT NULL,
  category TEXT NOT NULL,
  urgency TEXT NOT NULL CHECK (urgency IN ('active', 'document')),
  note TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (worksite_id, id)
);

CREATE INDEX worksite_hazard_reports_recent
  ON worksite_hazard_reports (worksite_id, created_at DESC, id DESC);
