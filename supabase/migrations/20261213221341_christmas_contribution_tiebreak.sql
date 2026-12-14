begin;

alter table public.christmas_number_one_years
  add column contribution_announced_at timestamptz,
  add column contribution_enabled_at timestamptz,
  add column contribution_snapshot jsonb,
  add constraint christmas_contribution_lifecycle check (
    (contribution_enabled_at is null or
      (contribution_announced_at is not null and contribution_enabled_at >= contribution_announced_at))
    and (contribution_snapshot is null or contribution_enabled_at is not null)
  );

alter table public.christmas_number_one_admin_audit
  drop constraint christmas_number_one_admin_audit_action_check,
  add constraint christmas_number_one_admin_audit_action_check check (action in (
    'approve_voting', 'revoke_voting', 'resolve_tie', 'approve_reveal', 'revoke_reveal',
    'announce_contribution_rule', 'enable_contribution_rule'
  ));

create function private.keep_christmas_contribution_snapshot()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if old.contribution_snapshot is not null and new.contribution_snapshot is distinct from old.contribution_snapshot then
    raise exception 'The voting-cutoff contribution snapshot is permanent' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger keep_christmas_contribution_snapshot
  before update of contribution_snapshot on public.christmas_number_one_years
  for each row execute function private.keep_christmas_contribution_snapshot();

create function private.christmas_contribution_now()
returns timestamptz language sql volatile set search_path = ''
as $$ select clock_timestamp() $$;

create function private.christmas_contribution_cutoff(p_year smallint)
returns timestamptz language sql immutable set search_path = ''
as $$ select (private.christmas_number_one_schedule(p_year) ->> 'closesAt')::timestamptz $$;

create function private.capture_christmas_contribution_snapshot(p_year smallint)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_cutoff timestamptz := private.christmas_contribution_cutoff(p_year);
begin
  if private.christmas_contribution_now() < v_cutoff
    or not exists (select 1 from public.christmas_number_one_years
      where year = p_year and contribution_enabled_at is not null and contribution_snapshot is null)
  then return; end if;

  -- Use a fresh read after waiting for all pre-cutoff writes to finish.
  if current_setting('transaction_isolation') <> 'read committed' then
    raise exception 'Retry Christmas contribution capture in a read committed transaction' using errcode = '40001';
  end if;
  perform pg_advisory_xact_lock(1602881329, p_year);
  if not exists (select 1 from public.christmas_number_one_years
    where year = p_year and contribution_enabled_at is not null and contribution_snapshot is null)
  then return; end if;

  with vote_counts as (
    select canonical_recording_id as id, count(*) as votes
    from public.christmas_number_one_votes where year = p_year
    group by canonical_recording_id
  ), leaders as (
    select * from vote_counts where votes = (select max(votes) from vote_counts)
  ), tied_voters as (
    select vote.user_id, vote.canonical_recording_id as candidate_id
    from public.christmas_number_one_votes vote
    join leaders on leaders.id = vote.canonical_recording_id
    where vote.year = p_year and (select count(*) from leaders) > 1
  ), song_ratings as (
    -- Legacy occurrence rows and their canonical copies represent one rating.
    select distinct voter.candidate_id, voter.user_id,
      coalesce('canonical:' || coalesce(r.canonical_song_id, s.canonical_song_id)::text,
               'song:' || r.song_id::text) as identity
    from tied_voters voter
    join public.song_ratings r on r.user_id = voter.user_id
    left join public.songs s on s.id = r.song_id
    where coalesce(r.canonical_song_id, s.canonical_song_id) is not null or r.song_id is not null
    union
    -- Reconciliation retains the old rows for audit. Active unresolved ratings
    -- remain genuine song contributions, including saved zeroes.
    select voter.candidate_id, voter.user_id,
      coalesce('canonical:' || entry.canonical_song_id::text, 'historical:' || r.chart_entry_id::text)
    from tied_voters voter
    join public.historical_chart_entry_ratings r on r.user_id = voter.user_id
    join public.quick_rate_collection_tracks entry on entry.id = r.chart_entry_id
    where entry.collection_key = 'uk-number-ones' and entry.match_status = 'unresolved'
      and entry.song_id is null
  ), album_ratings as (
    select distinct voter.candidate_id, voter.user_id,
      coalesce('album:' || coalesce(r.album_id, catalogue.id)::text,
               'legacy:' || jsonb_build_array(lower(trim(r.artist_name)), lower(trim(r.album_title)))::text) as identity
    from tied_voters voter
    join public.ratings r on r.user_id = voter.user_id
    left join lateral (
      select min(a.id) as id from public.albums a
      where r.album_id is null and lower(trim(a.title)) = lower(trim(r.album_title))
        and lower(trim(a.artist)) = lower(trim(r.artist_name))
      having count(*) = 1
    ) catalogue on true
    where r.album_id is not null or nullif(trim(r.album_title), '') is not null
  ), song_counts as (
    select candidate_id, count(*) as ratings from song_ratings group by candidate_id
  ), album_counts as (
    select candidate_id, count(*) as ratings from album_ratings group by candidate_id
  )
  update public.christmas_number_one_years
  set contribution_snapshot = jsonb_build_object(
    'cutoffEpoch', extract(epoch from v_cutoff)::bigint,
    'leaders', coalesce((
      select jsonb_object_agg(leaders.id, jsonb_build_object(
        'votes', leaders.votes, 'songRatings', coalesce(song_counts.ratings, 0),
        'albumRatings', coalesce(album_counts.ratings, 0)
      ))
      from leaders
      left join song_counts on song_counts.candidate_id = leaders.id
      left join album_counts on album_counts.candidate_id = leaders.id
      where (select count(*) from leaders) > 1
    ), '{}'::jsonb)
  )
  where year = p_year and contribution_snapshot is null;
