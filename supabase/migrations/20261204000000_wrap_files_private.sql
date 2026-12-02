-- Custom Gift Wrap copy protection: the clean design files (what she prints) move to a PRIVATE bucket.
-- Customers only ever see a smaller, watermarked preview. Run in Supabase → SQL Editor. Safe to re-run.

-- Private bucket for clean gift wrap art ('art/…' from the design assistant, 'tiles/…' her print tiles).
insert into storage.buckets (id, name, public)
values ('wrap-files', 'wrap-files', false)
on conflict (id) do update set public = false;

-- Signed-in admins can upload her print tiles and open the clean files from the order page.
drop policy if exists "admins manage studio files" on storage.objects;
create policy "admins manage studio files" on storage.objects
  for all to authenticated
  using (bucket_id in ('product-images', 'order-proofs', 'digital-products', 'wrap-files') and public.is_admin())
  with check (bucket_id in ('product-images', 'order-proofs', 'digital-products', 'wrap-files') and public.is_admin());

-- wrap_designs.image_url is now the watermarked preview; file_path is the clean file in wrap-files.
alter table wrap_designs add column if not exists file_path text;
