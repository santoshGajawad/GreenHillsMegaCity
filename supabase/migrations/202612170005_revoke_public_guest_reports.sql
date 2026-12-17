-- Revoke the anonymous guest-report access introduced by migration 004.
-- This migration removes permissions and policies only; it does not delete data.

drop policy if exists "Public guests can view expense reports" on public.expenses;
drop policy if exists "Public guests can view block counts" on public.society_config;

revoke all on table public.expenses from public, anon;
revoke select (id, transaction_date, accounting_month, paid_by_block, vendor, category, amount_paise)
  on table public.expenses from public, anon;

revoke all on table public.society_config from public, anon;
revoke select (id, block_a_flats, block_b_flats, block_c_flats)
  on table public.society_config from public, anon;
