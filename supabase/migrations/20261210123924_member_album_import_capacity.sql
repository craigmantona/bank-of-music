begin;

create or replace function public.reserve_remote_album_import_slot(
  p_user_id uuid,
  p_release_id uuid,
  p_release_group_id uuid default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz;
  v_lease_token uuid := gen_random_uuid();
  v_attempt_id bigint;
  v_existing_lease public.remote_album_import_leases%rowtype;
  v_oldest timestamptz;
  v_count integer;
  v_retry_after integer;
begin
  if p_user_id is null or p_release_id is null then
    raise exception 'Authenticated user and exact release identities are required' using errcode = '22023';
  end if;

  -- Take the same user lock as completion. The global lock serializes
  -- capacity checks and coalesces the same exact release across users.
  perform pg_advisory_xact_lock(hashtextextended('bom-remote-album-user:' || p_user_id::text, 0));
  perform pg_advisory_xact_lock(hashtextextended('bom-remote-album-global-capacity', 0));
  v_now := clock_timestamp();

  -- A crashed Edge invocation must not hold capacity forever. Treat expiry as
  -- a transient failure and release capacity.
  update public.remote_album_import_attempts attempt
  set outcome = 'transient_failure', completed_at = v_now
  from public.remote_album_import_leases lease
  where lease.expires_at <= v_now
    and attempt.id = lease.attempt_id
    and attempt.outcome = 'started';

  delete from public.remote_album_import_leases lease
  where lease.expires_at <= v_now;

  select * into v_existing_lease
  from public.remote_album_import_leases lease
  where lease.release_id = p_release_id;

  if found then
    v_retry_after := greatest(1, ceil(extract(epoch from (v_existing_lease.expires_at - v_now)))::integer);
    return jsonb_build_object(
      'allowed', false,
      'reason', 'release_in_progress',
      'retry_after_seconds', least(v_retry_after, 10),
      'coalesced', true
    );
  end if;

  if exists (select 1 from public.remote_album_import_leases lease where lease.user_id = p_user_id) then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'user_import_in_progress',
      'retry_after_seconds', 5,
      'coalesced', false
    );
  end if;

  select count(*) into v_count
  from public.remote_album_import_leases;

  if v_count >= 4 then
    return jsonb_build_object(
      'allowed', false,
      'reason', 'global_capacity',
      'retry_after_seconds', 5,
      'coalesced', false
    );
  end if;

  -- Repeated invalid releases trigger a short cooldown. Successful imports
  -- and temporary provider or capacity failures never spend an allowance.
  select count(*), min(attempt.completed_at)
    into v_count, v_oldest
  from public.remote_album_import_attempts attempt
  where attempt.user_id = p_user_id
    and attempt.outcome = 'invalid_failure'
    and attempt.attempted_at >= v_now - interval '3 minutes'
    and attempt.completed_at > v_now - interval '1 minute';

  if v_count >= 8 then
    v_retry_after := greatest(1, ceil(extract(epoch from (v_oldest + interval '1 minute' - v_now)))::integer);
    return jsonb_build_object('allowed', false, 'reason', 'recent_invalid_releases',
      'retry_after_seconds', v_retry_after);
  end if;

  insert into public.remote_album_import_attempts(
    user_id, release_id, release_group_id, lease_token, outcome, attempted_at
  ) values (
    p_user_id, p_release_id, p_release_group_id, v_lease_token, 'started', v_now
  ) returning id into v_attempt_id;

  insert into public.remote_album_import_leases(
    release_id, release_group_id, user_id, attempt_id, lease_token, acquired_at, expires_at
  ) values (
    p_release_id, p_release_group_id, p_user_id, v_attempt_id, v_lease_token,
    v_now, v_now + interval '2 minutes'
  );

  return jsonb_build_object('allowed', true, 'lease_token', v_lease_token);
end;
$$;

-- Use the same timestamp as the catalogue workers. Foreground requests
-- only claim a slot once it is available, so losing callers cannot build up
-- a queue of reservations. Provider backoff applies to foreground requests.
alter table public.catalogue_worker_state
  add column member_musicbrainz_retry_at timestamptz not null default '-infinity';

create function public.claim_member_musicbrainz_slot(p_retry_after_seconds integer default null)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_now timestamptz;
  v_next timestamptz;
begin
  insert into public.catalogue_worker_state(singleton)
  values (true) on conflict (singleton) do nothing;

  select greatest(state.next_musicbrainz_at, state.member_musicbrainz_retry_at)
    into v_next
  from public.catalogue_worker_state state
  where state.singleton
  for update;

  v_now := clock_timestamp();
  if p_retry_after_seconds is not null then
    update public.catalogue_worker_state
    set member_musicbrainz_retry_at = greatest(member_musicbrainz_retry_at,
      v_now + make_interval(secs => greatest(1, least(p_retry_after_seconds, 86400))))
    where singleton;
    return 0;
  end if;

  if v_next > v_now then
    return ceil(extract(epoch from (v_next - v_now)) * 1000)::integer;
  end if;

  update public.catalogue_worker_state
  set next_musicbrainz_at = v_now + interval '1.1 seconds'
  where singleton;
  return 0;
end;
$$;

revoke all on function public.claim_member_musicbrainz_slot(integer) from public, anon, authenticated;
grant execute on function public.claim_member_musicbrainz_slot(integer) to service_role;

commit;
