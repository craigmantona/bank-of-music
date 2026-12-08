begin;

-- Persist only thresholded, non-identifying community projections. These
-- public tables are the complete app-role contract: no parallel exact summary
-- exists in a hidden schema that could bypass this boundary later.
create schema if not exists private;

-- Existing private functions historically relied on the schema being hidden,
-- while PostgreSQL grants function execution to PUBLIC by default. Revoke that
-- inherited capability before this migration grants schema USAGE for the two
-- explicitly bounded helpers below.
revoke execute on all functions in schema private
  from public, anon, authenticated;
grant execute on all functions in schema private to service_role;
-- PostgreSQL's built-in PUBLIC function grant is global, so a schema-scoped
-- default revoke cannot remove it. Make future functions opt-in everywhere;
-- the explicit grants below remain the application contract.
alter default privileges for role postgres
  revoke execute on functions from public;
alter default privileges for role postgres in schema private
  revoke execute on functions from anon, authenticated;
alter default privileges for role postgres in schema private
  grant execute on functions to service_role;

create index if not exists ratings_album_user_aggregate_idx
  on public.ratings (album_id, user_id, rating)
  where album_id is not null;

create index if not exists song_ratings_song_user_aggregate_idx
  on public.song_ratings (song_id, user_id, created_at desc, id desc)
  where canonical_song_id is null and song_id is not null;

create index if not exists song_ratings_canonical_user_aggregate_idx
  on public.song_ratings (canonical_song_id, user_id, created_at desc, id desc)
  where canonical_song_id is not null;

create table public.community_album_rating_summaries (
  album_id bigint primary key references public.albums(id) on delete cascade,
  rounded_average numeric not null check (
    rounded_average between 0 and 10
    and rounded_average * 2 = trunc(rounded_average * 2)
  ),
  rating_count_band text not null check (
    rating_count_band in ('3–5', '6–10', '11+')
  )
);

create table public.community_song_rating_summaries (
  rating_key text primary key check (
    rating_key like 'canonical:%' or rating_key like 'song:%'
  ),
  canonical_song_id uuid references public.canonical_recordings(id) on delete cascade,
  song_id bigint references public.songs(id) on delete cascade,
  rounded_average numeric not null check (
    rounded_average between 0 and 10
    and rounded_average * 2 = trunc(rounded_average * 2)
  ),
  rating_count_band text not null check (
    rating_count_band in ('3–5', '6–10', '11+')
  ),
  constraint song_rating_community_summary_identity_check check (
    (canonical_song_id is not null and song_id is null)
    or (canonical_song_id is null and song_id is not null)
  )
);

create index community_song_rating_summaries_canonical_idx
  on public.community_song_rating_summaries (canonical_song_id)
  where canonical_song_id is not null;
create index community_song_rating_summaries_song_idx
  on public.community_song_rating_summaries (song_id)
  where song_id is not null;

create table public.community_historical_chart_rating_summaries (
  chart_entry_id bigint primary key
    references public.quick_rate_collection_tracks(id) on delete cascade,
  rounded_average numeric not null check (
    rounded_average between 0 and 10
    and rounded_average * 2 = trunc(rounded_average * 2)
  ),
  rating_count_band text not null check (
    rating_count_band in ('3–5', '6–10', '11+')
  )
);

alter table public.community_album_rating_summaries enable row level security;
alter table public.community_song_rating_summaries enable row level security;
alter table public.community_historical_chart_rating_summaries enable row level security;

create policy "Thresholded album summaries are readable"
  on public.community_album_rating_summaries
  for select to anon, authenticated using (true);
create policy "Thresholded song summaries are readable"
  on public.community_song_rating_summaries
  for select to anon, authenticated using (true);
create policy "Thresholded historical summaries are readable"
  on public.community_historical_chart_rating_summaries
  for select to anon, authenticated using (true);

revoke all on table public.community_album_rating_summaries
  from public, anon, authenticated;
revoke all on table public.community_song_rating_summaries
  from public, anon, authenticated;
revoke all on table public.community_historical_chart_rating_summaries
  from public, anon, authenticated;
grant all on table public.community_album_rating_summaries to service_role;
grant all on table public.community_song_rating_summaries to service_role;
grant all on table public.community_historical_chart_rating_summaries to service_role;
grant select on table public.community_album_rating_summaries
  to anon, authenticated;
grant select on table public.community_song_rating_summaries
  to anon, authenticated;
grant select on table public.community_historical_chart_rating_summaries
  to anon, authenticated;

create or replace function private.song_rating_identity(
  p_canonical_song_id uuid,
  p_song_id bigint
)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when p_canonical_song_id is not null
      then 'canonical:' || p_canonical_song_id::text
    when p_song_id is null then null
    when song.canonical_song_id is not null
      then 'canonical:' || song.canonical_song_id::text
    else 'song:' || p_song_id::text
  end
  from (select 1) seed
  left join public.songs song on song.id = p_song_id;
$$;

create or replace function private.refresh_album_rating_community_summary(
  p_album_id bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_album_id is null then return; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('bom:album-rating:' || p_album_id::text, 0)
  );

  insert into public.community_album_rating_summaries (
    album_id, rounded_average, rating_count_band
  )
  select
    p_album_id,
    round(avg(effective.rating)::numeric * 2) / 2,
    case
      when count(*) <= 5 then '3–5'
      when count(*) <= 10 then '6–10'
      else '11+'
    end
  from (
    select distinct on (rating_row.user_id) rating_row.rating
    from public.ratings rating_row
    where rating_row.album_id = p_album_id
    order by rating_row.user_id, rating_row.created_at desc, rating_row.id desc
  ) effective
  having count(*) >= 3
  on conflict (album_id) do update set
    rounded_average = excluded.rounded_average,
    rating_count_band = excluded.rating_count_band;

  if not found then
    delete from public.community_album_rating_summaries
    where album_id = p_album_id;
  end if;
end;
$$;

create or replace function private.refresh_song_rating_community_summary(
  p_identity_key text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_canonical_song_id uuid;
  v_song_id bigint;
begin
  if p_identity_key is null then return; end if;
  if p_identity_key like 'canonical:%' then
    v_canonical_song_id := substring(p_identity_key from 11)::uuid;
  elsif p_identity_key like 'song:%' then
    v_song_id := substring(p_identity_key from 6)::bigint;
  else
    raise exception 'Unsupported song rating identity'
      using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('bom:song-rating:' || p_identity_key, 0)
  );

  insert into public.community_song_rating_summaries (
    rating_key, canonical_song_id, song_id,
    rounded_average, rating_count_band
  )
  with candidates as (
    select
      rating_row.user_id,
      rating_row.rating,
      row_number() over (
        partition by rating_row.user_id
        order by
          (rating_row.canonical_song_id is not null) desc,
          rating_row.created_at desc,
          rating_row.id desc
      ) as preference
    from public.song_ratings rating_row
    left join public.songs song on song.id = rating_row.song_id
    where
      (v_canonical_song_id is not null and
        coalesce(rating_row.canonical_song_id, song.canonical_song_id) = v_canonical_song_id)
      or
      (v_song_id is not null and
        rating_row.canonical_song_id is null and
        rating_row.song_id = v_song_id and
        song.canonical_song_id is null)
  ), effective as (
    select rating from candidates where preference = 1
  )
  select
    p_identity_key,
    v_canonical_song_id,
    v_song_id,
    round(avg(effective.rating)::numeric * 2) / 2,
    case
      when count(*) <= 5 then '3–5'
      when count(*) <= 10 then '6–10'
      else '11+'
    end
  from effective
  having count(*) >= 3
  on conflict (rating_key) do update set
    canonical_song_id = excluded.canonical_song_id,
    song_id = excluded.song_id,
    rounded_average = excluded.rounded_average,
    rating_count_band = excluded.rating_count_band;

  if not found then
    delete from public.community_song_rating_summaries
    where rating_key = p_identity_key;
  end if;