end;
$$;

create function private.guard_christmas_contribution_write()
returns trigger language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_now timestamptz := private.christmas_contribution_now();
  v_london timestamp := v_now at time zone 'Europe/London';
  v_year smallint := extract(year from v_london);
  v_annual record;
begin
  -- Check prior years too. A job outage or a quiet site can span year rollover.
  for v_annual in
    select year, contribution_enabled_at from public.christmas_number_one_years
    where contribution_announced_at is not null and contribution_snapshot is null
      and private.christmas_contribution_cutoff(year) <= v_now
    order by year
  loop
    if v_annual.contribution_enabled_at is null then
      -- An activation already holding the exclusive lock may still be committing.
      if not pg_try_advisory_xact_lock_shared(1602881329, v_annual.year) then
        raise exception 'Christmas voting just closed. Retry the rating change.' using errcode = '40001';
      end if;
      if not exists (select 1 from public.christmas_number_one_years
        where year = v_annual.year and contribution_enabled_at is not null) then
        continue;
      end if;
    end if;
    -- Avoid waiting for cutoff while holding locks from a rating RPC or an
    -- in-flight transaction. Cron waits independently. Writers can safely retry.
    if not pg_try_advisory_xact_lock(1602881329, v_annual.year) then
      raise exception 'Christmas voting is closing. Retry the rating change.' using errcode = '40001';
    end if;
    perform private.capture_christmas_contribution_snapshot(v_annual.year);
  end loop;

  if extract(month from v_london) = 12 and v_now < private.christmas_contribution_cutoff(v_year) then
    -- Concurrent pre-cutoff writes proceed together. Closure waits for their commits.
    perform pg_advisory_xact_lock_shared(1602881329, v_year);
    if private.christmas_contribution_now() >= private.christmas_contribution_cutoff(v_year)
      and exists (select 1 from public.christmas_number_one_years
        where year = v_year and contribution_enabled_at is not null and contribution_snapshot is null)
    then
      raise exception 'Christmas voting just closed. Retry the rating change.' using errcode = '40001';
    end if;
  end if;
  return null;
end;
$$;

create trigger christmas_contribution_album_ratings
  before insert or update or delete or truncate on public.ratings
  for each statement execute function private.guard_christmas_contribution_write();
create trigger christmas_contribution_song_ratings
  before insert or update or delete or truncate on public.song_ratings
  for each statement execute function private.guard_christmas_contribution_write();
create trigger christmas_contribution_historical_ratings
  before insert or update or delete or truncate on public.historical_chart_entry_ratings
  for each statement execute function private.guard_christmas_contribution_write();
-- Catalogue reconciliation can change which existing rating is authoritative.
create trigger christmas_contribution_album_identity
  before insert or update of title, artist or delete on public.albums
  for each statement execute function private.guard_christmas_contribution_write();
create trigger christmas_contribution_song_identity
  before update of canonical_song_id, external_source, external_id or delete on public.songs
  for each statement execute function private.guard_christmas_contribution_write();
