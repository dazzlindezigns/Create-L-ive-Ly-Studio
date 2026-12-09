-- Discount codes for selected items: which products, collections or gift wrap a code takes money off.
-- null = the whole order (every existing code). Run in Supabase → SQL Editor. Safe to re-run.
-- Shape: { "products": [product ids], "collections": ["sticker-bar", ...], "giftWrap": true }
alter table discount_codes add column if not exists applies_to jsonb;
