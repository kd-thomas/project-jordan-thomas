-- JORDAN platform, phase 3: account security, company structure, field
-- tools, quizzes, integrations, support and reliability. Every
-- company-owned row carries company_id and is filtered on it.

-- Two-step sign-in (authenticator app codes) and recovery codes.
ALTER TABLE users ADD COLUMN mfa_secret TEXT;
ALTER TABLE users ADD COLUMN mfa_enabled_at TEXT;
ALTER TABLE users ADD COLUMN mfa_last_step INTEGER;
CREATE TABLE mfa_recovery_codes (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  code_hash TEXT NOT NULL,
  used_at TEXT,
  PRIMARY KEY (user_id, code_hash)
);
CREATE TABLE mfa_challenges (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  device_label TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL
);

-- Tamper-evident activity log: each row carries the hash of the row before
-- it in the same company, so an edited or deleted row breaks the chain.
ALTER TABLE audit_log ADD COLUMN seq INTEGER;
ALTER TABLE audit_log ADD COLUMN prev_hash TEXT;
ALTER TABLE audit_log ADD COLUMN hash TEXT;
ALTER TABLE audit_log ADD COLUMN detail TEXT;

-- Company profile and setup.
ALTER TABLE companies ADD COLUMN legal_name TEXT;
ALTER TABLE companies ADD COLUMN phone TEXT;
ALTER TABLE companies ADD COLUMN address TEXT;
ALTER TABLE companies ADD COLUMN website TEXT;
ALTER TABLE companies ADD COLUMN brand_color TEXT;
ALTER TABLE companies ADD COLUMN logo TEXT;
ALTER TABLE companies ADD COLUMN setup_completed_at TEXT;