end;
$$;

create or replace function private.refresh_historical_chart_rating_community_summary(
  p_chart_entry_id bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_chart_entry_id is null then return; end if;
  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('bom:historical-rating:' || p_chart_entry_id::text, 0)
  );

  insert into public.community_historical_chart_rating_summaries (
    chart_entry_id, rounded_average, rating_count_band
  )
  select
    p_chart_entry_id,
    round(avg(rating_row.rating)::numeric * 2) / 2,
    case
      when count(distinct rating_row.user_id) <= 5 then '3–5'
      when count(distinct rating_row.user_id) <= 10 then '6–10'
      else '11+'
    end
  from public.historical_chart_entry_ratings rating_row
  where rating_row.chart_entry_id = p_chart_entry_id
  having count(distinct rating_row.user_id) >= 3
  on conflict (chart_entry_id) do update set
    rounded_average = excluded.rounded_average,
    rating_count_band = excluded.rating_count_band;

  if not found then
    delete from public.community_historical_chart_rating_summaries
    where chart_entry_id = p_chart_entry_id;
  end if;
end;
$$;

create or replace function private.rating_community_album_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' and
     (tg_op = 'DELETE' or new.album_id is distinct from old.album_id) then
    perform private.refresh_album_rating_community_summary(old.album_id);
  end if;
  if tg_op <> 'DELETE' then
    perform private.refresh_album_rating_community_summary(new.album_id);
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function private.rating_community_song_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_identity text;
  v_new_identity text;
begin
  if tg_op <> 'INSERT' then
    v_old_identity := private.song_rating_identity(
      old.canonical_song_id, old.song_id
    );
  end if;
  if tg_op <> 'DELETE' then
    v_new_identity := private.song_rating_identity(
      new.canonical_song_id, new.song_id
    );
  end if;

  if v_old_identity is not null and
     (v_new_identity is null or v_new_identity is distinct from v_old_identity) then
    perform private.refresh_song_rating_community_summary(v_old_identity);
  end if;
  if v_new_identity is not null then
    perform private.refresh_song_rating_community_summary(v_new_identity);
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function private.rating_community_song_identity_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old_identity text;
  v_new_identity text;
begin
  v_old_identity := case when old.canonical_song_id is not null
    then 'canonical:' || old.canonical_song_id::text
    else 'song:' || old.id::text end;
  if tg_op <> 'DELETE' then
    v_new_identity := case when new.canonical_song_id is not null
      then 'canonical:' || new.canonical_song_id::text
      else 'song:' || new.id::text end;
  end if;

  perform private.refresh_song_rating_community_summary(v_old_identity);
  if v_new_identity is not null and v_new_identity is distinct from v_old_identity then
    perform private.refresh_song_rating_community_summary(v_new_identity);
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

create or replace function private.rating_community_historical_changed()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op <> 'INSERT' and
     (tg_op = 'DELETE' or
       new.chart_entry_id is distinct from old.chart_entry_id) then
    perform private.refresh_historical_chart_rating_community_summary(
      old.chart_entry_id
    );
  end if;
  if tg_op <> 'DELETE' then
    perform private.refresh_historical_chart_rating_community_summary(
      new.chart_entry_id
    );
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function private.song_rating_identity(uuid, bigint)
  from public, anon, authenticated;
revoke all on function private.refresh_album_rating_community_summary(bigint)
  from public, anon, authenticated;
revoke all on function private.refresh_song_rating_community_summary(text)
  from public, anon, authenticated;
revoke all on function private.refresh_historical_chart_rating_community_summary(bigint)
  from public, anon, authenticated;
revoke all on function private.rating_community_album_changed()
  from public, anon, authenticated;
revoke all on function private.rating_community_song_changed()
  from public, anon, authenticated;
revoke all on function private.rating_community_song_identity_changed()
  from public, anon, authenticated;
revoke all on function private.rating_community_historical_changed()
  from public, anon, authenticated;

grant execute on function private.song_rating_identity(uuid, bigint) to service_role;
grant execute on function private.refresh_album_rating_community_summary(bigint) to service_role;
grant execute on function private.refresh_song_rating_community_summary(text) to service_role;
grant execute on function private.refresh_historical_chart_rating_community_summary(bigint) to service_role;

-- Keep the initial snapshot and the trigger hand-off atomic. These locks block
-- source-row and song-identity writes until the migration commits, so a cohort
-- cannot cross the publication threshold between seeding and trigger install.
-- Reads remain available throughout the migration.
lock table public.ratings,
  public.song_ratings,
  public.historical_chart_entry_ratings,
  public.songs
in share row exclusive mode;

-- Seed the persisted summaries from existing rows without rewriting any rating.
insert into public.community_album_rating_summaries (
  album_id, rounded_average, rating_count_band
)
select
  effective.album_id,
  round(avg(effective.rating)::numeric * 2) / 2,
  case
    when count(*) <= 5 then '3–5'
    when count(*) <= 10 then '6–10'
    else '11+'
  end
from (
  select distinct on (rating_row.album_id, rating_row.user_id)
    rating_row.album_id, rating_row.user_id, rating_row.rating
  from public.ratings rating_row
  where rating_row.album_id is not null
  order by rating_row.album_id, rating_row.user_id,
    rating_row.created_at desc, rating_row.id desc
) effective
group by effective.album_id
having count(*) >= 3;

insert into public.community_song_rating_summaries (
  rating_key, canonical_song_id, song_id,
  rounded_average, rating_count_band
)
with candidates as (
  select
    coalesce(rating_row.canonical_song_id, song.canonical_song_id)
      as canonical_song_id,
    case when coalesce(rating_row.canonical_song_id, song.canonical_song_id) is null
      then rating_row.song_id end as song_id,
    rating_row.user_id,
    rating_row.rating,
    row_number() over (
      partition by
        coalesce(
          'canonical:' || coalesce(
            rating_row.canonical_song_id, song.canonical_song_id
          )::text,
          'song:' || rating_row.song_id::text
        ),
        rating_row.user_id
      order by
        (rating_row.canonical_song_id is not null) desc,
        rating_row.created_at desc,
        rating_row.id desc
    ) as preference
  from public.song_ratings rating_row
  left join public.songs song on song.id = rating_row.song_id
), effective as (
  select * from candidates where preference = 1
)
select
  coalesce(
    'canonical:' || effective.canonical_song_id::text,
    'song:' || effective.song_id::text
  ),
  effective.canonical_song_id,
  effective.song_id,
  round(avg(effective.rating)::numeric * 2) / 2,
  case
    when count(*) <= 5 then '3–5'
    when count(*) <= 10 then '6–10'
    else '11+'
  end
from effective
where effective.canonical_song_id is not null or effective.song_id is not null
group by effective.canonical_song_id, effective.song_id
having count(*) >= 3;

insert into public.community_historical_chart_rating_summaries (
  chart_entry_id, rounded_average, rating_count_band
)
select
  rating_row.chart_entry_id,
  round(avg(rating_row.rating)::numeric * 2) / 2,
  case
    when count(distinct rating_row.user_id) <= 5 then '3–5'
    when count(distinct rating_row.user_id) <= 10 then '6–10'
    else '11+'
  end
from public.historical_chart_entry_ratings rating_row
group by rating_row.chart_entry_id
having count(distinct rating_row.user_id) >= 3;

drop trigger if exists rating_community_album_changed on public.ratings;
create trigger rating_community_album_changed
after insert or update or delete on public.ratings
for each row execute function private.rating_community_album_changed();