create trigger christmas_contribution_historical_identity
  before update of collection_key, match_status, song_id, canonical_song_id or delete
  on public.quick_rate_collection_tracks
  for each statement execute function private.guard_christmas_contribution_write();

alter function private.cast_bom_christmas_number_one_vote(smallint, uuid)
  rename to cast_bom_christmas_number_one_ballot;

create function private.cast_bom_christmas_number_one_vote(p_year smallint, p_canonical_recording_id uuid)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
begin
  if p_year = extract(year from private.christmas_contribution_now() at time zone 'Europe/London')::smallint
    and private.christmas_number_one_phase(p_year, private.christmas_number_one_now()) = 'open' then
    perform pg_advisory_xact_lock_shared(1602881329, p_year);
    if private.christmas_contribution_now() >= private.christmas_contribution_cutoff(p_year)
      and exists (select 1 from public.christmas_number_one_years
        where year = p_year and contribution_enabled_at is not null)
    then
      raise exception 'Christmas Number 1 voting is closed' using errcode = '22023';
    end if;
  end if;
  return private.cast_bom_christmas_number_one_ballot(p_year, p_canonical_recording_id);
end;
$$;

create function private.christmas_number_one_result_data(p_year smallint, p_admin boolean)
returns jsonb language sql stable security definer set search_path = ''
as $$
  with annual as (
    select * from public.christmas_number_one_years where year = p_year
  ), counts as (
    select candidate.canonical_recording_id id, recording.title, recording.artist,
      recording.preferred_spotify_track_id spotify_id, count(vote.user_id)::integer votes
    from public.christmas_number_one_candidates candidate
    join public.canonical_recordings recording on recording.id = candidate.canonical_recording_id
    left join public.christmas_number_one_votes vote
      on vote.canonical_recording_id = candidate.canonical_recording_id and vote.year = p_year
    group by candidate.canonical_recording_id, recording.title, recording.artist, recording.preferred_spotify_track_id
  ), vote_leaders as (
    select * from counts where votes > 0 and votes = (select max(votes) from counts)
  ), frozen as (
    select key, value from jsonb_each(case
      when jsonb_typeof((select contribution_snapshot -> 'leaders' from annual)) = 'object'
      then (select contribution_snapshot -> 'leaders' from annual) else '{}'::jsonb end)
  ), status as (
    select case
      when (select contribution_enabled_at from annual) is null then 'off'
      when (select contribution_snapshot from annual) is null then 'pending'
      when private.christmas_number_one_now() >= private.christmas_contribution_cutoff(p_year)
        and (select contribution_snapshot -> 'cutoffEpoch' from annual) = to_jsonb(
          extract(epoch from private.christmas_contribution_cutoff(p_year))::bigint)
        and jsonb_typeof((select contribution_snapshot -> 'leaders' from annual)) = 'object'
        and coalesce((select jsonb_object_agg(key, value -> 'votes') from frozen), '{}'::jsonb)
          = coalesce((select jsonb_object_agg(id, votes) from vote_leaders
                      where (select count(*) from vote_leaders) > 1), '{}'::jsonb)
        and not exists (
          select 1 from frozen where
            (jsonb_typeof(value -> 'songRatings') = 'number' and value ->> 'songRatings' ~ '^[0-9]{1,18}$'
             and jsonb_typeof(value -> 'albumRatings') = 'number' and value ->> 'albumRatings' ~ '^[0-9]{1,18}$')
            is not true
        ) then 'ready'
      else 'invalid' end as snapshot
  ), scored as (
    select counts.*, case when (select snapshot from status) = 'ready' then
      (frozen.value ->> 'songRatings')::bigint + (frozen.value ->> 'albumRatings')::bigint
    end as contribution
    from counts left join frozen on frozen.key = counts.id::text
  ), leaders as (
    select scored.* from scored join vote_leaders using (id)
    where contribution is not distinct from (select max(contribution) from scored)
  ), winner as (
    select leaders.*,
      (select count(*) from leaders) > 1 as tie_resolved
    from leaders
    where (select snapshot from status) in ('off', 'ready') and (
      (select count(*) from leaders) = 1 or id = (select tie_winner_canonical_recording_id from annual)
    )
  ), ranked as (
    select scored.*, row_number() over (
      order by votes desc, contribution desc nulls last,
        case when contribution is not null then id = (select id from winner) end desc nulls last,
        title, artist, id
    )::integer position,
      dense_rank() over (order by votes desc)::integer vote_rank,
      (votes > 0 and count(*) over (partition by votes) > 1) is_tied
    from scored
  )
  select jsonb_build_object(
    'year', p_year,
    'turnout', (select count(*) from public.christmas_number_one_votes where year = p_year),
    'ranking', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'title', title, 'artist', artist, 'spotifyId', spotify_id,
      'votes', votes, 'position', position, 'voteRank', vote_rank, 'isTied', is_tied
    ) order by position) from ranked where position <= 10), '[]'::jsonb),
    'leaderTie', coalesce((select jsonb_agg(jsonb_build_object(
      'id', id, 'title', title, 'artist', artist, 'votes', votes
    ) order by title, artist, id) from leaders
      where (select snapshot from status) in ('off', 'ready') and (select count(*) from leaders) > 1), '[]'::jsonb),
    'winner', (select jsonb_build_object(
      'id', id, 'title', title, 'artist', artist, 'spotifyId', spotify_id,
      'votes', votes, 'tieResolved', tie_resolved
    ) || case when contribution is not null and tie_resolved is false
        then '{"contributionTieBreak":true}'::jsonb else '{}'::jsonb end from winner),
    'publicationBlocked', (select snapshot from status) not in ('off', 'ready')
      or ((select count(*) from leaders) > 1 and not exists (select 1 from winner))
  ) || case when p_admin then jsonb_build_object(
    'contributionRule', case
      when (select contribution_enabled_at from annual) is not null then 'enabled'
      when (select contribution_announced_at from annual) is not null then 'announced'
      else 'off' end,
    'contributionSnapshotStatus', (select snapshot from status),
    'contributionCalculation', case when (select snapshot from status) = 'ready' then jsonb_build_object(
      'cutoff', private.christmas_contribution_cutoff(p_year),
      'leaders', coalesce((select jsonb_agg(frozen.value || jsonb_build_object(
        'title', scored.title, 'artist', scored.artist, 'total', scored.contribution
      ) order by scored.contribution desc, scored.title, scored.artist, scored.id)
        from frozen join scored on scored.id::text = frozen.key), '[]'::jsonb)
    ) end
  ) else '{}'::jsonb end
