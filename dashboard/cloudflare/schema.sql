-- Esquema de usuarios y auditoría del dashboard (Cloudflare D1).
-- Aplicar una vez:  npx wrangler d1 execute qe-dashboard --remote --file dashboard/cloudflare/schema.sql
CREATE TABLE IF NOT EXISTS users (
  username        TEXT PRIMARY KEY,
  name            TEXT NOT NULL,
  role            TEXT NOT NULL,
  teams           TEXT NOT NULL DEFAULT '[]',
  permissions     TEXT,
  active          INTEGER NOT NULL DEFAULT 1,
  hash            TEXT NOT NULL,
  session_version INTEGER NOT NULL DEFAULT 1,
  failed          INTEGER NOT NULL DEFAULT 0,
  locked_until    INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL,
  updated_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audit (
  id     INTEGER PRIMARY KEY AUTOINCREMENT,
  at     TEXT NOT NULL,
  actor  TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT NOT NULL DEFAULT '',
  detail TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS audit_at ON audit (id DESC);
