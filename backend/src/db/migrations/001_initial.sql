CREATE EXTENSION IF NOT EXISTS pg_trgm;

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'rodic_app') THEN
    CREATE ROLE rodic_app WITH LOGIN PASSWORD 'rodic_app_secret';
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping CREATE ROLE rodic_app on managed PostgreSQL without CREATEROLE privilege';
END
$$;

CREATE TABLE IF NOT EXISTS schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS companies (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('contractor', 'l1_officer', 'l2_officer', 'l3_officer', 'admin')),
  company_id INTEGER REFERENCES companies(id) ON DELETE SET NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (
    (role = 'contractor' AND company_id IS NOT NULL)
    OR (role <> 'contractor')
  )
);

CREATE TABLE IF NOT EXISTS packages (
  id SERIAL PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  location TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS package_contractors (
  package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  company_id INTEGER NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  PRIMARY KEY (package_id, company_id)
);

CREATE TABLE IF NOT EXISTS categories (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  active BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS routing_rules (
  id SERIAL PRIMARY KEY,
  category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE CASCADE,
  package_id INTEGER NOT NULL REFERENCES packages(id) ON DELETE CASCADE,
  level SMALLINT NOT NULL CHECK (level IN (1, 2, 3)),
  officer_id INTEGER NOT NULL REFERENCES users(id),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (category_id, package_id, level)
);

CREATE TABLE IF NOT EXISTS grievances (
  id SERIAL PRIMARY KEY,
  grievance_number TEXT NOT NULL UNIQUE,
  company_id INTEGER NOT NULL REFERENCES companies(id),
  created_by_user_id INTEGER NOT NULL REFERENCES users(id),
  package_id INTEGER NOT NULL REFERENCES packages(id),
  category_id INTEGER NOT NULL REFERENCES categories(id),
  subject TEXT NOT NULL,
  description TEXT NOT NULL,
  amount NUMERIC(14, 2),
  reference_no TEXT,
  linked_grievance_id INTEGER REFERENCES grievances(id) ON DELETE SET NULL,
  l1_officer_id INTEGER NOT NULL REFERENCES users(id),
  l2_officer_id INTEGER NOT NULL REFERENCES users(id),
  l3_officer_id INTEGER NOT NULL REFERENCES users(id),
  current_officer_id INTEGER NOT NULL REFERENCES users(id),
  current_level SMALLINT NOT NULL CHECK (current_level IN (1, 2, 3)),
  status TEXT NOT NULL CHECK (
    status IN (
      'Submitted',
      'Acknowledged',
      'Under review',
      'Awaiting contractor',
      'Resolved',
      'Closed',
      'Reopened',
      'Breached'
    )
  ),
  submitted_at TIMESTAMPTZ NOT NULL,
  sla_start_at TIMESTAMPTZ NOT NULL,
  ack_due TIMESTAMPTZ NOT NULL,
  acknowledged_at TIMESTAMPTZ,
  deadline_original TIMESTAMPTZ NOT NULL,
  deadline_current TIMESTAMPTZ NOT NULL,
  paused_at TIMESTAMPTZ,
  paused_working_days INTEGER NOT NULL DEFAULT 0,
  paused_working_minutes INTEGER NOT NULL DEFAULT 0,
  resolved_at TIMESTAMPTZ,
  closed_at TIMESTAMPTZ,
  reopen_count INTEGER NOT NULL DEFAULT 0,
  breached BOOLEAN NOT NULL DEFAULT FALSE,
  breached_at TIMESTAMPTZ,
  resolution_summary TEXT,
  sla_mode TEXT NOT NULL DEFAULT 'days' CHECK (sla_mode IN ('days', 'hours')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_grievances_company_status ON grievances(company_id, status);
CREATE INDEX IF NOT EXISTS idx_grievances_officer_status ON grievances(current_officer_id, status);
CREATE INDEX IF NOT EXISTS idx_grievances_due ON grievances(status, deadline_current);
CREATE INDEX IF NOT EXISTS idx_grievances_dup_lookup ON grievances(company_id, package_id, category_id, submitted_at);
CREATE INDEX IF NOT EXISTS idx_grievances_subject_trgm ON grievances USING gin (subject gin_trgm_ops);

CREATE TABLE IF NOT EXISTS grievance_events (
  id SERIAL PRIMARY KEY,
  grievance_id INTEGER NOT NULL REFERENCES grievances(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  from_status TEXT,
  to_status TEXT,
  from_level SMALLINT,
  to_level SMALLINT,
  actor_user_id INTEGER REFERENCES users(id),
  original_officer_id INTEGER REFERENCES users(id),
  actual_officer_id INTEGER REFERENCES users(id),
  notes TEXT,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_grievance_events_gid ON grievance_events(grievance_id, created_at);

CREATE TABLE IF NOT EXISTS replies (
  id SERIAL PRIMARY KEY,
  grievance_id INTEGER NOT NULL REFERENCES grievances(id) ON DELETE CASCADE,
  author_user_id INTEGER NOT NULL REFERENCES users(id),
  author_role TEXT NOT NULL,
  body TEXT NOT NULL,
  is_resolution BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS attachments (
  id SERIAL PRIMARY KEY,
  grievance_id INTEGER NOT NULL REFERENCES grievances(id) ON DELETE CASCADE,
  reply_id INTEGER REFERENCES replies(id) ON DELETE CASCADE,
  uploaded_by_user_id INTEGER NOT NULL REFERENCES users(id),
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS internal_notes (
  id SERIAL PRIMARY KEY,
  grievance_id INTEGER NOT NULL REFERENCES grievances(id) ON DELETE CASCADE,
  author_user_id INTEGER NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS internal_attachments (
  id SERIAL PRIMARY KEY,
  grievance_id INTEGER NOT NULL REFERENCES grievances(id) ON DELETE CASCADE,
  internal_note_id INTEGER REFERENCES internal_notes(id) ON DELETE CASCADE,
  uploaded_by_user_id INTEGER NOT NULL REFERENCES users(id),
  original_name TEXT NOT NULL,
  stored_name TEXT NOT NULL UNIQUE,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE TABLE IF NOT EXISTS escalations (
  id SERIAL PRIMARY KEY,
  grievance_id INTEGER NOT NULL REFERENCES grievances(id) ON DELETE CASCADE,
  from_level SMALLINT NOT NULL CHECK (from_level IN (1, 2, 3)),
  to_level SMALLINT NOT NULL CHECK (to_level IN (2, 3, 4)),
  from_officer_id INTEGER REFERENCES users(id),
  to_officer_id INTEGER REFERENCES users(id),
  actual_to_officer_id INTEGER REFERENCES users(id),
  reason TEXT NOT NULL,
  escalated_at TIMESTAMPTZ NOT NULL,
  new_deadline TIMESTAMPTZ,
  UNIQUE (grievance_id, from_level)
);

CREATE TABLE IF NOT EXISTS holidays (
  id SERIAL PRIMARY KEY,
  holiday_date DATE NOT NULL UNIQUE,
  name TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS system_clock (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  mode TEXT NOT NULL DEFAULT 'realtime' CHECK (mode IN ('realtime', 'fixed')),
  fixed_time TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_by INTEGER REFERENCES users(id)
);

INSERT INTO system_clock (id, mode, fixed_time)
VALUES (1, 'realtime', NULL)
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS notifications_outbox (
  id SERIAL PRIMARY KEY,
  channel TEXT NOT NULL CHECK (channel IN ('email', 'in_app')),
  recipient_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  recipient_email TEXT NOT NULL,
  grievance_id INTEGER REFERENCES grievances(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL,
  subject TEXT NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status TEXT NOT NULL DEFAULT 'sent' CHECK (status IN ('pending', 'sent')),
  read_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications_outbox(recipient_user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  who_user_id INTEGER,
  who_email TEXT,
  role TEXT,
  entity TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  field TEXT,
  old_value TEXT,
  new_value TEXT,
  at TIMESTAMPTZ NOT NULL,
  request_id TEXT,
  prev_hash TEXT,
  row_hash TEXT
);

CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log(entity, entity_id, at DESC);

CREATE OR REPLACE FUNCTION prevent_audit_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only; UPDATE and DELETE are forbidden';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_log_immutable ON audit_log;
CREATE TRIGGER trg_audit_log_immutable
BEFORE UPDATE OR DELETE ON audit_log
FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();

CREATE TABLE IF NOT EXISTS officer_leaves (
  id SERIAL PRIMARY KEY,
  officer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  alternate_officer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_date >= start_date),
  CHECK (officer_id <> alternate_officer_id)
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS grievance_ratings (
  id SERIAL PRIMARY KEY,
  grievance_id INTEGER NOT NULL UNIQUE REFERENCES grievances(id) ON DELETE CASCADE,
  rated_by_user_id INTEGER NOT NULL REFERENCES users(id),
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  feedback TEXT,
  created_at TIMESTAMPTZ NOT NULL
);

DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_catalog.pg_roles WHERE rolname = 'rodic_app') THEN
    GRANT USAGE ON SCHEMA public TO rodic_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO rodic_app;
    GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO rodic_app;
    REVOKE UPDATE, DELETE ON audit_log FROM rodic_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO rodic_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO rodic_app;
  END IF;
EXCEPTION
  WHEN insufficient_privilege THEN
    RAISE NOTICE 'Skipping rodic_app grants on managed PostgreSQL';
END
$$;
