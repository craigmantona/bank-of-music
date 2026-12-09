begin;

-- Accept the original Soundtracks table where that work has already been installed.
-- Its enabled flag and row remain compatible with the Soundtracks frontend.
create table if not exists public.feature_settings (
  feature_key text primary key,
  enabled boolean not null default false,
  updated_at timestamptz not null default timezone('utc', now()),
  updated_by uuid references auth.users(id) on delete set null
);
alter table public.feature_settings enable row level security;
alter table public.feature_settings add column state text;
alter table public.feature_settings add constraint feature_settings_state_check
  check (state in ('hidden', 'admin_preview', 'live', 'archived'));
alter table public.feature_settings add constraint seasonal_feature_settings_state_required
  check (feature_key not in ('christmas-top-100', 'christmas-number-one', 'james-bond-special') or state is not null);

-- Retain the legacy access path for the Soundtracks row only.
revoke all on table public.feature_settings from public, anon, authenticated;
grant select (feature_key, enabled) on public.feature_settings to anon, authenticated;
grant update (enabled) on public.feature_settings to authenticated;
drop policy if exists "Feature settings are publicly readable" on public.feature_settings;
create policy "Read classic film soundtrack setting" on public.feature_settings
  for select to anon, authenticated using (feature_key = 'classic-film-soundtracks');
drop policy if exists "Admins can update feature settings" on public.feature_settings;
create policy "Admins can update classic film soundtrack setting" on public.feature_settings
  for update to authenticated
  using (feature_key = 'classic-film-soundtracks' and (select private.is_bom_admin()))
  with check (feature_key = 'classic-film-soundtracks' and (select private.is_bom_admin()));

insert into public.feature_settings(feature_key, state) values
  ('christmas-top-100', 'live'),
  ('christmas-number-one', 'admin_preview'),
  ('james-bond-special', 'hidden');

create function public.get_bom_feature_states()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_object_agg(feature_key, state), '{}'::jsonb)
  from public.feature_settings
  where feature_key in ('christmas-top-100', 'christmas-number-one', 'james-bond-special')
    and (state in ('live', 'archived') or (select private.is_bom_admin()))
$$;

-- Move the existing logic behind the new state gate. Keep the public signatures
-- used by deployed clients, without carrying old client grants into private.
alter function public.cast_bom_christmas_number_one_vote(smallint, uuid) set schema private;
alter function public.get_bom_christmas_number_one_state(smallint) set schema private;
alter function public.get_bom_christmas_number_one_archive() set schema private;
alter function public.admin_set_bom_christmas_number_one_year(smallint, text, uuid, text) set schema private;
revoke all on function
  private.cast_bom_christmas_number_one_vote(smallint, uuid),
  private.get_bom_christmas_number_one_state(smallint),
  private.get_bom_christmas_number_one_archive(),
  private.admin_set_bom_christmas_number_one_year(smallint, text, uuid, text)
  from public, anon, authenticated, service_role;