$$;

create or replace function private.christmas_number_one_results(p_year smallint)
returns jsonb language sql stable security definer set search_path = ''
as $$ select private.christmas_number_one_result_data(p_year, false) $$;

alter function public.get_bom_admin_christmas_number_one_results(smallint, boolean, text) set schema private;
alter function private.get_bom_admin_christmas_number_one_results(smallint, boolean, text)
  rename to get_bom_christmas_number_one_simulated_results;

create function public.get_bom_admin_christmas_number_one_results(
  p_year smallint, p_preview boolean default true, p_scenario text default 'leader'
)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
begin
  perform private.require_bom_admin();
  if p_preview is distinct from false then
    return private.get_bom_christmas_number_one_simulated_results(p_year, p_preview, p_scenario);
  end if;
  if p_year not between 2025 and 2100 then raise exception 'Unsupported results year' using errcode = '22023'; end if;
  if p_scenario not in ('leader', 'tie') then raise exception 'Unsupported preview results scenario' using errcode = '22023'; end if;
  return private.christmas_number_one_result_data(p_year, true) || '{"preview":false}'::jsonb;
end;
$$;

alter function private.admin_set_bom_christmas_number_one_year(smallint, text, uuid, text)
  rename to admin_set_bom_christmas_number_one_year_approvals;

create function private.admin_set_bom_christmas_number_one_year(
  p_year smallint, p_action text, p_winner_canonical_recording_id uuid default null, p_note text default null
)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_admin_id uuid := private.require_bom_admin();
  v_now timestamptz;
  v_result jsonb;
