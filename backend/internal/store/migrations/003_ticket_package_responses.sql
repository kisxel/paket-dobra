ALTER TABLE ticket_packages ADD COLUMN response text CHECK (char_length(response) <= 500);
