-- JORDAN platform, phase 1: accounts, companies, roles, jobsites, crews,
-- check-in, hazard reports, alerts and emergencies. Every company-owned
-- row carries company_id, and every query filters on it server-side.

CREATE TABLE users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  phone TEXT,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'en' CHECK (language IN ('en', 'es')),
  emergency_contact_name TEXT,
  emergency_contact_phone TEXT,
  terms_accepted_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE companies (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  join_code TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL
);

CREATE TABLE memberships (
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id TEXT NOT NULL REFERENCES companies(id),
  role TEXT NOT NULL CHECK (role IN ('admin', 'foreman', 'worker')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deactivated')),
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, company_id)
);
CREATE INDEX memberships_company ON memberships (company_id, status);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  token_hash TEXT NOT NULL UNIQUE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  company_id TEXT,
  device_label TEXT,
  created_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT
);
CREATE INDEX sessions_user ON sessions (user_id);

CREATE TABLE jobsites (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL,
  address TEXT,
  latitude REAL,
  longitude REAL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('planned', 'active', 'paused', 'closed')),
  operating_hours TEXT,
  roadway TEXT,
  lane_closures TEXT,
  assembly_point TEXT,
  assembly_latitude REAL,
  assembly_longitude REAL,
  emergency_contacts TEXT,
  safety_notes TEXT,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX jobsites_company ON jobsites (company_id, status);

CREATE TABLE crews (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  name TEXT NOT NULL,
  jobsite_id TEXT REFERENCES jobsites(id),
  foreman_user_id TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX crews_company ON crews (company_id);

CREATE TABLE crew_members (
  crew_id TEXT NOT NULL REFERENCES crews(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (crew_id, user_id)
);

CREATE TABLE checkins (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  jobsite_id TEXT NOT NULL REFERENCES jobsites(id),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK (method IN ('manual', 'location', 'corrected')),
  checked_in_at TEXT NOT NULL,
  checked_out_at TEXT,
  latitude REAL,
  longitude REAL,
  accuracy REAL
);
CREATE INDEX checkins_site ON checkins (company_id, jobsite_id, checked_in_at DESC);
CREATE INDEX checkins_user ON checkins (user_id, checked_in_at DESC);

CREATE TABLE hazards (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  jobsite_id TEXT NOT NULL REFERENCES jobsites(id),
  reporter_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  confidential INTEGER NOT NULL DEFAULT 0,
  category TEXT NOT NULL,
  severity TEXT NOT NULL CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  near_miss INTEGER NOT NULL DEFAULT 0,
  happening_now INTEGER NOT NULL DEFAULT 0,
  note TEXT NOT NULL,
  latitude REAL,
  longitude REAL,
  status TEXT NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'acknowledged', 'in_progress', 'resolved', 'verified')),
  assigned_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  due_at TEXT,
  reported_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX hazards_site ON hazards (company_id, jobsite_id, created_at DESC);
CREATE INDEX hazards_status ON hazards (company_id, status);

CREATE TABLE hazard_events (
  id TEXT PRIMARY KEY,
  hazard_id TEXT NOT NULL REFERENCES hazards(id),
  company_id TEXT NOT NULL,
  user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  type TEXT NOT NULL,
  note TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX hazard_events_hazard ON hazard_events (hazard_id, created_at);

CREATE TABLE alerts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  jobsite_id TEXT NOT NULL REFERENCES jobsites(id),
  crew_id TEXT REFERENCES crews(id),
  severity TEXT NOT NULL CHECK (severity IN ('info', 'warning', 'emergency')),
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  drill INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  ended_at TEXT,
  end_reason TEXT CHECK (end_reason IN ('cancelled', 'all_clear'))
);
CREATE INDEX alerts_site ON alerts (company_id, jobsite_id, created_at DESC);

CREATE TABLE alert_receipts (
  alert_id TEXT NOT NULL REFERENCES alerts(id),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seen_at TEXT,
  acknowledged_at TEXT,
  PRIMARY KEY (alert_id, user_id)
);

CREATE TABLE emergencies (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL REFERENCES companies(id),
  jobsite_id TEXT NOT NULL REFERENCES jobsites(id),
  type TEXT NOT NULL
    CHECK (type IN ('vehicle_intrusion', 'medical', 'fire_evacuation', 'severe_weather', 'other')),
  drill INTEGER NOT NULL DEFAULT 0,
  note TEXT,
  declared_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  declared_at TEXT NOT NULL,
  latitude REAL,
  longitude REAL,
  alert_id TEXT REFERENCES alerts(id),
  closed_by TEXT REFERENCES users(id) ON DELETE SET NULL,
  closed_at TEXT,
  closing_note TEXT
);
CREATE INDEX emergencies_site ON emergencies (company_id, jobsite_id, declared_at DESC);

CREATE TABLE roll_call (
  emergency_id TEXT NOT NULL REFERENCES emergencies(id),
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('safe', 'needs_help')),
  latitude REAL,
  longitude REAL,
  accuracy REAL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (emergency_id, user_id)
);

CREATE TABLE devices (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id TEXT REFERENCES sessions(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('ios', 'android', 'web')),
  push_token TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  company_id TEXT,
  user_id TEXT,
  action TEXT NOT NULL,
  entity TEXT,
  entity_id TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX audit_company ON audit_log (company_id, created_at DESC);
