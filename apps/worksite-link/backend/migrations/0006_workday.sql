-- JORDAN platform, phase 2: the workday. Shifts and call-outs, checklists
-- and inspections, briefings and toolbox talks, certifications, incidents,
-- stop-work, announcements, work-zone map features, weather and feedback.
-- Every company-owned row carries company_id and is filtered on it.

ALTER TABLE companies ADD COLUMN settings TEXT;
ALTER TABLE jobsites ADD COLUMN archived_at TEXT;
ALTER TABLE hazards ADD COLUMN source TEXT;
ALTER TABLE hazards ADD COLUMN source_id TEXT;
ALTER TABLE checkins ADD COLUMN inside_zone INTEGER;
ALTER TABLE emergencies ADD COLUMN commander_user_id TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE emergencies ADD COLUMN work_may_resume INTEGER;
ALTER TABLE emergencies ADD COLUMN incident_id TEXT;

CREATE TABLE shifts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  jobsite_id TEXT NOT NULL REFERENCES jobsites(id),
  crew_id TEXT REFERENCES crews(id) ON DELETE SET NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'scheduled' CHECK (status IN ('scheduled', 'cancelled')),
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  missing_notified_at TEXT,
  end_notified_at TEXT
);
CREATE INDEX shifts_company ON shifts (company_id, starts_at);

-- Extra people on a shift beyond its crew (for example a replacement).
CREATE TABLE shift_people (
  shift_id TEXT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (shift_id, user_id)
);

CREATE TABLE shift_acks (
  shift_id TEXT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version INTEGER NOT NULL,
  acknowledged_at TEXT NOT NULL,
  PRIMARY KEY (shift_id, user_id)
);