drop trigger if exists rating_community_song_changed on public.song_ratings;
create trigger rating_community_song_changed
after insert or update or delete on public.song_ratings
for each row execute function private.rating_community_song_changed();

drop trigger if exists rating_community_song_identity_updated on public.songs;
create trigger rating_community_song_identity_updated
after update of canonical_song_id on public.songs
for each row execute function private.rating_community_song_identity_changed();

drop trigger if exists rating_community_song_deleted on public.songs;
create trigger rating_community_song_deleted
after delete on public.songs
for each row execute function private.rating_community_song_identity_changed();

drop trigger if exists rating_community_historical_changed
  on public.historical_chart_entry_ratings;
create trigger rating_community_historical_changed
after insert or update or delete on public.historical_chart_entry_ratings
for each row execute function private.rating_community_historical_changed();

-- These caller-specific views provide personal context without granting access
-- to the raw tables. auth.uid() remains the caller's JWT identity in a view.
create or replace view public.my_song_ratings
with (security_invoker = true, security_barrier = true)
as
select rating_row.song_id, rating_row.canonical_song_id, rating_row.rating
from public.song_ratings rating_row
where rating_row.user_id = (select auth.uid());

create or replace view public.my_historical_chart_entry_ratings
with (security_invoker = true, security_barrier = true)
as
select rating_row.chart_entry_id, rating_row.rating
from public.historical_chart_entry_ratings rating_row
where rating_row.user_id = (select auth.uid());

revoke all on table public.community_album_rating_summaries
  from public, anon, authenticated, service_role;
revoke all on table public.community_song_rating_summaries
  from public, anon, authenticated, service_role;
revoke all on table public.community_historical_chart_rating_summaries
  from public, anon, authenticated, service_role;
revoke all on table public.my_song_ratings
  from public, anon, authenticated, service_role;
revoke all on table public.my_historical_chart_entry_ratings
  from public, anon, authenticated, service_role;
grant select on table public.community_album_rating_summaries
  to anon, authenticated, service_role;
grant select on table public.community_song_rating_summaries
  to anon, authenticated, service_role;
grant select on table public.community_historical_chart_rating_summaries
  to anon, authenticated, service_role;
grant select on table public.my_song_ratings
  to authenticated, service_role;
grant select on table public.my_historical_chart_entry_ratings
  to authenticated, service_role;

drop view if exists public.album_rating_charts;
create view public.album_rating_charts
with (security_invoker = true, security_barrier = true)
as
select
  album.id as item_id,
  'album'::text as item_type,
  album.title,
  album.artist,
  album.cover_art_url,
  community.rounded_average,
  community.rating_count_band
from public.community_album_rating_summaries community
join public.albums album on album.id = community.album_id;

drop view if exists public.song_rating_charts;
create view public.song_rating_charts
with (security_invoker = true, security_barrier = true)
as
select
  song.id as item_id,
  'song'::text as item_type,
  song.title,
  song.artist,
  song.album_id,
  community.rounded_average,
  community.rating_count_band
from public.community_song_rating_summaries community
join public.songs song on
  (community.canonical_song_id is not null and
    song.canonical_song_id = community.canonical_song_id)
  or
  (community.canonical_song_id is null and song.id = community.song_id);

drop view if exists public.discover_album_catalogue;
create view public.discover_album_catalogue
with (security_invoker = true)
as
select
  album.id,
  album.title,
  album.artist,
  album.external_id,
  album.original_release_date,
  album.release_date,
  album.custom_cover,
  album.cover_art_url,
  album.is_deleted,
  coalesce(track_counts.track_count, 0)::integer as discover_track_count,
  community.rounded_average as discover_rounded_average,
  community.rating_count_band as discover_rating_count_band
from public.albums album
left join (
  select song.album_id, count(*)::integer as track_count
  from public.songs song
  group by song.album_id
) track_counts on track_counts.album_id = album.id
left join public.community_album_rating_summaries community
  on community.album_id = album.id;

revoke all on table public.album_rating_charts
  from public, anon, authenticated, service_role;
revoke all on table public.song_rating_charts
  from public, anon, authenticated, service_role;
revoke all on table public.discover_album_catalogue
  from public, anon, authenticated, service_role;
grant select on table public.album_rating_charts
  to anon, authenticated, service_role;
grant select on table public.song_rating_charts
  to anon, authenticated, service_role;
grant select on table public.discover_album_catalogue
  to anon, authenticated, service_role;

alter table public.profiles
  add column if not exists public_top_albums_enabled boolean
  not null default false;

comment on column public.profiles.public_top_albums_enabled is
  'Owner-controlled opt-in for publishing up to ten top-rated albums.';

