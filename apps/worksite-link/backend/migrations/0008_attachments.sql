-- Photos and files attached to hazards, incidents and checklists.
-- The bytes live in Cloudflare R2 (binding FILES); this table holds who,
-- what and where. Phase marks before-and-after evidence on a fix.
CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  entity TEXT NOT NULL CHECK (entity IN ('hazard', 'incident', 'checklist_run')),
  entity_id TEXT NOT NULL,
  item_id TEXT,
  phase TEXT CHECK (phase IN ('before', 'after')),
  content_type TEXT NOT NULL,
  size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  storage_key TEXT NOT NULL,
  caption TEXT,
  scan_status TEXT NOT NULL DEFAULT 'not_scanned' CHECK (scan_status IN ('not_scanned', 'clean', 'infected', 'failed')),
  uploaded_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  deleted_at TEXT
);
CREATE INDEX attachments_entity ON attachments (company_id, entity, entity_id);
