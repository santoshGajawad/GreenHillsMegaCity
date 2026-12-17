-- Defense-in-depth for the shared society ledger.
-- Existing permissive role policies remain the minimum grants; restrictive
-- policies below make active membership a mandatory condition for every row.

drop policy if exists "Require active membership for own member row" on public.app_members;
create policy "Require active membership for own member row"
  on public.app_members as restrictive for select to authenticated
  using ((select public.current_member_role()) is not null);

drop policy if exists "Require active membership for society config" on public.society_config;
create policy "Require active membership for society config"
  on public.society_config as restrictive for all to authenticated
  using ((select public.current_member_role()) is not null)
  with check ((select public.current_member_role()) is not null);

drop policy if exists "Require active membership for expenses" on public.expenses;
create policy "Require active membership for expenses"
  on public.expenses as restrictive for all to authenticated
  using ((select public.current_member_role()) is not null)
  with check ((select public.current_member_role()) is not null);

drop policy if exists "Require finance role for expense audit history" on public.expense_audit_log;
create policy "Require finance role for expense audit history"
  on public.expense_audit_log as restrictive for select to authenticated
  using ((select public.current_member_role()) in ('admin', 'treasurer'));

drop policy if exists "Require admin role for configuration audit history" on public.society_config_audit_log;
create policy "Require admin role for configuration audit history"
  on public.society_config_audit_log as restrictive for select to authenticated
  using ((select public.current_member_role()) = 'admin');

-- Reassert least-privilege SQL grants. RLS remains the row-level authority.
revoke all on public.app_members, public.society_config, public.expenses,
  public.expense_audit_log, public.society_config_audit_log from public, anon;
revoke all on public.app_members, public.society_config, public.expenses,
  public.expense_audit_log, public.society_config_audit_log from authenticated;
grant select on public.app_members to authenticated;
grant select, update on public.society_config to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant select on public.expense_audit_log, public.society_config_audit_log to authenticated;

-- Bound free-text inputs to reduce accidental oversized writes/imports.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'expenses_vendor_length_guard' and conrelid = 'public.expenses'::regclass) then
    alter table public.expenses add constraint expenses_vendor_length_guard
      check (length(trim(vendor)) between 1 and 200) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'expenses_category_length_guard' and conrelid = 'public.expenses'::regclass) then
    alter table public.expenses add constraint expenses_category_length_guard
      check (length(trim(category)) between 1 and 100) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'expenses_notes_length_guard' and conrelid = 'public.expenses'::regclass) then
    alter table public.expenses add constraint expenses_notes_length_guard
      check (length(notes) <= 2000) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'expenses_amount_safe_integer_guard' and conrelid = 'public.expenses'::regclass) then
    alter table public.expenses add constraint expenses_amount_safe_integer_guard
      check (amount_paise between 1 and 9007199254740991) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'society_config_flat_count_guard' and conrelid = 'public.society_config'::regclass) then
    alter table public.society_config add constraint society_config_flat_count_guard
      check (block_a_flats between 1 and 10000 and block_b_flats between 1 and 10000 and block_c_flats between 1 and 10000) not valid;
  end if;
end
$$;
