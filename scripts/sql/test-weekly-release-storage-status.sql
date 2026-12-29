\set ON_ERROR_STOP on
do $$
begin
  if not has_function_privilege('service_role','public.weekly_release_storage_bytes()','EXECUTE') then
    raise exception 'service_role cannot execute';
  end if;
  if has_function_privilege('anon','public.weekly_release_storage_bytes()','EXECUTE')
    or has_function_privilege('authenticated','public.weekly_release_storage_bytes()','EXECUTE')
    or has_function_privilege('unrelated','public.weekly_release_storage_bytes()','EXECUTE') then
    raise exception 'non-service role has execute privilege';
  end if;
  if (select prosecdef from pg_proc where oid='public.weekly_release_storage_bytes()'::regprocedure) then
    raise exception 'storage RPC must be security invoker';
  end if;
end $$;
set role service_role;
do $$
begin
  if public.weekly_release_storage_bytes() <> pg_catalog.pg_database_size(pg_catalog.current_database())
    or public.weekly_release_storage_bytes() <= 0 then
    raise exception 'storage telemetry mismatch';
  end if;
end $$;
select public.weekly_release_storage_bytes() as isolated_database_bytes;
reset role;
select 'weekly storage guard SQL and role permissions verified' as result;