create function public.cast_bom_christmas_number_one_vote(p_year smallint, p_canonical_recording_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_state text;
begin
  -- Shared among vote transactions, exclusive against visibility and year changes.
  select state into v_state from public.feature_settings
    where feature_key = 'christmas-number-one' for share;
  if v_state is distinct from 'live' then
    raise exception 'Christmas Number 1 voting is unavailable' using errcode = '42501';
  end if;
  -- A retained tab cannot vote for another year, even if given a candidate ID.
  if p_year is distinct from extract(year from private.christmas_number_one_now() at time zone 'Europe/London')::smallint then
    raise exception 'Christmas Number 1 voting is unavailable for that year' using errcode = '22023';
  end if;
  return private.cast_bom_christmas_number_one_vote(p_year, p_canonical_recording_id);
end;
$$;

create function public.get_bom_christmas_number_one_state(p_year smallint default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_state text;
  v_competition jsonb;
begin
  select state into v_state from public.feature_settings where feature_key = 'christmas-number-one';
  if v_state = 'live' then
    return private.get_bom_christmas_number_one_state(p_year);
  elsif v_state = 'archived' then
    v_competition := private.get_bom_christmas_number_one_state(p_year);
    if v_competition ->> 'phase' = 'revealed' then
      return jsonb_build_object('year', v_competition -> 'year', 'phase', 'revealed', 'results', v_competition -> 'results');
    end if;
    return jsonb_build_object('phase', 'archived');
  end if;
  return jsonb_build_object('phase', 'disabled');
end;
$$;

create function public.get_bom_christmas_number_one_archive()
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when exists (
    select 1 from public.feature_settings
    where feature_key = 'christmas-number-one' and state in ('live', 'archived')
  ) then private.get_bom_christmas_number_one_archive() else '[]'::jsonb end
$$;

create function public.admin_set_bom_christmas_number_one_year(
  p_year smallint, p_action text, p_winner_canonical_recording_id uuid default null, p_note text default null
)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_bom_admin();
  perform 1 from public.feature_settings where feature_key = 'christmas-number-one' for update;
  return private.admin_set_bom_christmas_number_one_year(p_year, p_action, p_winner_canonical_recording_id, p_note);
end;
$$;

create function private.bom_christmas_number_one_released()
returns boolean language sql stable set search_path = ''
as $$
  select has_function_privilege('authenticated', 'public.cast_bom_christmas_number_one_vote(smallint,uuid)', 'EXECUTE')
     and has_function_privilege('authenticated', 'public.get_bom_christmas_number_one_state(smallint)', 'EXECUTE')
     and has_function_privilege('authenticated', 'public.get_bom_christmas_number_one_archive()', 'EXECUTE')
     and has_function_privilege('anon', 'public.get_bom_christmas_number_one_state(smallint)', 'EXECUTE')
     and has_function_privilege('anon', 'public.get_bom_christmas_number_one_archive()', 'EXECUTE')
$$;

create function public.get_bom_admin_christmas_number_one_release(p_year smallint)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_annual public.christmas_number_one_years%rowtype;
begin
  perform private.require_bom_admin();
  select * into v_annual from public.christmas_number_one_years where year = p_year;
  return jsonb_build_object(
    'votingApproved', v_annual.voting_approved_at is not null,
    'revealApproved', v_annual.reveal_approved_at is not null,
    'released', private.bom_christmas_number_one_released()
  );
end;
$$;

create function public.set_bom_feature_state(p_feature_key text, p_state text)
returns text language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_admin uuid := private.require_bom_admin();
begin
  if p_feature_key is null or p_feature_key not in ('christmas-top-100', 'christmas-number-one', 'james-bond-special')
     or p_state is null or p_state not in ('hidden', 'admin_preview', 'live', 'archived') then
    raise exception 'Unsupported feature or state' using errcode = '22023';
  end if;

  if p_feature_key = 'christmas-number-one' and p_state = 'live' then
    perform 1 from public.feature_settings where feature_key = p_feature_key for update;
    if not private.bom_christmas_number_one_released() then
      raise exception 'Christmas Number 1 requires approved public RPC grants' using errcode = '42501';
    end if;
    if not exists (
      select 1 from public.christmas_number_one_years
      where year = extract(year from private.christmas_number_one_now() at time zone 'Europe/London')::smallint
        and voting_approved_at is not null
    ) then
      raise exception 'Approve voting for the current UK year before going Live' using errcode = '42501';
    end if;
  end if;

  update public.feature_settings
  set state = p_state, updated_at = clock_timestamp(), updated_by = v_admin
  where feature_key = p_feature_key;
  if not found then
    raise exception 'Feature setting unavailable' using errcode = '55000';
  end if;
  return p_state;
end;
$$;

revoke all on function private.bom_christmas_number_one_released() from public, anon, authenticated, service_role;
revoke all on function
  public.cast_bom_christmas_number_one_vote(smallint, uuid),
  public.get_bom_christmas_number_one_state(smallint),
  public.get_bom_christmas_number_one_archive(),
  public.admin_set_bom_christmas_number_one_year(smallint, text, uuid, text),
  public.get_bom_admin_christmas_number_one_release(smallint),
  public.get_bom_feature_states(),
  public.set_bom_feature_state(text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.get_bom_feature_states() to anon, authenticated;
grant execute on function
  public.admin_set_bom_christmas_number_one_year(smallint, text, uuid, text),
  public.get_bom_admin_christmas_number_one_release(smallint),
  public.set_bom_feature_state(text, text)
  to authenticated;

-- The separately reviewed launch-permissions file must target these wrappers.
commit;
