BEGIN;

ALTER TABLE products
  ADD COLUMN manufacturer_url TEXT,
  ADD CONSTRAINT products_manufacturer_url_https_check
    CHECK (manufacturer_url IS NULL OR manufacturer_url ~ '^https://');

COMMIT;