-- Regions, offices, departments and divisions.
CREATE TABLE org_units (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  kind TEXT NOT NULL CHECK (kind IN ('region', 'office', 'division', 'department')),
  name TEXT NOT NULL,
  parent_id TEXT REFERENCES org_units(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX org_units_company ON org_units (company_id, kind);
ALTER TABLE jobsites ADD COLUMN org_unit_id TEXT REFERENCES org_units(id) ON DELETE SET NULL;

-- Contractors and subcontractors.
CREATE TABLE contractors (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL,
  contact_name TEXT,
  contact_phone TEXT,
  contact_email TEXT,
  insurance_expires_on TEXT,
  notes TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX contractors_company ON contractors (company_id);

-- Custom roles grant extra permissions on top of a base role.
CREATE TABLE custom_roles (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL,
  base_role TEXT NOT NULL CHECK (base_role IN ('admin', 'foreman', 'worker')),
  permissions TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

ALTER TABLE memberships ADD COLUMN org_unit_id TEXT REFERENCES org_units(id) ON DELETE SET NULL;
ALTER TABLE memberships ADD COLUMN contractor_id TEXT REFERENCES contractors(id) ON DELETE SET NULL;
ALTER TABLE memberships ADD COLUMN custom_role_id TEXT REFERENCES custom_roles(id) ON DELETE SET NULL;
ALTER TABLE memberships ADD COLUMN access_until TEXT;
ALTER TABLE memberships ADD COLUMN worker_type TEXT NOT NULL DEFAULT 'employee';

-- QR jobsite check-in codes (rotatable).
ALTER TABLE jobsites ADD COLUMN checkin_code TEXT;
-- Linear roadway work zones: route, direction and mile markers.
ALTER TABLE jobsites ADD COLUMN route_name TEXT;
ALTER TABLE jobsites ADD COLUMN direction TEXT;
ALTER TABLE jobsites ADD COLUMN start_milepost REAL;
ALTER TABLE jobsites ADD COLUMN end_milepost REAL;
ALTER TABLE jobsites ADD COLUMN speed_limit_mph INTEGER;
ALTER TABLE jobsites ADD COLUMN lanes_closed INTEGER;
ALTER TABLE jobsites ADD COLUMN lanes_total INTEGER;
ALTER TABLE jobsites ADD COLUMN publish_feed INTEGER NOT NULL DEFAULT 0;

-- Emergency contacts by time of day (shift-aware routing).
CREATE TABLE emergency_contacts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  jobsite_id TEXT REFERENCES jobsites(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  role TEXT,
  phone TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  days TEXT NOT NULL DEFAULT '[0,1,2,3,4,5,6]',
  start_minute INTEGER NOT NULL DEFAULT 0,
  end_minute INTEGER NOT NULL DEFAULT 1440,
  priority INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
CREATE INDEX emergency_contacts_company ON emergency_contacts (company_id, jobsite_id);

-- Short knowledge checks attached to toolbox talks.
ALTER TABLE talks ADD COLUMN quiz TEXT;
ALTER TABLE talks ADD COLUMN pass_percent INTEGER;
CREATE TABLE quiz_attempts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  talk_id TEXT NOT NULL REFERENCES talks(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  assignment_id TEXT,
  score INTEGER NOT NULL,
  total INTEGER NOT NULL,
  passed INTEGER NOT NULL,
  answers TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX quiz_attempts_user ON quiz_attempts (company_id, user_id);

-- Corrective-action dependencies: an action can wait on another.
CREATE TABLE hazard_dependencies (
  hazard_id TEXT NOT NULL REFERENCES hazards(id) ON DELETE CASCADE,
  depends_on_id TEXT NOT NULL REFERENCES hazards(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (hazard_id, depends_on_id)
);

-- Saved views on the Safety Ops dashboard.
CREATE TABLE saved_views (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  screen TEXT NOT NULL,
  filters TEXT NOT NULL,
  shared INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

-- Content reports (abuse) and moderation.
CREATE TABLE content_reports (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  reporter_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  reason TEXT NOT NULL,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'hidden', 'dismissed')),
  decided_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  decided_at TEXT,
  created_at TEXT NOT NULL
);
ALTER TABLE announcements ADD COLUMN hidden_at TEXT;
ALTER TABLE hazards ADD COLUMN hidden_at TEXT;

-- Integrations: scoped API keys, webhooks and their deliveries.
CREATE TABLE api_keys (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL,
  prefix TEXT NOT NULL,
  key_hash TEXT NOT NULL UNIQUE,
  scopes TEXT NOT NULL,
  sandbox INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  last_used_at TEXT,
  expires_at TEXT,
  revoked_at TEXT
);
CREATE TABLE webhooks (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  url TEXT NOT NULL,
  events TEXT NOT NULL,
  secret TEXT NOT NULL,
  active INTEGER NOT NULL DEFAULT 1,
  sandbox INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  failing_since TEXT
);
CREATE TABLE webhook_deliveries (
  id TEXT PRIMARY KEY,
  webhook_id TEXT NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL,
  event TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'delivered', 'failed', 'dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT,
  last_status INTEGER,
  last_error TEXT,
  created_at TEXT NOT NULL,
  delivered_at TEXT
);
CREATE INDEX webhook_deliveries_due ON webhook_deliveries (status, next_attempt_at);

-- Background jobs with retries; jobs that keep failing move to 'dead'.
CREATE TABLE jobs (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  payload TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done', 'dead')),
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL,
  last_error TEXT,
  created_at TEXT NOT NULL,
  done_at TEXT
);
CREATE INDEX jobs_due ON jobs (status, next_attempt_at);

-- Service health: each automation run and API errors, for monitoring.
CREATE TABLE service_events (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  ok INTEGER NOT NULL,
  duration_ms INTEGER,
  detail TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX service_events_kind ON service_events (kind, created_at DESC);

-- Support tickets, platform staff, provisioning and notices.
CREATE TABLE support_tickets (
  id TEXT PRIMARY KEY,
  company_id TEXT REFERENCES companies(id),
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  subject TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'waiting', 'closed')),
  diagnostics TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE support_messages (
  id TEXT PRIMARY KEY,
  ticket_id TEXT NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  author_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  from_staff INTEGER NOT NULL DEFAULT 0,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE platform_staff (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL
);
-- A company admin grants support staff time-limited access; every use is logged.
CREATE TABLE support_access (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  granted_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE platform_notices (
  id TEXT PRIMARY KEY,
  severity TEXT NOT NULL CHECK (severity IN ('info', 'degraded', 'outage')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  starts_at TEXT NOT NULL,
  ends_at TEXT,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL
);

-- How a check-in happened (for example a QR code at the gate).
ALTER TABLE checkins ADD COLUMN via TEXT;

-- On-shift location sharing. Only while the person is checked in, only
-- after they turn it on, and cleared after the company's retention period.
ALTER TABLE checkins ADD COLUMN share_location INTEGER NOT NULL DEFAULT 0;
CREATE TABLE location_pings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  checkin_id TEXT NOT NULL REFERENCES checkins(id) ON DELETE CASCADE,
  latitude REAL,
  longitude REAL,
  accuracy REAL,
  zone_state TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX location_pings_checkin ON location_pings (checkin_id, created_at DESC);
CREATE TABLE zone_events (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  jobsite_id TEXT NOT NULL REFERENCES jobsites(id),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('entered', 'left', 'entered_restricted', 'left_restricted')),
  feature_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX zone_events_site ON zone_events (company_id, jobsite_id, created_at DESC);
