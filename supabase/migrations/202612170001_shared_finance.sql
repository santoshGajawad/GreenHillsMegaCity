-- Green Hills Mega City shared finance schema. Apply once in Supabase SQL editor.

create table if not exists public.app_members (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('admin', 'treasurer', 'member')),
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create table if not exists public.society_config (
  id boolean primary key default true check (id),
  block_a_flats integer not null default 70 check (block_a_flats > 0),
  block_b_flats integer not null default 85 check (block_b_flats > 0),
  block_c_flats integer not null default 60 check (block_c_flats > 0),
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id)
);
insert into public.society_config (id) values (true) on conflict (id) do nothing;

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  transaction_date date not null,
  accounting_month text not null check (accounting_month ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  paid_by_block text not null check (paid_by_block in ('A', 'B', 'C')),
  vendor text not null check (length(trim(vendor)) > 0),
  category text not null check (length(trim(category)) > 0),
  amount_paise bigint not null check (amount_paise > 0),
  notes text not null default '',
  created_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  updated_at timestamptz not null default now(),
  updated_by uuid not null default auth.uid() references auth.users(id),
  check (accounting_month = to_char(transaction_date, 'YYYY-MM'))
);
create index if not exists expenses_accounting_month_idx on public.expenses (accounting_month, transaction_date);
create table if not exists public.expense_audit_log (
  id bigint generated always as identity primary key,
  expense_id uuid not null,
  action text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  old_row jsonb,
  new_row jsonb,
  changed_at timestamptz not null default now(),
  changed_by uuid default auth.uid() references auth.users(id)
);
create table if not exists public.society_config_audit_log (
  id bigint generated always as identity primary key,
  old_values jsonb not null,
  new_values jsonb not null,
  changed_at timestamptz not null default now(),
  changed_by uuid default auth.uid() references auth.users(id)
);

create or replace function public.current_member_role()
returns text language sql stable security definer
set search_path = pg_catalog, public
as $$ select role from public.app_members where user_id = (select auth.uid()) and active = true limit 1 $$;
revoke all on function public.current_member_role() from public, anon;
grant execute on function public.current_member_role() to authenticated;

create or replace function public.record_expense_audit()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if (select auth.uid()) is null then raise exception 'Authenticated user context required'; end if;
  if tg_op = 'INSERT' then
    insert into public.expense_audit_log (expense_id, action, new_row, changed_by) values (new.id, tg_op, to_jsonb(new), (select auth.uid()));
    return new;
  elsif tg_op = 'UPDATE' then
    insert into public.expense_audit_log (expense_id, action, old_row, new_row, changed_by) values (new.id, tg_op, to_jsonb(old), to_jsonb(new), (select auth.uid()));
    return new;
  else
    insert into public.expense_audit_log (expense_id, action, old_row, changed_by) values (old.id, tg_op, to_jsonb(old), (select auth.uid()));
    return old;
  end if;
end
$$;
create or replace function public.set_expense_updated_fields()
returns trigger language plpgsql set search_path = pg_catalog
as $$
begin
  new.id := old.id;
  new.created_at := old.created_at;
  new.created_by := old.created_by;
  new.updated_at := now();
  new.updated_by := (select auth.uid());
  return new;
end
$$;
create or replace function public.record_society_config_audit()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.society_config_audit_log (old_values, new_values, changed_by)
  values (to_jsonb(old), to_jsonb(new), (select auth.uid()));
  return new;
end
$$;
revoke all on function public.record_expense_audit() from public, anon, authenticated;
revoke all on function public.set_expense_updated_fields() from public, anon, authenticated;
revoke all on function public.record_society_config_audit() from public, anon, authenticated;
drop trigger if exists expenses_audit on public.expenses;
create trigger expenses_audit after insert or update or delete on public.expenses for each row execute function public.record_expense_audit();
drop trigger if exists expenses_updated_fields on public.expenses;
create trigger expenses_updated_fields before update on public.expenses for each row execute function public.set_expense_updated_fields();
drop trigger if exists society_config_audit on public.society_config;
create trigger society_config_audit after update on public.society_config for each row execute function public.record_society_config_audit();

alter table public.app_members enable row level security;
alter table public.society_config enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_audit_log enable row level security;
alter table public.society_config_audit_log enable row level security;
drop policy if exists "Members can view their own membership" on public.app_members;
create policy "Members can view their own membership" on public.app_members for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists "Active members can view society config" on public.society_config;
create policy "Active members can view society config" on public.society_config for select to authenticated using ((select public.current_member_role()) is not null);
drop policy if exists "Admins can change society config" on public.society_config;
create policy "Admins can change society config" on public.society_config for update to authenticated using ((select public.current_member_role()) = 'admin') with check ((select public.current_member_role()) = 'admin' and updated_by = (select auth.uid()));
drop policy if exists "Active members can read expenses" on public.expenses;
create policy "Active members can read expenses" on public.expenses for select to authenticated using ((select public.current_member_role()) is not null);
drop policy if exists "Treasurers and admins can add expenses" on public.expenses;
create policy "Treasurers and admins can add expenses" on public.expenses for insert to authenticated with check ((select public.current_member_role()) in ('treasurer', 'admin') and created_by = (select auth.uid()) and updated_by = (select auth.uid()));
drop policy if exists "Treasurers and admins can edit expenses" on public.expenses;
create policy "Treasurers and admins can edit expenses" on public.expenses for update to authenticated using ((select public.current_member_role()) in ('treasurer', 'admin')) with check ((select public.current_member_role()) in ('treasurer', 'admin') and updated_by = (select auth.uid()));
drop policy if exists "Treasurers and admins can delete expenses" on public.expenses;
create policy "Treasurers and admins can delete expenses" on public.expenses for delete to authenticated using ((select public.current_member_role()) in ('treasurer', 'admin'));
drop policy if exists "Admins and treasurers can view audit history" on public.expense_audit_log;
create policy "Admins and treasurers can view audit history" on public.expense_audit_log for select to authenticated using ((select public.current_member_role()) in ('admin', 'treasurer'));
drop policy if exists "Admins can view configuration audit history" on public.society_config_audit_log;
create policy "Admins can view configuration audit history" on public.society_config_audit_log for select to authenticated using ((select public.current_member_role()) = 'admin');

revoke all on public.app_members, public.society_config, public.expenses, public.expense_audit_log, public.society_config_audit_log from public, anon, authenticated;
grant select on public.app_members to authenticated;
grant select, update on public.society_config to authenticated;
grant select, insert, update, delete on public.expenses to authenticated;
grant select on public.expense_audit_log to authenticated;
