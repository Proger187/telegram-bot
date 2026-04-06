-- Add distributor_id to distributor_applications so approval can link reliably
ALTER TABLE distributor_applications ADD COLUMN distributor_id INTEGER REFERENCES distributors(id);