begin
  if p_action in ('announce_contribution_rule', 'enable_contribution_rule') then
    if p_year is null or p_year not between 2026 and 2100 then
      raise exception 'Unsupported contribution rule year' using errcode = '22023';
    end if;
    if p_action = 'enable_contribution_rule' then
      if nullif(trim(coalesce(p_note, '')), '') is null then
        raise exception 'Confirm release approval and voter notification before enabling the rule' using errcode = '22023';
      end if;
      perform pg_advisory_xact_lock(1602881329, p_year);
    end if;
    v_now := private.christmas_contribution_now();
    if v_now >= private.christmas_contribution_cutoff(p_year) then
      raise exception 'The contribution rule can only change before voting closes' using errcode = '22023';
    end if;
    insert into public.christmas_number_one_years(year) values (p_year) on conflict (year) do nothing;
    if p_action = 'announce_contribution_rule' then
      update public.christmas_number_one_years set contribution_announced_at = v_now, updated_at = v_now
      where year = p_year and contribution_announced_at is null and result_snapshot is null;
    else
      update public.christmas_number_one_years set contribution_enabled_at = v_now, updated_at = v_now
      where year = p_year and contribution_announced_at is not null and xmin <> pg_current_xact_id()::xid
        and contribution_enabled_at is null and result_snapshot is null;
    end if;
    if not found then raise exception 'The contribution rule is already set or still needs to be announced' using errcode = '22023'; end if;
    insert into public.christmas_number_one_admin_audit(year, action, admin_user_id, details)
    values (p_year, p_action, v_admin_id, jsonb_strip_nulls(jsonb_build_object('note', nullif(trim(p_note), ''))));
    return jsonb_build_object('ok', true, 'year', p_year, 'action', p_action, 'recordedAt', v_now);
  end if;

  if p_action in ('resolve_tie', 'approve_reveal') and exists (
    select 1 from public.christmas_number_one_years
    where year = p_year and contribution_enabled_at is not null
  ) then
    v_result := private.christmas_number_one_result_data(p_year, true);
    if v_result ->> 'contributionSnapshotStatus' <> 'ready' then
      raise exception 'A valid voting-cutoff contribution snapshot is required' using errcode = '55000';
    end if;
    if p_action = 'resolve_tie' and not exists (
      select 1 from jsonb_array_elements(v_result -> 'leaderTie') candidate
      where candidate ->> 'id' = p_winner_canonical_recording_id::text
    ) then
      raise exception 'Choose a first-place song still tied after the contribution calculation' using errcode = '22023';
    end if;
  end if;
  return private.admin_set_bom_christmas_number_one_year_approvals(
    p_year, p_action, p_winner_canonical_recording_id, p_note
  );
end;
$$;

alter function private.get_bom_christmas_number_one_state(smallint) rename to get_bom_christmas_number_one_ballot_state;

create function private.get_bom_christmas_number_one_state(p_year smallint default null)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare v_state jsonb := private.get_bom_christmas_number_one_ballot_state(p_year);
begin
  return v_state || jsonb_build_object('contributionRule', coalesce((
    select case when contribution_enabled_at is not null then 'enabled' else 'announced' end
    from public.christmas_number_one_years
    where year = (v_state ->> 'year')::smallint and contribution_announced_at is not null
  ), 'off'));
end;
$$;

-- Existing deployments already run pg_cron. A late or failed job is backed up
-- by the rating-write guards. Use the DB's London cutoff inside the job as well.
do $$
begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule(
      'bom-christmas-contribution-cutoff', '*/5 0-1 21 12 *',
      $job$select private.capture_christmas_contribution_snapshot(
        extract(year from private.christmas_contribution_now() at time zone 'Europe/London')::smallint
      )$job$
    );
  end if;
end;
$$;

revoke all on function
  private.keep_christmas_contribution_snapshot(),
  private.christmas_contribution_now(), private.christmas_contribution_cutoff(smallint),
  private.capture_christmas_contribution_snapshot(smallint), private.guard_christmas_contribution_write(),
  private.cast_bom_christmas_number_one_vote(smallint, uuid),
  private.cast_bom_christmas_number_one_ballot(smallint, uuid),
  private.christmas_number_one_result_data(smallint, boolean),
  private.get_bom_christmas_number_one_simulated_results(smallint, boolean, text),
  private.admin_set_bom_christmas_number_one_year(smallint, text, uuid, text),
  private.admin_set_bom_christmas_number_one_year_approvals(smallint, text, uuid, text),
  private.get_bom_christmas_number_one_state(smallint),
  private.get_bom_christmas_number_one_ballot_state(smallint)
  from public, anon, authenticated, service_role;
revoke all on function public.get_bom_admin_christmas_number_one_results(smallint, boolean, text)
  from public, anon, authenticated, service_role;
grant execute on function public.get_bom_admin_christmas_number_one_results(smallint, boolean, text)
  to authenticated;

commit;
