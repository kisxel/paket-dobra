ALTER TABLE packages
    ADD COLUMN approved_at timestamptz,
    ADD COLUMN packed_at timestamptz;
