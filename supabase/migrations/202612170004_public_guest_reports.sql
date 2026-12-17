-- Explicitly public, read-only guest reports. Anyone with the project URL and
-- publishable key can read all expense rows and the specified report columns.
-- Notes, receipt paths, memberships, and audit tables remain unavailable to anon.

drop policy if exists "Public guests can view expense reports" on public.expenses;
create policy "Public guests can view expense reports"
  on public.expenses for select to anon
  using (true);

drop policy if exists "Public guests can view block counts" on public.society_config;
create policy "Public guests can view block counts"
  on public.society_config for select to anon
  using (true);

revoke all on table public.expenses from anon;
revoke select (id, transaction_date, accounting_month, paid_by_block, vendor, category, amount_paise)
  on table public.expenses from anon;
grant select (id, transaction_date, accounting_month, paid_by_block, vendor, category, amount_paise)
  on table public.expenses to anon;

revoke all on table public.society_config from anon;
revoke select (id, block_a_flats, block_b_flats, block_c_flats)
  on table public.society_config from anon;
grant select (id, block_a_flats, block_b_flats, block_c_flats)
  on table public.society_config to anon;
