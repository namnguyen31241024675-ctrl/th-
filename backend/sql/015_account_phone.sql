ALTER TABLE shop_accounts ADD COLUMN phone text UNIQUE
    CHECK (phone ~ '^0[35789][0-9]{8}$');
