-- FUTURE PUBLIC LAUNCH ONLY.
-- Apply after Feature Management wraps the official RPCs. This requires explicit
-- endpoint release approval and completed staging verification. Annual voting
-- approval and the Live setting are independent activation steps.
begin;
do $$
begin
  if to_regprocedure('public.set_bom_feature_state(text,text)') is null then
    raise exception 'Apply the reviewed Feature Management migration before granting seasonal RPC access';
  end if;
end;
$$;
grant execute on function public.cast_bom_christmas_number_one_vote(smallint, uuid) to authenticated;
grant execute on function public.get_bom_christmas_number_one_state(smallint) to anon, authenticated;
grant execute on function public.get_bom_christmas_number_one_archive() to anon, authenticated;
commit;
