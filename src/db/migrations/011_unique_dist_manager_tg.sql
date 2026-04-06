-- 011: Add UNIQUE constraint on distributor_managers.tg_id
-- Previously only a plain index existed, causing INSERT OR IGNORE to never actually ignore.
CREATE UNIQUE INDEX IF NOT EXISTS idx_dist_managers_tg_id_unique ON distributor_managers(tg_id);
