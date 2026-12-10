-- When the site's scan joined the queue. Empty once it starts. Counting the earlier ones gives a
-- site's place in line, which Workflows doesn't report.
ALTER TABLE sites ADD COLUMN scan_queued_at TEXT;
CREATE INDEX sites_scan_queue ON sites(scan_queued_at) WHERE scan_queued_at IS NOT NULL;
