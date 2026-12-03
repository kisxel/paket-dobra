ALTER TABLE families
    ADD COLUMN priority numeric(3, 2) NOT NULL DEFAULT 1 CHECK (priority IN (1, 1.25, 1.5, 2)),
    ADD COLUMN priority_reason text NOT NULL DEFAULT '' CHECK (char_length(priority_reason) <= 240);
