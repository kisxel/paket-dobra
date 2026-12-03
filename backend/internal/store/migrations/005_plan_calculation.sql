ALTER TABLE shifts ADD COLUMN has_calculated_plan boolean NOT NULL DEFAULT false;

UPDATE shifts
SET has_calculated_plan = true
WHERE EXISTS (SELECT 1 FROM packages WHERE packages.scope = shifts.scope);
