begin;

-- Keep official results and the permanent annual snapshot unchanged. Redact at
-- the browser API boundary; the admin-only results endpoint stays exact.
create function private.christmas_public_vote_count(p_item jsonb)
returns jsonb language sql immutable set search_path = ''
as $$
  select case
    when jsonb_typeof(p_item) <> 'object' then p_item
    when case when jsonb_typeof(p_item -> 'votes') = 'number'
      then (p_item ->> 'votes')::numeric >= 5 else false end then p_item
    else p_item - 'votes'
  end
$$;

create function private.christmas_public_result_counts(p_results jsonb)
returns jsonb language plpgsql immutable set search_path = ''
as $$
declare
  v_results jsonb := p_results;
  v_key text;
  v_items jsonb;
begin
  if jsonb_typeof(v_results) is distinct from 'object' then return v_results; end if;
  if not (case when jsonb_typeof(v_results -> 'turnout') = 'number'
    then (v_results ->> 'turnout')::numeric >= 5 else false end)
  then v_results := v_results - 'turnout'; end if;
  if jsonb_typeof(v_results -> 'winner') = 'object' then
    v_results := jsonb_set(v_results, '{winner}', private.christmas_public_vote_count(v_results -> 'winner'), false);
  end if;
  foreach v_key in array array['ranking', 'leaderTie'] loop
    if jsonb_typeof(v_results -> v_key) = 'array' then
      select coalesce(jsonb_agg(private.christmas_public_vote_count(item) order by ord), '[]'::jsonb)
      into v_items from jsonb_array_elements(v_results -> v_key) with ordinality as t(item, ord);
      v_results := jsonb_set(v_results, array[v_key], v_items, false);
    end if;
  end loop;
  return v_results;
end;
$$;

create or replace function public.get_bom_christmas_number_one_state(p_year smallint default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_state text;
  v_competition jsonb;
begin
  select state into v_state from public.feature_settings where feature_key = 'christmas-number-one';
  if v_state in ('live', 'archived') then
    v_competition := private.get_bom_christmas_number_one_state(p_year);
    if jsonb_typeof(v_competition -> 'results') = 'object' then
      v_competition := jsonb_set(v_competition, '{results}',
        private.christmas_public_result_counts(v_competition -> 'results'), false);
    end if;
    if v_state = 'live' then return v_competition; end if;
    if v_competition ->> 'phase' = 'revealed' then
      return jsonb_build_object('year', v_competition -> 'year', 'phase', 'revealed', 'results', v_competition -> 'results');
    end if;
    return jsonb_build_object('phase', 'archived');
  end if;
  return jsonb_build_object('phase', 'disabled');
end;
$$;

create or replace function public.get_bom_christmas_number_one_archive()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when exists (
    select 1 from public.feature_settings
    where feature_key = 'christmas-number-one' and state in ('live', 'archived')
  ) then (
    select coalesce(jsonb_agg(private.christmas_public_vote_count(item) order by ord), '[]'::jsonb)
    from jsonb_array_elements(private.get_bom_christmas_number_one_archive()) with ordinality as t(item, ord)
  ) else '[]'::jsonb end
$$;

revoke all on function private.christmas_public_vote_count(jsonb),
  private.christmas_public_result_counts(jsonb) from public, anon, authenticated, service_role;

commit;
