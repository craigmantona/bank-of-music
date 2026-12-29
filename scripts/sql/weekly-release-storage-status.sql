-- Proposed migration body, NOT applied. Generate a normal migration with the
-- Supabase CLI during an approved isolated release rehearsal.
begin;
create function public.weekly_release_storage_bytes()
returns bigint
language sql
stable
security invoker
set search_path = ''
as $$ select pg_catalog.pg_database_size(pg_catalog.current_database()); $$;
revoke all on function public.weekly_release_storage_bytes() from public, anon, authenticated;
grant execute on function public.weekly_release_storage_bytes() to service_role;
commit;
