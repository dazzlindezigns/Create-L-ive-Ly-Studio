-- Custom Gift Wrap: remember what each design assistant design was made with, so an order can show (and check)
-- the name drawn into the art and the photo used for the cut-out. Run in Supabase → SQL Editor. Safe to re-run.
alter table wrap_designs add column if not exists name text;       -- name/message drawn into the art (null = none)
alter table wrap_designs add column if not exists photo_url text;  -- customer photo used for the character / cut-out
alter table wrap_designs add column if not exists photo_style text; -- 'cartoon' | 'cutout'
