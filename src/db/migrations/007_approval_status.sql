-- 007: approval_status already in store_profiles (added in 006).
-- Create distributor_applications table for future use (IF NOT EXISTS is safe).

CREATE TABLE IF NOT EXISTS distributor_applications (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  tg_id       TEXT    NOT NULL UNIQUE,
  full_name   TEXT,
  company     TEXT,
  phone       TEXT,
  status      TEXT    NOT NULL DEFAULT 'pending'
                CHECK (status IN ('pending', 'approved', 'rejected')),
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);
