-- Custom Gift Wrap: designs made with the design assistant on /gift-wrap, and the approved design on each order.
-- Run in Supabase → SQL Editor. Safe to re-run.

-- One row per generated design picture (saved in the public order-files bucket under wrap-art/).
-- create-wrap-order only accepts art that is listed here; ip_hash limits how many a visitor can make.
create table if not exists wrap_designs (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz default now(),
  image_url   text not null,
  prompt      text,
  ip_hash     text,
  order_id    uuid references orders(id) on delete set null
);
create index if not exists wrap_designs_ip_idx on wrap_designs (ip_hash, created_at);
create index if not exists wrap_designs_created_idx on wrap_designs (created_at);

alter table wrap_designs enable row level security;
drop policy if exists "admin full access" on wrap_designs;
create policy "admin full access" on wrap_designs for all to authenticated using (is_admin()) with check (is_admin());

-- The exact design the customer approved (the recipe her print file is drawn from).
alter table orders add column if not exists wrap_design jsonb;
