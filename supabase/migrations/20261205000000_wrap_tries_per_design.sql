-- Custom Gift Wrap: tries per design. When a customer adds a design to their cart, carted_at is set, and their next
-- design gets a fresh set of tries (counted from their latest carted_at). Run in Supabase → SQL Editor. Safe to re-run.
alter table wrap_designs add column if not exists carted_at timestamptz;
create index if not exists wrap_designs_ip_carted_idx on wrap_designs (ip_hash, carted_at) where carted_at is not null;
