-- Private receipt attachments. Members may view; only finance roles may upload.
-- Object names are scoped to the authenticated uploader and expense UUID.

alter table public.expenses add column if not exists receipt_path text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'expenses_receipt_path_guard' and conrelid = 'public.expenses'::regclass) then
    alter table public.expenses add constraint expenses_receipt_path_guard check (
      receipt_path is null or receipt_path ~ '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}[.](pdf|jpg|png|heic|heif)$'
    );
  end if;
end
$$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('expense-receipts', 'expense-receipts', false, 10485760,
        array['application/pdf','image/jpeg','image/png','image/heic','image/heif']::text[])
on conflict (id) do update set
  name = excluded.name,
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Supabase Storage manages this table and enables RLS itself. Do not ALTER it here;
-- the SQL Editor role is intentionally not the owner of storage.objects.

drop policy if exists "Active members can view expense receipts" on storage.objects;
create policy "Active members can view expense receipts"
  on storage.objects for select to authenticated
  using (bucket_id = 'expense-receipts' and (select public.current_member_role()) is not null);

drop policy if exists "Finance roles can upload own expense receipts" on storage.objects;
create policy "Finance roles can upload own expense receipts"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'expense-receipts'
    and (select public.current_member_role()) in ('admin', 'treasurer')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Finance roles can replace own expense receipts" on storage.objects;
create policy "Finance roles can replace own expense receipts"
  on storage.objects for update to authenticated
  using (
    bucket_id = 'expense-receipts'
    and (select public.current_member_role()) in ('admin', 'treasurer')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'expense-receipts'
    and (select public.current_member_role()) in ('admin', 'treasurer')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists "Finance roles can delete own expense receipts" on storage.objects;
create policy "Finance roles can delete own expense receipts"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'expense-receipts'
    and (select public.current_member_role()) in ('admin', 'treasurer')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- Restrictive guards ensure any pre-existing permissive Storage policies cannot
-- broaden access to this bucket. Other Storage buckets keep their own policy behavior.
drop policy if exists "Require active member for receipt reads" on storage.objects;
create policy "Require active member for receipt reads"
  on storage.objects as restrictive for select to authenticated
  using (bucket_id <> 'expense-receipts' or (select public.current_member_role()) is not null);

drop policy if exists "Require finance role for receipt inserts" on storage.objects;
create policy "Require finance role for receipt inserts"
  on storage.objects as restrictive for insert to authenticated
  with check (
    bucket_id <> 'expense-receipts' or (
      (select public.current_member_role()) in ('admin', 'treasurer')
      and (storage.foldername(name))[1] = (select auth.uid())::text
    )
  );

drop policy if exists "Require finance role for receipt updates" on storage.objects;
create policy "Require finance role for receipt updates"
  on storage.objects as restrictive for update to authenticated
  using (
    bucket_id <> 'expense-receipts' or (
      (select public.current_member_role()) in ('admin', 'treasurer')
      and (storage.foldername(name))[1] = (select auth.uid())::text
    )
  )
  with check (
    bucket_id <> 'expense-receipts' or (
      (select public.current_member_role()) in ('admin', 'treasurer')
      and (storage.foldername(name))[1] = (select auth.uid())::text
    )
  );

drop policy if exists "Require finance role for receipt deletes" on storage.objects;
create policy "Require finance role for receipt deletes"
  on storage.objects as restrictive for delete to authenticated
  using (
    bucket_id <> 'expense-receipts' or (
      (select public.current_member_role()) in ('admin', 'treasurer')
      and (storage.foldername(name))[1] = (select auth.uid())::text
    )
  );
