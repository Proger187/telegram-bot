-- 007: Add approval_status to store_profiles; create distributor_applications table

ALTER TABLE store_profiles
  ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'
    CHECK (approval_status IN ('pending', 'approved', 'rejected'));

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
