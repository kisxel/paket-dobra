ALTER TABLE packages ADD COLUMN timing_observed_at timestamptz;

UPDATE packages
SET timing_observed_at = date_trunc('second', CURRENT_TIMESTAMP)
WHERE (status = 'approved' AND approved_at IS NULL)
   OR (status = 'packed' AND packed_at IS NULL);