create or replace function public.set_public_top_albums_sharing(
  p_enabled boolean
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := (select auth.uid());
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;
  if p_enabled is null then
    raise exception 'Sharing preference is required' using errcode = '22004';
  end if;

  update public.profiles profile
  set public_top_albums_enabled = p_enabled
  where profile.id = v_user_id;

  if not found then
    raise exception 'Member profile not found' using errcode = 'P0002';
  end if;
  return p_enabled;
end;
$$;

revoke all on function public.set_public_top_albums_sharing(boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.set_public_top_albums_sharing(boolean)
  to authenticated;

-- The owner-only RPC is the sole application path for changing this flag.
-- Keep the guard at the table boundary because service_role bypasses RLS and
-- administrators retain narrowly scoped access to other profile settings.
create or replace function private.guard_public_top_albums_sharing()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_preference_function_owner name;
begin
  if (
    tg_op = 'INSERT' and new.public_top_albums_enabled is true
  ) or (
    tg_op = 'UPDATE' and
    new.public_top_albums_enabled is distinct from
      old.public_top_albums_enabled
  ) then
    select role.rolname
    into v_preference_function_owner
    from pg_catalog.pg_proc procedure
    join pg_catalog.pg_roles role on role.oid = procedure.proowner
    where procedure.oid =
      'public.set_public_top_albums_sharing(boolean)'::regprocedure;

    if current_user is distinct from v_preference_function_owner then
      raise exception 'Sharing preference can only be changed by its owner'
        using errcode = '42501';
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.guard_public_top_albums_sharing()
  from public, anon, authenticated, service_role;

drop trigger if exists guard_public_top_albums_sharing on public.profiles;
create trigger guard_public_top_albums_sharing
before insert or update on public.profiles
for each row execute function private.guard_public_top_albums_sharing();

create table public.public_member_profiles (
  id uuid primary key references public.profiles(id) on delete cascade,
  handle text unique,
  member_number integer unique,
  is_founding_member boolean not null default false
);

alter table public.public_member_profiles enable row level security;
create policy "Public member profile fields are readable"
  on public.public_member_profiles
  for select to anon, authenticated using (true);

-- Normalize legacy automatically generated handles at the database boundary,
-- including writes from cached clients.
create or replace function private.sanitize_profile_handle()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  legacy_fallback_20 text;
  legacy_fallback_24 text;
  legacy_backup_20 text;
  legacy_backup_24 text;
  replacement_handle text;
begin
  select
    nullif(
      left(
        regexp_replace(lower(auth_user.email), '[^a-z0-9_]', '', 'g'),
        20
      ),
      ''
    ),
    nullif(
      left(
        regexp_replace(lower(auth_user.email), '[^a-z0-9_.]', '', 'g'),
        24
      ),
      ''
    )
  into legacy_fallback_20, legacy_fallback_24
  from auth.users auth_user
  where auth_user.id = new.id
    and auth_user.email is not null;

  if legacy_fallback_20 is null and legacy_fallback_24 is null then
    return new;
  end if;

  legacy_backup_20 := left(
    legacy_fallback_20 || '_' || left(replace(new.id::text, '-', ''), 5),
    20
  );
  legacy_backup_24 := left(
    legacy_fallback_24 || '_' || left(replace(new.id::text, '-', ''), 5),
    24
  );

  if new.handle is distinct from legacy_fallback_20
    and new.handle is distinct from legacy_fallback_24
    and new.handle is distinct from legacy_backup_20
    and new.handle is distinct from legacy_backup_24 then
    return new;
  end if;

  select candidate.handle
  into replacement_handle
  from (
    values
      (1, 'bom_' || left(replace(new.id::text, '-', ''), 16)),
      (2, 'bom_' || right(replace(new.id::text, '-', ''), 16)),
      (3, 'bom_' || left(md5(new.id::text || ':bom-profile'), 16))
  ) as candidate(priority, handle)
  where candidate.handle is distinct from new.handle
    and not exists (
      select 1
      from public.profiles other_profile
      where other_profile.id <> new.id
        and other_profile.handle = candidate.handle
    )
  order by candidate.priority
  limit 1;

  if replacement_handle is null then
    raise exception 'Unable to allocate privacy-safe member handle'
      using errcode = '23505';
  end if;

  new.handle := replacement_handle;
  return new;
end;
$$;

revoke all on function private.sanitize_profile_handle()
  from public, anon, authenticated;

drop trigger if exists sanitize_profile_handle on public.profiles;
create trigger sanitize_profile_handle
before insert or update on public.profiles
for each row execute function private.sanitize_profile_handle();

create or replace function private.sync_public_member_profile()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    delete from public.public_member_profiles where id = old.id;
    return old;
  end if;

  insert into public.public_member_profiles (
    id, handle, member_number, is_founding_member
  ) values (
    new.id, new.handle, new.member_number, coalesce(new.is_founding_member, false)
  )
  on conflict (id) do update set
    handle = excluded.handle,
    member_number = excluded.member_number,
    is_founding_member = excluded.is_founding_member;
  return new;
end;
$$;

revoke all on function private.sync_public_member_profile()
  from public, anon, authenticated;

drop trigger if exists sync_public_member_profile on public.profiles;
create trigger sync_public_member_profile
after insert or update or delete on public.profiles
for each row execute function private.sync_public_member_profile();

-- Run existing profiles through the same ongoing guard before publishing the
-- initial projection. Recognise both historical client transforms; only an
-- exact fallback derived from the profile owner's current email is changed.
update public.profiles profile
set handle = profile.handle
from auth.users auth_user
where auth_user.id = profile.id
  and auth_user.email is not null
  and (
    profile.handle = left(
      regexp_replace(lower(auth_user.email), '[^a-z0-9_]', '', 'g'),
      20
    )
    or profile.handle = left(
      regexp_replace(lower(auth_user.email), '[^a-z0-9_.]', '', 'g'),
      24
    )
    or profile.handle = left(
      left(
        regexp_replace(lower(auth_user.email), '[^a-z0-9_]', '', 'g'),
        20
      ) || '_' || left(replace(profile.id::text, '-', ''), 5),
      20
    )
    or profile.handle = left(
      left(
        regexp_replace(lower(auth_user.email), '[^a-z0-9_.]', '', 'g'),
        24
      ) || '_' || left(replace(profile.id::text, '-', ''), 5),
      24
    )
  );

insert into public.public_member_profiles (
  id, handle, member_number, is_founding_member
)
select
  profile.id,
  profile.handle,
  profile.member_number,
  coalesce(profile.is_founding_member, false)
from public.profiles profile
on conflict (id) do update set
  handle = excluded.handle,
  member_number = excluded.member_number,
  is_founding_member = excluded.is_founding_member;

revoke all on table public.public_member_profiles
  from public, anon, authenticated, service_role;
grant select on table public.public_member_profiles
  to anon, authenticated, service_role;

create or replace function private.get_public_profile_top_albums(
  p_profile_id uuid
)
returns table (
  album_id bigint,
  rating numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  select rating_row.album_id, rating_row.rating
  from public.ratings rating_row
  where p_profile_id is not null
    and rating_row.user_id = p_profile_id
    and rating_row.album_id is not null
    and exists (
      select 1
      from public.profiles profile
      where profile.id = p_profile_id
        and profile.public_top_albums_enabled is true
    )
  order by rating_row.rating desc, rating_row.album_id
  limit 10;
$$;

create or replace function public.get_public_profile_top_albums(
  p_profile_id uuid
)
returns table (
  album_id bigint,
  rating numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  select * from private.get_public_profile_top_albums(p_profile_id);
$$;

revoke all on function private.get_public_profile_top_albums(uuid)
  from public, anon, authenticated, service_role;
revoke all on function public.get_public_profile_top_albums(uuid)
  from public, anon, authenticated, service_role;
grant usage on schema private to anon, authenticated, service_role;
grant execute on function private.set_historical_chart_entry_rating(bigint, smallint)
  to authenticated;
grant execute on function private.get_public_profile_top_albums(uuid)
  to anon, authenticated, service_role;
grant execute on function public.get_public_profile_top_albums(uuid)
  to anon, authenticated, service_role;

drop function if exists public.get_global_top_tracks(integer);
create function public.get_global_top_tracks(
  p_limit integer default 100
)
returns table (
  song_id bigint,
  canonical_song_id uuid,
  title text,
  artist text,
  album_id bigint,
  album_title text,
  spotify_track_id text,
  rounded_average numeric,
  rating_count_band text
)
language sql
stable
security invoker
set search_path = ''
as $$
  with bounds as (
    select greatest(1, least(coalesce(p_limit, 100), 100)) as result_limit
  ), selected as (
    select
      occurrence.id as song_id,
      community.canonical_song_id,
      occurrence.title,
      occurrence.artist,
      occurrence.album_id,
      album.title as album_title,
      coalesce(
        nullif(trim(occurrence.spotify_track_id), ''),
        nullif(trim(recording.preferred_spotify_track_id), '')
      ) as spotify_track_id,
      community.rounded_average,
      community.rating_count_band,
      community.rating_key
    from public.community_song_rating_summaries community
    join lateral (
      select candidate.*
      from public.songs candidate
      left join public.albums candidate_album
        on candidate_album.id = candidate.album_id
      where candidate.is_deleted is not true
        and (
          (community.canonical_song_id is not null and
            candidate.canonical_song_id = community.canonical_song_id)
          or
          (community.canonical_song_id is null and
            candidate.id = community.song_id)
        )
      order by
        (nullif(trim(candidate.spotify_track_id), '') is not null) desc,
        (candidate_album.id is not null and
          candidate_album.is_deleted is not true) desc,
        coalesce(
          candidate_album.original_release_date,
          candidate_album.release_date,
          '9999-12-31'::date
        ),
        candidate.id
      limit 1
    ) occurrence on true
    left join public.albums album
      on album.id = occurrence.album_id and album.is_deleted is not true
    left join public.canonical_recordings recording
      on recording.id = community.canonical_song_id
  )
  select
    selected.song_id,
    selected.canonical_song_id,
    selected.title,
    selected.artist,
    selected.album_id,
    selected.album_title,
    selected.spotify_track_id,
    selected.rounded_average,
    selected.rating_count_band
  from selected
  order by
    selected.rounded_average desc,
    case selected.rating_count_band
      when '11+' then 3 when '6–10' then 2 else 1 end desc,
    selected.artist,
    selected.title,
    selected.song_id
  limit (select result_limit from bounds);
$$;

revoke all on function public.get_global_top_tracks(integer)
  from public, anon, authenticated, service_role;
grant execute on function public.get_global_top_tracks(integer)
  to anon, authenticated, service_role;

drop function if exists public.get_bom_higher_lower_pool(
  text, integer, integer, text
);
create function public.get_bom_higher_lower_pool(
  p_mode text,
  p_min_raters integer default 3,
  p_limit integer default 60,
  p_seed text default ''
)
returns table (
  item_id bigint,
  title text,
  artist text,
  artwork_url text,
  rounded_average numeric,
  rating_count_band text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if p_mode not in ('songs', 'albums') then
    raise exception 'Unsupported Higher or Lower mode' using errcode = '22023';
  end if;
  if p_min_raters < 3 or p_min_raters > 1000
     or p_limit < 2 or p_limit > 100 then
    raise exception 'Invalid Higher or Lower pool bounds' using errcode = '22023';
  end if;

  if p_mode = 'albums' then
    return query
      select
        chart.item_id,
        chart.title,
        chart.artist,
        chart.cover_art_url,
        chart.rounded_average,
        chart.rating_count_band
      from public.album_rating_charts chart
      join public.albums album on album.id = chart.item_id
      where case chart.rating_count_band
          when '3–5' then 3 when '6–10' then 6 else 11 end
        >= p_min_raters
        and coalesce(album.is_deleted, false) = false
        and nullif(trim(chart.cover_art_url), '') is not null
      order by md5(chart.item_id::text || ':' || p_seed)
      limit p_limit;
  else
    return query
      select
        occurrence.id,
        occurrence.title,
        occurrence.artist,
        album.cover_art_url,
        community.rounded_average,
        community.rating_count_band
      from public.community_song_rating_summaries community
      join lateral (
        select candidate.*
        from public.songs candidate
        left join public.albums candidate_album
          on candidate_album.id = candidate.album_id
        where candidate.is_deleted is not true
          and (
            (community.canonical_song_id is not null and
              candidate.canonical_song_id = community.canonical_song_id)
            or
            (community.canonical_song_id is null and
              candidate.id = community.song_id)
          )
        order by
          (candidate_album.id is not null and
            candidate_album.is_deleted is not true) desc,
          coalesce(
            candidate_album.original_release_date,
            candidate_album.release_date,
            '9999-12-31'::date
          ),
          candidate.id
        limit 1
      ) occurrence on true
      left join public.albums album
        on album.id = occurrence.album_id and album.is_deleted is not true
      where case community.rating_count_band
          when '3–5' then 3 when '6–10' then 6 else 11 end
        >= p_min_raters
        and nullif(trim(album.cover_art_url), '') is not null
      order by md5(community.rating_key || ':' || p_seed)
      limit p_limit;
  end if;
end;
$$;

-- Preserve the preview-only rollout: callers reach this through the existing
-- admin preview function, not directly.
revoke all on function public.get_bom_higher_lower_pool(
  text, integer, integer, text
) from public, anon, authenticated;
grant execute on function public.get_bom_higher_lower_pool(
  text, integer, integer, text
) to service_role;

-- Keep the preview and future game contracts privacy-safe. Existing question
-- rows remain intact, while every value returned to a caller is rounded or
-- banded at the same boundary as the community projections.
drop function if exists public.get_bom_daily_challenge(text);
create function public.get_bom_daily_challenge(p_mode text)
returns table (
  challenge_date date, "position" smallint,
  left_item_id bigint, left_title text, left_artist text,
  left_artwork_url text, left_rounded_average numeric,
  left_rating_count_band text,
  right_item_id bigint, right_title text, right_artist text,
  right_artwork_url text, right_rounded_average numeric,
  right_rating_count_band text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  london_date date := (now() at time zone 'Europe/London')::date;
begin
  if p_mode not in ('songs', 'albums') then
    raise exception 'Unsupported Daily BOM mode' using errcode = '22023';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtext('bom-daily:' || london_date::text || ':' || p_mode)
  );

  if not exists (
    select 1 from public.bom_daily_challenge_questions question
    where question.challenge_date = london_date and question.mode = p_mode
  ) then
    with pool as materialized (
      select *
      from public.get_bom_higher_lower_pool(
        p_mode, 3, 100, london_date::text || ':' || p_mode
      )
    ), candidates as (
      select
        row_number() over (
          order by md5(
            london_date::text || ':' || p_mode || ':' ||
            left_item.item_id || ':' || right_item.item_id
          )
        ) as position,
        left_item.item_id as left_item_id,
        left_item.title as left_title,
        left_item.artist as left_artist,
        left_item.artwork_url as left_artwork_url,
        left_item.rounded_average as left_average_rating,
        case left_item.rating_count_band
          when '3–5' then 3 when '6–10' then 6 else 11
        end::bigint as left_rating_count,
        right_item.item_id as right_item_id,
        right_item.title as right_title,
        right_item.artist as right_artist,
        right_item.artwork_url as right_artwork_url,
        right_item.rounded_average as right_average_rating,
        case right_item.rating_count_band
          when '3–5' then 3 when '6–10' then 6 else 11
        end::bigint as right_rating_count
      from pool left_item
      join pool right_item on left_item.item_id < right_item.item_id
      where abs(
        left_item.rounded_average - right_item.rounded_average
      ) >= 0.5
    ), selected as (
      select * from candidates order by position limit 10
    )
    insert into public.bom_daily_challenge_questions (
      challenge_date, mode, position,
      left_item_id, left_title, left_artist, left_artwork_url,
      left_average_rating, left_rating_count,
      right_item_id, right_title, right_artist, right_artwork_url,
      right_average_rating, right_rating_count
    )
    select
      london_date, p_mode, selected.position::smallint,
      selected.left_item_id, selected.left_title, selected.left_artist,
      selected.left_artwork_url, selected.left_average_rating,
      selected.left_rating_count,
      selected.right_item_id, selected.right_title, selected.right_artist,
      selected.right_artwork_url, selected.right_average_rating,
      selected.right_rating_count
    from selected
    where (select count(*) from selected) = 10;
  end if;

  return query
  select
    question.challenge_date,
    question.position,
    question.left_item_id,
    question.left_title,
    question.left_artist,
    question.left_artwork_url,
    round(question.left_average_rating * 2) / 2,
    case
      when question.left_rating_count <= 5 then '3–5'
      when question.left_rating_count <= 10 then '6–10'
      else '11+'
    end,
    question.right_item_id,
    question.right_title,
    question.right_artist,
    question.right_artwork_url,
    round(question.right_average_rating * 2) / 2,
    case
      when question.right_rating_count <= 5 then '3–5'
      when question.right_rating_count <= 10 then '6–10'
      else '11+'
    end
  from public.bom_daily_challenge_questions question
  where question.challenge_date = london_date and question.mode = p_mode
  order by question.position;
end;
$$;

revoke all on function public.get_bom_daily_challenge(text)
  from public, anon, authenticated, service_role;
grant execute on function public.get_bom_daily_challenge(text) to service_role;

create or replace function public.get_bom_game_readiness()
returns table (
  mode text, eligible_items bigint, eligible_pairs bigint,
  classic_ready boolean, quickfire_ready boolean, daily_ready boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with modes(mode) as (
    values ('songs'::text), ('albums'::text)
  ), pools as (
    select modes.mode, pool.item_id, pool.rounded_average
    from modes
    cross join lateral public.get_bom_higher_lower_pool(
      modes.mode, 3, 100, 'readiness'
    ) pool
  ), counts as (
    select
      first_item.mode,
      count(distinct first_item.item_id) as items,
      count(*) filter (
        where first_item.item_id < second_item.item_id
          and abs(
            first_item.rounded_average - second_item.rounded_average
          ) >= 0.5
      ) as pairs
    from pools first_item
    left join pools second_item on second_item.mode = first_item.mode
    group by first_item.mode
  )
  select
    modes.mode,
    coalesce(counts.items, 0),
    coalesce(counts.pairs, 0),
    coalesce(counts.pairs, 0) >= 1,
    coalesce(counts.pairs, 0) >= 10,
    coalesce(counts.pairs, 0) >= 10
  from modes
  left join counts using (mode);
$$;

revoke all on function public.get_bom_game_readiness()
  from public, anon, authenticated, service_role;
grant execute on function public.get_bom_game_readiness() to service_role;

drop function if exists public.get_bom_admin_game_preview_pool(text, text);
create function public.get_bom_admin_game_preview_pool(
  p_mode text,
  p_seed text default 'preview'
)
returns table (
  item_id bigint, title text, artist text, artwork_url text,
  rounded_average numeric, rating_count_band text, simulated boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_real_count integer;
begin
  if (select auth.uid()) is null or not exists (
    select 1
    from public.profiles profile
    where profile.id = (select auth.uid()) and profile.is_admin is true
  ) then
    raise exception 'Game preview requires administrator access'
      using errcode = '42501';
  end if;
  if p_mode not in ('songs', 'albums') then
    raise exception 'Unsupported game preview mode' using errcode = '22023';
  end if;

  select count(*) into v_real_count
  from public.get_bom_higher_lower_pool(p_mode, 3, 60, p_seed);

  if v_real_count >= 12 then
    return query
    select
      pool.item_id, pool.title, pool.artist, pool.artwork_url,
      pool.rounded_average, pool.rating_count_band, false
    from public.get_bom_higher_lower_pool(p_mode, 3, 60, p_seed) pool;
  elsif p_mode = 'albums' then
    return query
    with simulated as (
      select
        album.id,
        album.title,
        album.artist,
        coalesce(album.custom_cover, album.cover_art_url) as artwork_url,
        (6 + (
          abs(pg_catalog.hashtext(p_seed || ':album:' || album.id::text)::bigint)
          % 40
        ) / 10.0)::numeric as raw_average,
        (3 + abs(
          pg_catalog.hashtext('raters:' || album.id::text)::bigint
        ) % 28)::bigint as raw_count
      from public.albums album
      where coalesce(album.is_deleted, false) = false
        and nullif(
          trim(coalesce(album.custom_cover, album.cover_art_url)), ''
        ) is not null
      order by md5(p_seed || ':album:' || album.id::text)
      limit 40
    )
    select
      simulated.id,
      simulated.title,
      simulated.artist,
      simulated.artwork_url,
      round(simulated.raw_average * 2) / 2,
      case
        when simulated.raw_count <= 5 then '3–5'
        when simulated.raw_count <= 10 then '6–10'
        else '11+'
      end,
      true
    from simulated;
  else
    return query
    with identities as (
      select
        coalesce(
          song.canonical_song_id::text, 'song:' || song.id::text
        ) as identity_key,
        min(song.id) as item_id,
        min(song.title) as title,
        min(song.artist) as artist,
        min(song.album_id) as album_id
      from public.songs song
      where coalesce(song.is_deleted, false) = false
      group by coalesce(
        song.canonical_song_id::text, 'song:' || song.id::text
      )
    ), simulated as (
      select
        identity.item_id,
        identity.title,
        identity.artist,
        coalesce(album.custom_cover, album.cover_art_url) as artwork_url,
        (6 + (
          abs(pg_catalog.hashtext(
            p_seed || ':song:' || identity.identity_key
          )::bigint) % 40
        ) / 10.0)::numeric as raw_average,
        (3 + abs(pg_catalog.hashtext(
          'raters:' || identity.identity_key
        )::bigint) % 28)::bigint as raw_count,
        identity.identity_key
      from identities identity
      join public.albums album on album.id = identity.album_id
      where nullif(
        trim(coalesce(album.custom_cover, album.cover_art_url)), ''
      ) is not null
      order by md5(p_seed || ':song:' || identity.identity_key)
      limit 40
    )
    select
      simulated.item_id,
      simulated.title,
      simulated.artist,
      simulated.artwork_url,
      round(simulated.raw_average * 2) / 2,
      case
        when simulated.raw_count <= 5 then '3–5'
        when simulated.raw_count <= 10 then '6–10'
        else '11+'
      end,
      true
    from simulated;
  end if;
end;
$$;

revoke all on function public.get_bom_admin_game_preview_pool(text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.get_bom_admin_game_preview_pool(text, text)
  to authenticated;

drop function if exists public.get_historical_chart_entry_rating_summaries(bigint[]);
create function public.get_historical_chart_entry_rating_summaries(
  p_chart_entry_ids bigint[]
)
returns table (
  chart_entry_id bigint,
  community_rounded_average numeric,
  community_rating_count_band text,
  personal_rating smallint
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if coalesce(array_length(p_chart_entry_ids, 1), 0) > 250 then
    raise exception 'At most 250 chart entries may be requested'
      using errcode = '54000';
  end if;

  if (select auth.uid()) is null then
    return query
    select
      entry.id,
      community.rounded_average,
      community.rating_count_band,
      null::smallint
    from public.quick_rate_collection_tracks entry
    left join public.community_historical_chart_rating_summaries community
      on community.chart_entry_id = entry.id
    where entry.id = any(coalesce(p_chart_entry_ids, array[]::bigint[]))
      and entry.collection_key = 'uk-number-ones'
      and entry.match_status = 'unresolved'
      and entry.song_id is null;
  else
    return query
    select
      entry.id,
      community.rounded_average,
      community.rating_count_band,
      mine.rating::smallint
    from public.quick_rate_collection_tracks entry
    left join public.community_historical_chart_rating_summaries community
      on community.chart_entry_id = entry.id
    left join public.my_historical_chart_entry_ratings mine
      on mine.chart_entry_id = entry.id
    where entry.id = any(coalesce(p_chart_entry_ids, array[]::bigint[]))
      and entry.collection_key = 'uk-number-ones'
      and entry.match_status = 'unresolved'
      and entry.song_id is null;
  end if;
end;
$$;

revoke all on function private.get_historical_chart_entry_rating_summaries(bigint[])
  from public, anon, authenticated;
revoke all on function public.get_historical_chart_entry_rating_summaries(bigint[])
  from public, anon, authenticated, service_role;
grant execute on function public.get_historical_chart_entry_rating_summaries(bigint[])
  to anon, authenticated, service_role;

drop function if exists public.search_catalogue(text, integer);
create function public.search_catalogue(
  p_query text,
  p_per_type_limit integer default 20
)
returns table (
  result_type text,
  local_id bigint,
  title text,
  artist text,
  album_id bigint,
  album_title text,
  external_source text,
  external_id text,
  canonical_song_id uuid,
  release_date date,
  cover_art_url text,
  custom_cover text,
  community_rounded_average numeric,
  community_rating_count_band text,
  match_score integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  with
  input as (
    select
      trim(regexp_replace(
        translate(
          lower(coalesce(p_query, '')),
          'áàâäãåāéèêëēíìîïīóòôöõōúùûüūçñýÿžš',
          'aaaaaaaeeeeeiiiiioooooouuuuucnyyzs'
        ),
        '[^[:alnum:]]+',
        ' ',
        'g'
      )) as query_text,
      greatest(1, least(coalesce(p_per_type_limit, 20), 50)) as result_limit
  ),
  strong_scored as materialized (
    select projection.*,
      case
        when projection.result_type = 'artist'
          and projection.normalised_title = input.query_text then 500
        when projection.normalised_title = input.query_text then 400
        when projection.result_type = 'artist'
          and projection.normalised_title like input.query_text || '%' then 350
        when projection.normalised_title like input.query_text || '%' then 300
        when strpos(projection.normalised_title, input.query_text) > 0 then 200
        when strpos(projection.normalised_artist_title, input.query_text) > 0
          or strpos(projection.normalised_title_artist, input.query_text) > 0
          then 180
        else 0
      end as match_score
    from public.search_catalogue_projection projection
    cross join input
    where input.query_text <> ''
      and (
        projection.normalised_title = input.query_text
        or projection.normalised_title like input.query_text || '%'
        or strpos(projection.normalised_title, input.query_text) > 0
        or strpos(projection.normalised_artist_title, input.query_text) > 0
        or strpos(projection.normalised_title_artist, input.query_text) > 0
      )
  ),
  useful_strong as (
    select coalesce(bool_or(strong_scored.match_score >= 300), false) as found
    from strong_scored
  ),
  fuzzy_scored as materialized (
    select projection.*, 100 as match_score
    from public.search_catalogue_projection projection
    cross join input
    cross join useful_strong
    where useful_strong.found = false
      and length(input.query_text) >= 4
      and public.search_catalogue_is_near(
        input.query_text,
        projection.normalised_title
      )
  ),
  candidate_scores as (
    select * from strong_scored
    union all
    select fuzzy_scored.*
    from fuzzy_scored
    where not exists (
      select 1 from strong_scored
      where strong_scored.search_key = fuzzy_scored.search_key
    )
  ),
  selected as materialized (
    select ranked.*
    from (
      select candidate_scores.*,
        row_number() over (
          partition by candidate_scores.result_type
          order by candidate_scores.match_score desc,
            length(candidate_scores.normalised_title),
            candidate_scores.normalised_title,
            candidate_scores.local_id nulls last
        ) as type_rank
      from candidate_scores
    ) ranked
    cross join input
    where ranked.type_rank <= input.result_limit
  ),
  matched_album_ratings as (
    select
      selected.local_id,
      community.rounded_average,
      community.rating_count_band
    from selected
    join public.community_album_rating_summaries community
      on community.album_id = selected.local_id
    where selected.result_type = 'album'
  ),
  matched_song_ratings as (
    select
      selected.local_id,
      community.rounded_average,
      community.rating_count_band
    from selected
    join public.community_song_rating_summaries community on
      (selected.canonical_song_id is not null and
        community.canonical_song_id = selected.canonical_song_id)
      or
      (selected.canonical_song_id is null and
        community.song_id = selected.local_id)
    where selected.result_type = 'song'
  )
  select
    selected.result_type,
    selected.local_id,
    selected.title,
    selected.artist,
    selected.album_id,
    selected.album_title,
    selected.external_source,
    selected.external_id,
    selected.canonical_song_id,
    selected.release_date,
    selected.cover_art_url,
    selected.custom_cover,
    case selected.result_type
      when 'album' then matched_album_ratings.rounded_average
      when 'song' then matched_song_ratings.rounded_average
      else null::numeric
    end,
    case selected.result_type
      when 'album' then matched_album_ratings.rating_count_band
      when 'song' then matched_song_ratings.rating_count_band
      else null::text
    end,
    selected.match_score
  from selected
  left join matched_album_ratings
    on matched_album_ratings.local_id = selected.local_id
    and selected.result_type = 'album'
  left join matched_song_ratings
    on matched_song_ratings.local_id = selected.local_id
    and selected.result_type = 'song'
  order by selected.match_score desc,
    case selected.result_type when 'artist' then 0 when 'album' then 1 else 2 end,
    length(selected.normalised_title),
    selected.normalised_title,
    selected.local_id nulls last;
$$;

revoke all on function public.search_catalogue(text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.search_catalogue(text, integer)
  to anon, authenticated, service_role;

create or replace function public.get_quick_rate_year(
  p_collection_key text,
  p_chart_year integer default null
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with canonical_track_dates as (
    select track.canonical_song_id,
      min(track.first_number_one_date) as reliable_track_date
    from public.quick_rate_collection_tracks track
    where track.canonical_song_id is not null
      and track.first_number_one_date is not null
    group by track.canonical_song_id
  ),
  song_track_dates as (
    select track.song_id,
      min(track.first_number_one_date) as reliable_track_date
    from public.quick_rate_collection_tracks track
    where track.canonical_song_id is null
      and track.song_id is not null
      and track.first_number_one_date is not null
    group by track.song_id
  ),
  catalogue_occurrences as (
    select
      song.*,
      album.title as album_title,
      album.artist as album_artist,
      album.custom_cover,
      album.cover_art_url,
      least(
        coalesce(album.original_release_date, album.release_date),
        coalesce(
          canonical_date.reliable_track_date,
          song_date.reliable_track_date
        )
      ) as effective_release_date
    from public.songs song
    join public.albums album
      on album.id = song.album_id and album.is_deleted is not true
    left join canonical_track_dates canonical_date
      on canonical_date.canonical_song_id = song.canonical_song_id
    left join song_track_dates song_date
      on song_date.song_id = song.id and song.canonical_song_id is null
    where song.is_deleted is not true
      and coalesce(
        album.original_release_date,
        album.release_date,
        canonical_date.reliable_track_date,
        song_date.reliable_track_date
      ) is not null
  ),
  catalogue_tracks as (
    select distinct on (
      coalesce(
        'canonical:' || occurrence.canonical_song_id::text,
        'song:' || occurrence.id::text
      )
    )
      occurrence.id,
      occurrence.canonical_song_id,
      occurrence.title,
      occurrence.artist,
      occurrence.album_id,
      occurrence.external_source,
      occurrence.external_id,
      occurrence.spotify_track_id,
      extract(year from occurrence.effective_release_date)::integer
        as release_year,
      occurrence.album_title,
      occurrence.album_artist,
      occurrence.custom_cover,
      occurrence.cover_art_url
    from catalogue_occurrences occurrence
    order by
      coalesce(
        'canonical:' || occurrence.canonical_song_id::text,
        'song:' || occurrence.id::text
      ),
      occurrence.effective_release_date,
      occurrence.id
  ),
  catalogue_bounds as (
    select min(release_year) as first_year,
      max(release_year) as last_year
    from catalogue_tracks
  ),
  catalogue_years as (
    select generate_series(first_year, last_year)::integer as chart_year
    from catalogue_bounds
    where first_year is not null and last_year is not null
  ),
  collection_years as (
    select distinct track.chart_year
    from public.quick_rate_collection_tracks track
    where p_collection_key = 'uk-number-ones'
      and track.collection_key = p_collection_key
    union all
    select chart_year
    from catalogue_years
    where p_collection_key = 'bom-tracks'
  ),
  selected_year as (
    select coalesce(p_chart_year, max(chart_year)) as chart_year
    from collection_years
  ),
  selected_catalogue_tracks as (
    select track.*
    from catalogue_tracks track
    join selected_year year on year.chart_year = track.release_year
    where p_collection_key = 'bom-tracks'
  ),
  community as (
    select
      track.id as song_id,
      summary.rounded_average,
      summary.rating_count_band,
      case summary.rating_count_band
        when '3–5' then 3 when '6–10' then 6 else 11
      end::numeric as conservative_count
    from selected_catalogue_tracks track
    join public.community_song_rating_summaries summary on
      (track.canonical_song_id is not null and
        summary.canonical_song_id = track.canonical_song_id)
      or
      (track.canonical_song_id is null and summary.song_id = track.id)
  ),
  community_prior as (
    select coalesce(
      sum(community.rounded_average * community.conservative_count)::numeric /
        nullif(sum(community.conservative_count), 0),
      5::numeric
    ) as mean_rating
    from community
  ),
  bom_rows as (
    select
      track.id,
      'bom-tracks'::text as collection_key,
      track.release_year as chart_year,
      track.title,
      track.artist,
      null::date as first_number_one_date,
      null::integer as weeks_at_number_one,
      null::integer as number_one_runs,
      null::text as musicbrainz_recording_id,
      track.id as song_id,
      track.canonical_song_id,
      'matched'::text as match_status,
      'catalogue'::text as match_method,
      recording.title as canonical_title,
      recording.artist as canonical_artist,
      recording.preferred_spotify_track_id,
      track.id as resolved_song_id,
      track.title as song_title,
      track.artist as song_artist,
      track.album_id,
      track.external_source as song_external_source,
      track.external_id as song_external_id,
      coalesce(
        track.spotify_track_id,
        recording.preferred_spotify_track_id
      ) as spotify_track_id,
      track.album_title,
      track.album_artist,
      track.custom_cover,
      track.cover_art_url,
      mine.rating as personal_rating,
      community.rounded_average as community_rounded_average,
      community.rating_count_band as community_rating_count_band,
      case when community.rating_count_band is not null then
        ((community.conservative_count * community.rounded_average) +
          (5 * prior.mean_rating)) /
        (community.conservative_count + 5)
      end as weighted_score
    from selected_catalogue_tracks track
    left join public.canonical_recordings recording
      on recording.id = track.canonical_song_id
    left join lateral (
      select candidate_rating.rating
      from public.my_song_ratings candidate_rating
      where
        (track.canonical_song_id is not null and
          candidate_rating.canonical_song_id = track.canonical_song_id)
        or
        (track.canonical_song_id is null and
          candidate_rating.song_id = track.id)
      order by
        (candidate_rating.canonical_song_id is not null) desc
      limit 1
    ) mine on true
    left join community on community.song_id = track.id
    cross join community_prior prior
    where p_collection_key = 'bom-tracks'
  ),
  number_one_rows as (
    select
      entry.id,
      entry.collection_key,
      entry.chart_year,
      entry.title,
      entry.artist,
      entry.first_number_one_date,
      entry.weeks_at_number_one,
      entry.number_one_runs,
      entry.musicbrainz_recording_id,
      entry.song_id,
      entry.canonical_song_id,
      entry.match_status,
      entry.match_method,
      recording.title as canonical_title,
      recording.artist as canonical_artist,
      recording.preferred_spotify_track_id,
      song.id as resolved_song_id,
      song.title as song_title,
      song.artist as song_artist,
      song.album_id,
      song.external_source as song_external_source,
      song.external_id as song_external_id,
      coalesce(song.spotify_track_id, entry.spotify_track_id)
        as spotify_track_id,
      album.title as album_title,
      album.artist as album_artist,
      album.custom_cover,
      album.cover_art_url,
      mine.rating as personal_rating,
      null::numeric as community_rounded_average,
      null::text as community_rating_count_band,
      null::numeric as weighted_score
    from public.quick_rate_collection_tracks entry
    join selected_year year on year.chart_year = entry.chart_year
    left join public.canonical_recordings recording
      on recording.id = entry.canonical_song_id
    left join lateral (
      select candidate.*
      from public.songs candidate
      left join public.albums candidate_album
        on candidate_album.id = candidate.album_id
      where candidate.is_deleted is not true
        and (
          candidate.id = entry.song_id
          or
          (entry.song_id is null and
            candidate.canonical_song_id = entry.canonical_song_id)
        )
      order by
        (candidate.id = entry.song_id) desc,
        (candidate_album.id is not null and
          candidate_album.is_deleted is not true) desc,
        coalesce(
          candidate_album.original_release_date,
          candidate_album.release_date,
          '9999-12-31'::date
        ),
        candidate.id
      limit 1
    ) song on true
    left join public.albums album
      on album.id = song.album_id and album.is_deleted is not true
    left join lateral (
      select candidate_rating.rating
      from public.my_song_ratings candidate_rating
      where
        (entry.canonical_song_id is not null and
          candidate_rating.canonical_song_id = entry.canonical_song_id)
        or
        (entry.canonical_song_id is null and
          candidate_rating.song_id = song.id)
      order by
        (candidate_rating.canonical_song_id is not null) desc
      limit 1
    ) mine on true
    where p_collection_key = 'uk-number-ones'
      and entry.collection_key = p_collection_key
  ),
  projected as (
    select * from bom_rows
    union all
    select * from number_one_rows
  ),
  overall as (
    select
      count(*)::bigint as total,
      count(*) filter (where mine.rating is not null)::bigint as rated
    from catalogue_tracks track
    left join lateral (
      select rating_row.rating
      from public.my_song_ratings rating_row
      where
        (track.canonical_song_id is not null and
          rating_row.canonical_song_id = track.canonical_song_id)
        or
        (track.canonical_song_id is null and rating_row.song_id = track.id)
      order by (rating_row.canonical_song_id is not null) desc
      limit 1
    ) mine on true
    where p_collection_key = 'bom-tracks'
  ),
  number_one_overall as (
    select
      count(distinct coalesce(
        'canonical:' || entry.canonical_song_id::text,
        'song:' || entry.song_id::text
      )) filter (
        where coalesce(entry.match_status, '') not in ('unresolved', 'ambiguous')
          and (entry.canonical_song_id is not null or entry.song_id is not null)
      ) as total,
      count(distinct coalesce(
        'canonical:' || entry.canonical_song_id::text,
        'song:' || entry.song_id::text
      )) filter (
        where coalesce(entry.match_status, '') not in ('unresolved', 'ambiguous')
          and mine.rating is not null
      ) as rated
    from public.quick_rate_collection_tracks entry
    left join public.my_song_ratings mine on
      (entry.canonical_song_id is not null and
        mine.canonical_song_id = entry.canonical_song_id)
      or
      (entry.canonical_song_id is null and mine.song_id = entry.song_id)
    where p_collection_key = 'uk-number-ones'
      and entry.collection_key = p_collection_key
  )
  select jsonb_build_object(
    'selected_year', (select chart_year from selected_year),
    'years', coalesce(
      (select jsonb_agg(chart_year order by chart_year desc)
       from collection_years),
      '[]'::jsonb
    ),
    'overall_total', case when p_collection_key = 'bom-tracks'
      then (select total from overall)
      else (select total from number_one_overall) end,
    'overall_rated', case when p_collection_key = 'bom-tracks'
      then (select rated from overall)
      else (select rated from number_one_overall) end,
    'entries', coalesce((
      select jsonb_agg(to_jsonb(projected_row) order by
        case when p_collection_key = 'uk-number-ones'
          then projected_row.first_number_one_date end asc nulls last,
        case when p_collection_key = 'uk-number-ones'
          then projected_row.title end asc nulls last,
        case when p_collection_key = 'uk-number-ones'
          then projected_row.artist end asc nulls last,
        case when p_collection_key = 'uk-number-ones'
          then projected_row.id end asc nulls last,
        case when p_collection_key = 'bom-tracks'
          then (projected_row.community_rating_count_band is null) end,
        case when p_collection_key = 'bom-tracks'
          then projected_row.weighted_score end desc nulls last,
        case when p_collection_key = 'bom-tracks'
          then case projected_row.community_rating_count_band
            when '11+' then 3 when '6–10' then 2 when '3–5' then 1 else 0
          end end desc,
        case when p_collection_key = 'bom-tracks'
          then projected_row.title end,
        case when p_collection_key = 'bom-tracks'
          then projected_row.id end
      )
      from projected projected_row
    ), '[]'::jsonb)
  );
$$;

revoke all on function public.get_quick_rate_year(text, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.get_quick_rate_year(text, integer)
  to authenticated, service_role;

comment on function public.get_quick_rate_year(text, integer) is
  'Returns Quick Rate catalogue and owner context using thresholded community summaries.';

commit;