CREATE TABLE absences (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  shift_id TEXT NOT NULL REFERENCES shifts(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reason TEXT,
  replacement_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  UNIQUE (shift_id, user_id)
);

CREATE TABLE availability (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL REFERENCES companies(id),
  day TEXT NOT NULL,
  available INTEGER NOT NULL,
  note TEXT,
  PRIMARY KEY (user_id, company_id, day)
);

CREATE TABLE handoffs (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  jobsite_id TEXT NOT NULL REFERENCES jobsites(id),
  author_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  note TEXT NOT NULL,
  open_items TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX handoffs_site ON handoffs (company_id, jobsite_id, created_at DESC);

-- Checklist templates are versioned: an edit adds a new row in the same
-- family and retires the old one, so past runs keep the questions they had.
CREATE TABLE checklist_templates (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  family_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  items TEXT NOT NULL,
  required_daily INTEGER NOT NULL DEFAULT 0,
  requires_approval INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX checklist_templates_company ON checklist_templates (company_id, active);

CREATE TABLE checklist_runs (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  template_id TEXT NOT NULL REFERENCES checklist_templates(id),
  jobsite_id TEXT NOT NULL REFERENCES jobsites(id),
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  answers TEXT NOT NULL,
  result TEXT NOT NULL CHECK (result IN ('pass', 'fail')),
  failed_count INTEGER NOT NULL DEFAULT 0,
  signature_name TEXT NOT NULL,
  started_at TEXT,
  completed_at TEXT NOT NULL,
  received_at TEXT NOT NULL,
  approval TEXT NOT NULL DEFAULT 'not_required' CHECK (approval IN ('not_required', 'pending', 'approved', 'rejected')),
  approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT,
  approval_note TEXT
);
CREATE INDEX checklist_runs_site ON checklist_runs (company_id, jobsite_id, completed_at DESC);

CREATE TABLE readiness (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  jobsite_id TEXT NOT NULL REFERENCES jobsites(id),
  approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT NOT NULL,
  note TEXT,
  overrides TEXT
);
CREATE INDEX readiness_site ON readiness (company_id, jobsite_id, approved_at DESC);

CREATE TABLE talks (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en',
  topic TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  archived_at TEXT
);
CREATE INDEX talks_company ON talks (company_id);

CREATE TABLE briefings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  jobsite_id TEXT NOT NULL REFERENCES jobsites(id),
  crew_id TEXT REFERENCES crews(id) ON DELETE SET NULL,
  talk_id TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  site_hazards TEXT,
  audience TEXT NOT NULL DEFAULT '[]',
  given_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  given_at TEXT NOT NULL
);
CREATE INDEX briefings_site ON briefings (company_id, jobsite_id, given_at DESC);

CREATE TABLE briefing_signoffs (
  briefing_id TEXT NOT NULL REFERENCES briefings(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  signature_name TEXT NOT NULL,
  signed_at TEXT NOT NULL,
  PRIMARY KEY (briefing_id, user_id)
);

CREATE TABLE training_assignments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  talk_id TEXT NOT NULL REFERENCES talks(id),
  due_at TEXT,
  assigned_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  assigned_at TEXT NOT NULL,
  completed_at TEXT,
  signature_name TEXT,
  UNIQUE (user_id, talk_id)
);

CREATE TABLE training_rules (
  company_id TEXT NOT NULL REFERENCES companies(id),
  role TEXT NOT NULL CHECK (role IN ('admin', 'foreman', 'worker')),
  talk_id TEXT NOT NULL REFERENCES talks(id),
  PRIMARY KEY (company_id, role, talk_id)
);

CREATE TABLE certifications (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  issuer TEXT,
  number TEXT,
  issued_on TEXT,
  expires_on TEXT,
  verified_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  verified_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX certifications_company ON certifications (company_id, expires_on);

CREATE TABLE incidents (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  jobsite_id TEXT NOT NULL REFERENCES jobsites(id),
  type TEXT NOT NULL,
  severity TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  summary TEXT NOT NULL,
  description TEXT,
  restricted INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'reported' CHECK (status IN ('reported', 'investigating', 'review', 'closed')),
  reported_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  investigator_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  root_cause TEXT,
  why_chain TEXT,
  contributing_factors TEXT,
  lessons TEXT,
  recordable TEXT,
  approved_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  approved_at TEXT,
  emergency_id TEXT,
  hazard_id TEXT,
  retain_until TEXT,
  legal_hold INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX incidents_company ON incidents (company_id, occurred_at DESC);

CREATE TABLE incident_people (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('involved', 'injured', 'witness')),
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  name TEXT NOT NULL,
  statement TEXT,
  injury TEXT,
  added_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE incident_events (
  id TEXT PRIMARY KEY,
  incident_id TEXT NOT NULL REFERENCES incidents(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX incident_events_incident ON incident_events (incident_id, created_at);

CREATE TABLE stop_work (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  jobsite_id TEXT NOT NULL REFERENCES jobsites(id),
  reason TEXT NOT NULL,
  weather INTEGER NOT NULL DEFAULT 0,
  raised_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  raised_at TEXT NOT NULL,
  alert_id TEXT,
  lifted_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  lifted_at TEXT,
  lift_note TEXT
);
CREATE INDEX stop_work_site ON stop_work (company_id, jobsite_id, raised_at DESC);

CREATE TABLE announcements (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  jobsite_id TEXT REFERENCES jobsites(id),
  kind TEXT NOT NULL DEFAULT 'announcement' CHECK (kind IN ('announcement', 'bulletin')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  requires_ack INTEGER NOT NULL DEFAULT 0,
  audience TEXT NOT NULL DEFAULT '[]',
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX announcements_company ON announcements (company_id, created_at DESC);

CREATE TABLE announcement_acks (
  announcement_id TEXT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  acknowledged_at TEXT NOT NULL,
  PRIMARY KEY (announcement_id, user_id)
);

CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  family_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  jobsite_id TEXT REFERENCES jobsites(id),
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT,
  link TEXT,
  requires_ack INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX documents_company ON documents (company_id, active);

CREATE TABLE document_acks (
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  acknowledged_at TEXT NOT NULL,
  PRIMARY KEY (document_id, user_id)
);

-- Work-zone geometry drawn on the jobsite map: zone outlines, restricted
-- areas, staging, emergency access routes and traffic-control devices.
CREATE TABLE map_features (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  jobsite_id TEXT NOT NULL REFERENCES jobsites(id),
  kind TEXT NOT NULL CHECK (kind IN ('zone', 'restricted', 'buffer', 'staging', 'access_route', 'device')),
  label TEXT,
  points TEXT NOT NULL,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX map_features_site ON map_features (company_id, jobsite_id);

CREATE TABLE invitations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  phone TEXT,
  role TEXT NOT NULL CHECK (role IN ('admin', 'foreman', 'worker')),
  crew_id TEXT REFERENCES crews(id) ON DELETE SET NULL,
  invited_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  accepted_at TEXT,
  accepted_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  UNIQUE (company_id, email)
);

CREATE TABLE notification_prefs (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL REFERENCES companies(id),
  topic TEXT NOT NULL,
  muted INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, company_id, topic)
);

CREATE TABLE weather (
  jobsite_id TEXT PRIMARY KEY REFERENCES jobsites(id),
  fetched_at TEXT NOT NULL,
  data TEXT,
  error TEXT,
  error_at TEXT
);

CREATE TABLE weather_events (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  jobsite_id TEXT NOT NULL REFERENCES jobsites(id),
  source_id TEXT NOT NULL,
  event TEXT NOT NULL,
  severity TEXT,
  headline TEXT,
  starts_at TEXT,
  ends_at TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (jobsite_id, source_id)
);

CREATE TABLE feedback (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES companies(id),
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  kind TEXT NOT NULL CHECK (kind IN ('bug', 'idea', 'pilot', 'other')),
  body TEXT NOT NULL,
  diagnostics TEXT,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'seen', 'planned', 'done', 'closed')),
  created_at TEXT NOT NULL
);

-- Keeps automations from sending the same reminder twice.
CREATE TABLE automation_marks (
  key TEXT PRIMARY KEY,
  created_at TEXT NOT NULL
);
