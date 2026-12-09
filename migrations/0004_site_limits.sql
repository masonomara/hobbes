-- added_by is who a site counts against. removed_at hides the row but keeps it for a day, so
-- removing and adding sites can't get around the daily limit.
ALTER TABLE sites ADD COLUMN added_by TEXT REFERENCES users(id) ON DELETE SET NULL;
ALTER TABLE sites ADD COLUMN removed_at TEXT;
CREATE INDEX sites_added_by ON sites(added_by);
