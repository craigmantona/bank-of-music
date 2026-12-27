begin;
set local lock_timeout = '3s';

create schema bom_achievements;
revoke all on schema bom_achievements from public, anon, authenticated, service_role;

create table bom_achievements.collections (
  key text primary key,
  name text not null,
  position integer not null unique
);

create table bom_achievements.criteria (
  key text primary key,
  label text not null,
  supported boolean not null default true,
  needs_approval boolean not null default false,
  source_feature text,
  uses_year boolean not null default false,
  uses_dates boolean not null default true
);

create table bom_achievements.definitions (
  key text primary key check (key ~ '^[a-z0-9][a-z0-9-]{1,60}$'),
  collection text not null references bom_achievements.collections,
  criterion text not null references bom_achievements.criteria,
  name text not null check (char_length(trim(name)) between 1 and 80),
  description text not null check (char_length(trim(description)) between 1 and 500),
  requirement text not null check (char_length(trim(requirement)) between 1 and 260),
  threshold integer not null check (threshold between 1 and 1000000),
  position integer not null check (position between 0 and 10000),
  state text not null check (state in ('hidden','admin_preview','live','archived')),
  edition text not null check (edition in ('permanent','seasonal','limited')),
  starts_at timestamptz,
  ends_at timestamptz,
  edition_year smallint check (edition_year between 1900 and 2100),
  secret boolean not null default false,
  artwork_mime text not null check (artwork_mime in ('image/svg+xml', 'image/png', 'image/webp')),
  artwork text not null check (char_length(artwork) between 1 and 88000),
  version integer not null default 1,
  published_at timestamptz,
  check (ends_at is null or starts_at is null or ends_at > starts_at),
  check (edition = 'permanent' or (starts_at is not null and ends_at is not null))
);

create table bom_achievements.awards (
  user_id uuid not null references public.profiles on delete cascade,
  achievement text not null references bom_achievements.definitions,
  unlocked_at timestamptz not null default clock_timestamp(),
  retrospective boolean not null,
  notified_at timestamptz,
  favourite boolean not null default false,
  showcased boolean not null default false,
  revoked_at timestamptz,
  primary key (user_id, achievement)
);
create index achievement_awards_definition_idx on bom_achievements.awards (achievement) where revoked_at is null;

create table bom_achievements.progress (
  user_id uuid primary key references public.profiles on delete cascade,
  checked_at timestamptz not null,
  values jsonb not null,
  ratings integer not null,
  reviews integer not null
);
create index achievement_progress_due_idx on bom_achievements.progress (checked_at);

create table bom_achievements.settings (
  singleton boolean primary key default true check (singleton),
  state text not null default 'hidden' check (state in ('hidden','admin_preview','live','archived')),
  launched_at timestamptz,
  backfill_started_at timestamptz,
  backfill_cursor uuid,
  backfill_scanned boolean not null default false,
  backfill_pending boolean not null default false,
  report_cursor_secret text not null default encode(extensions.gen_random_bytes(32), 'hex')
);
insert into bom_achievements.settings default values;

create table bom_achievements.backfill_retry (
  user_id uuid primary key references public.profiles on delete cascade,
  retry_at timestamptz not null
);
create index achievement_retry_due_idx on bom_achievements.backfill_retry (retry_at);

-- Only global member availability is published. Definitions, account state,
-- awards and the distinction between Hidden and Admin Preview stay private.
create table public.bom_achievement_visibility (
  singleton boolean primary key default true check (singleton),
  available boolean not null,
  revision integer not null default 0
);
alter table public.bom_achievement_visibility enable row level security;
revoke all on public.bom_achievement_visibility from public, anon, authenticated, service_role;
grant select on public.bom_achievement_visibility to anon, authenticated;
create policy "Read global Trophy Room availability" on public.bom_achievement_visibility
  for select to anon, authenticated using (true);
insert into public.bom_achievement_visibility (available) values (false);

create function bom_achievements.publish_visibility() returns trigger
language plpgsql set search_path = ''
as $$
declare member_available boolean := new.launched_at is not null and new.state in ('live','archived');
begin
  update public.bom_achievement_visibility set available = member_available, revision = revision + 1
  where singleton and (
    available is distinct from member_available
    or (member_available and old.state is distinct from new.state)
  );
  return null;
end;
$$;
create trigger bom_achievement_publish_visibility
after update of state, launched_at on bom_achievements.settings
for each row execute function bom_achievements.publish_visibility();

do $$
begin
  if exists (select from pg_publication where pubname = 'supabase_realtime' and not puballtables)
    and not exists (select from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bom_achievement_visibility')
  then
    alter publication supabase_realtime add table public.bom_achievement_visibility;
  end if;
end;
$$;

create table bom_achievements.audit (
  id bigint generated always as identity primary key,
  actor uuid references auth.users on delete set null,
  action text not null,
  achievement text,
  event_at timestamptz not null default clock_timestamp(),
  detail jsonb not null
);

create table bom_achievements.imports (
  user_id uuid not null references auth.users on delete cascade,
  release_group uuid not null,
  imported_at timestamptz not null,
  primary key (user_id, release_group)
);

create table bom_achievements.track_sets (
  criterion text not null references bom_achievements.criteria,
  edition_year smallint not null,
  recording_id uuid not null,
  primary key (criterion, edition_year, recording_id)
);

do $$
declare name text;
begin
  foreach name in array array['collections','criteria','definitions','awards','progress','settings',
    'backfill_retry','audit','imports','track_sets'] loop
    execute format('alter table bom_achievements.%I enable row level security', name);
  end loop;
end;
$$;
revoke all on all tables in schema bom_achievements from public, anon, authenticated, service_role;
revoke all on all sequences in schema bom_achievements from public, anon, authenticated, service_role;

insert into bom_achievements.collections values
  ('music','The Music Collection',10), ('critic','The Music Critic',20),
  ('explorer','The Music Explorer',30), ('community','The Community Collection',40),
  ('special','Special Editions',50), ('secret','Secret Achievements',60);

insert into bom_achievements.criteria (key,label,supported,needs_approval,source_feature,uses_year,uses_dates) values
  ('ratings','Unique album and track ratings',true,false,null,false,true),
  ('reviews','Distinct albums reviewed',true,false,null,false,false),
  ('decades','Release decades rated',true,false,null,false,true),
  ('artists','Catalogue artist credits rated',true,false,null,false,true),
  ('albums','Albums rated',true,false,null,false,true),
  ('tracks','Tracks rated',true,false,null,false,true),
  ('completed_albums','Albums with every catalogue track rated',true,true,null,false,true),
  ('artist_albums','Most albums rated for a single credited act',true,false,null,false,true),
  ('genres','Music genres rated',false,false,null,false,true),
  ('imports','Verified new release groups imported',true,true,null,false,true),
  ('founding','Verified original member',true,false,null,false,false),
  ('top_ten','Published personal Top 10',true,false,null,false,false),
  ('active_days','Days with an original rating',true,false,null,false,true),
  ('active_months','Months with an original rating',true,false,null,false,true),
  ('member_years','Completed years of membership',true,false,null,false,false),
  ('games','Completed eligible Daily Challenges',true,true,null,false,true),
  ('perfect_game','Daily Challenge with all answers correct',true,true,null,false,true),
  ('christmas_tracks','Verified Christmas collection tracks',true,false,'christmas-top-100',true,true),
  ('christmas_vote','Participated in approved Christmas Number 1 voting',true,false,'christmas-number-one',true,true),
  ('bond_tracks','Verified Bond collection tracks',true,false,'james-bond-special',true,true),
  ('number_ones','Distinct UK Number One singles rated',true,false,null,false,true),
  ('complete_rated_album','Rated album with every eligible track rated',true,true,null,false,true),
  ('pre_1960','Tracks with release evidence before 1960',true,false,null,false,true),
  ('countries','Artist countries represented',false,false,null,false,true),
  ('both_centuries','Music rated from the 20th and 21st centuries',true,false,null,false,true),
  ('referrals','Verified member referrals',false,false,null,false,false);

-- The source transaction remains authoritative. Store distinct, durable credit
-- only for the transition the existing importer records after a new insert.
create function bom_achievements.capture_import() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into bom_achievements.imports (user_id, release_group, imported_at)
  select new.user_id, album.musicbrainz_release_group_id::uuid, new.completed_at
  from public.albums album
  where album.external_source = 'musicbrainz' and album.external_id = new.release_id::text
    and album.musicbrainz_release_id = new.release_id::text
    and album.musicbrainz_release_group_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    and (new.release_group_id is null or lower(album.musicbrainz_release_group_id) = new.release_group_id::text)
    and album.is_deleted is not true
    and album.created_at between new.attempted_at and new.completed_at
    and exists (select from auth.users u join public.profiles p on p.id = u.id
                where u.id = new.user_id and u.is_anonymous is not true)
  limit 1
  on conflict (user_id, release_group) do nothing;
  return null;
end;
$$;

create trigger bom_achievement_import
after update of outcome on public.remote_album_import_attempts
for each row when (old.outcome = 'started' and new.outcome = 'succeeded' and new.completed_at is not null)
execute function bom_achievements.capture_import();

create function bom_achievements.member_id() returns uuid
language plpgsql stable set search_path = ''
as $$
declare member uuid := auth.uid();
begin
  if not exists (select 1 from auth.users u join public.profiles p on p.id = u.id
                 where u.id = member and u.is_anonymous is not true) then
    raise exception 'A registered member is required' using errcode = '42501';
  end if;
  return member;
end;
$$;

create function bom_achievements.allowed_source(p_source text, p_year smallint) returns boolean
language sql stable set search_path = ''
as $$
  select p_source is null or (
    exists (select from public.feature_settings f where f.feature_key = p_source and f.state in ('live','archived'))
    and (p_source <> 'christmas-number-one' or exists (
      select from public.christmas_number_one_years y
      where y.year = p_year and y.voting_approved_at is not null
        and statement_timestamp() >= (private.christmas_number_one_schedule(p_year)->>'opensAt')::timestamptz
    ))
  );
$$;

-- Resolve legacy text only when exactly one catalogue row matches, including
-- inactive matches when deciding ambiguity. An existing album ID takes precedence.
create function bom_achievements.legacy_album(p_artist text, p_title text) returns bigint
language sql stable strict set search_path = ''
as $$
  select min(a.id) from (
    select id, is_deleted from public.albums
    where nullif(btrim(p_artist),'') is not null and nullif(btrim(p_title),'') is not null
      and lower(btrim(artist)) = lower(btrim(p_artist))
      and lower(btrim(title)) = lower(btrim(p_title))
    limit 2
  ) a
  having count(*) = 1 and bool_and(a.is_deleted is not true);
$$;

create function bom_achievements.metrics(member uuid, starts timestamptz, ends timestamptz, extended boolean)
returns jsonb language sql stable set search_path = ''
as $$
  with album_mentions as (
    select coalesce(r.album_id, bom_achievements.legacy_album(r.artist_name, r.album_title)) album_id,
           r.created_at, r.album_id is not null as catalogue_linked
    from public.ratings r where r.user_id = member
  ), album_first_ratings as (
    select album_id, min(created_at) created_at, bool_or(catalogue_linked) catalogue_linked from album_mentions
    where album_id is not null group by album_id
  ), album_ratings as materialized (
    select a.id, a.artist, coalesce(a.original_release_date, a.release_date) release_date, r.created_at, r.catalogue_linked
    from album_first_ratings r join public.albums a on a.id = r.album_id and a.is_deleted is not true
    where (starts is null or r.created_at >= starts) and (ends is null or r.created_at < ends)
  ), raw_tracks as materialized (
    select coalesce(r.canonical_song_id, s.canonical_song_id) recording, r.song_id,
           coalesce('c:' || coalesce(r.canonical_song_id, s.canonical_song_id)::text, 's:' || r.song_id::text) identity,
           r.created_at
    from public.song_ratings r left join public.songs s on s.id = r.song_id
    where r.user_id = member and (starts is null or r.created_at >= starts) and (ends is null or r.created_at < ends)
      and (s.id is not null and s.is_deleted is not true or
           r.canonical_song_id is not null and (
             exists (select from public.songs occurrence where occurrence.canonical_song_id = r.canonical_song_id and occurrence.is_deleted is not true)
             or not exists (select from public.songs occurrence where occurrence.canonical_song_id = r.canonical_song_id)
           ))
  ), tracks as materialized (
    select distinct on (identity) identity, recording, song_id, created_at
    from raw_tracks order by identity, (recording is not null) desc, created_at desc nulls last, song_id desc nulls last
  ), reviews as materialized (
    select r.album_id from public.album_reviews r
    join public.albums a on a.id = r.album_id and a.is_deleted is not true
    where r.user_id = member and r.review_text ~ '[^[:space:]]'
  ), track_metadata as materialized (
    select t.identity, t.recording, t.song_id, coalesce(c.artist, earliest.artist) artist,
           least(earliest.release_date, chart.first_number_one_date) release_date
    from tracks t
    left join public.canonical_recordings c on c.id = t.recording
    left join lateral (
      select s.artist, coalesce(a.original_release_date, a.release_date) release_date
      from public.songs s left join public.albums a on a.id = s.album_id and a.is_deleted is not true
      where s.is_deleted is not true and (s.canonical_song_id = t.recording or (t.recording is null and s.id = t.song_id))
      order by release_date nulls last, s.id limit 1
    ) earliest on true
    left join lateral (
      select min(q.first_number_one_date) first_number_one_date from public.quick_rate_collection_tracks q
      where q.collection_key = 'uk-number-ones'
        and (q.canonical_song_id = t.recording or (t.recording is null and q.song_id = t.song_id))
    ) chart on true
  ), release_years as (
    select extract(year from release_date)::integer as release_year from album_ratings where release_date is not null
    union
    select extract(year from release_date)::integer from track_metadata where release_date is not null
  ), artist_albums as (
    select count(*) amount from album_ratings
    where lower(btrim(artist)) not in ('', 'various artists', 'various', 'unknown artist')
    group by lower(regexp_replace(btrim(artist), '[[:space:]]+', ' ', 'g'))
  ), rated_artist_credits as (
    select lower(regexp_replace(btrim(artist), '[[:space:]]+', ' ', 'g')) credit from album_ratings
    union
    select lower(regexp_replace(btrim(artist), '[[:space:]]+', ' ', 'g')) from track_metadata
  ), game_attempts as (
    select correct_answers from public.bom_daily_challenge_attempts
    where user_id = member and completed_at is not null and answered_count = 10
      and (starts is null or completed_at >= starts) and (ends is null or completed_at < ends)
  ), number_one_choices as (
    select coalesce('c:' || q.canonical_song_id::text, 's:' || q.song_id::text) identity
    from tracks t join public.quick_rate_collection_tracks q on q.canonical_song_id = t.recording
    where q.collection_key = 'uk-number-ones'
    union
    select coalesce('c:' || q.canonical_song_id::text, 's:' || q.song_id::text)
    from tracks t join public.quick_rate_collection_tracks q on q.song_id = t.song_id
    where q.collection_key = 'uk-number-ones' and t.recording is null
    union
    select coalesce('c:' || q.canonical_song_id::text, 's:' || q.song_id::text,
       'mb:' || lower(q.musicbrainz_recording_id), 'wd:' || q.wikidata_qid)
    from public.historical_chart_entry_ratings h join public.quick_rate_collection_tracks q on q.id = h.chart_entry_id
    where h.user_id = member and q.collection_key = 'uk-number-ones'
      and (starts is null or h.created_at >= starts) and (ends is null or h.created_at < ends)
  ), import_groups as (
    select release_group from bom_achievements.imports
    where user_id = member and (starts is null or imported_at >= starts) and (ends is null or imported_at < ends)
    union
    select a.musicbrainz_release_group_id::uuid from public.remote_album_import_attempts i
    join public.albums a on a.external_source = 'musicbrainz' and a.external_id = i.release_id::text
      and a.musicbrainz_release_id = i.release_id::text
    where i.user_id = member and i.outcome = 'succeeded' and i.completed_at is not null
      and a.musicbrainz_release_group_id ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      and (i.release_group_id is null or lower(a.musicbrainz_release_group_id) = i.release_group_id::text)
      and a.created_at between i.attempted_at and i.completed_at
      and (starts is null or i.completed_at >= starts) and (ends is null or i.completed_at < ends)
  ), candidate_albums as (
    select song.album_id from tracks t join public.songs song on song.canonical_song_id = t.recording
    where extended and song.is_deleted is not true and song.album_id is not null
    union
    select song.album_id from tracks t join public.songs song on song.id = t.song_id
    where extended and song.is_deleted is not true and song.album_id is not null
  ), completions as (
    select c.album_id
    from candidate_albums c join public.albums a on a.id = c.album_id and a.is_deleted is not true
    join public.songs s on s.album_id = c.album_id and s.is_deleted is not true
    left join tracks t on t.identity = coalesce('c:' || s.canonical_song_id::text, 's:' || s.id::text)
    group by c.album_id
    having count(*) = count(t.identity)
  ), activity as (
    select created_at from album_ratings union select created_at from raw_tracks
  )
  select jsonb_build_object(
    'ratings', (select count(*) from album_ratings) + (select count(*) from tracks),
    'reviews', (select count(distinct album_id) from reviews),
    'albums', (select count(*) from album_ratings),
    'tracks', (select count(*) from tracks),
    'decades', (select count(distinct release_year / 10) from release_years),
    'artists', (select count(*) from rated_artist_credits where credit not in ('','various artists','various','unknown artist')),
    'artist_albums', (select coalesce(max(amount),0) from artist_albums),
    'completed_albums', (select count(*) from completions),
    'complete_rated_album', (select count(*) from completions join album_ratings r on r.id = completions.album_id),
    'active_days', (select count(distinct (created_at at time zone 'Europe/London')::date) from activity),
    'active_months', (select count(distinct date_trunc('month', created_at at time zone 'Europe/London'))
                      from activity),
    'founding', (select p.is_founding_member::integer from public.profiles p where p.id = member),
    'top_ten', (select (p.public_top_albums_enabled and (select count(*) from album_ratings where catalogue_linked) >= 10)::integer
                from public.profiles p where p.id = member),
    'member_years', (select greatest(0, extract(year from age(statement_timestamp() at time zone 'Europe/London',
                                u.created_at at time zone 'Europe/London'))::integer) from auth.users u where u.id = member),
    'games', (select count(*) from game_attempts),
    'perfect_game', (select least(1,count(*)) from game_attempts where correct_answers = 10),
    'number_ones', (select count(identity) from number_one_choices),
    'imports', (select count(*) from import_groups),
    'pre_1960', (select count(*) from track_metadata where release_date < date '1960-01-01'),
    'both_centuries', (select count(distinct case when release_year between 1901 and 2000 then 20
                                                 when release_year between 2001 and 2100 then 21 end) from release_years)
  );
$$;

create function bom_achievements.edition_value(
  p_member uuid, p_rule text, p_year smallint, p_starts timestamptz, p_ends timestamptz
) returns integer language sql stable set search_path = ''
as $$
  select case when p_rule = 'christmas_vote' then (
    select count(*)::integer from public.christmas_number_one_votes v
    join public.christmas_number_one_years y on y.year = v.year and y.voting_approved_at is not null
    cross join lateral (select private.christmas_number_one_schedule(p_year) as schedule) official
    where v.year = p_year and v.user_id = p_member
      and v.created_at >= greatest(p_starts, (official.schedule->>'opensAt')::timestamptz)
      and v.created_at < least(p_ends, (official.schedule->>'closesAt')::timestamptz)
  ) else (
    select count(*)::integer
    from bom_achievements.track_sets track
    where track.criterion = p_rule and track.edition_year = p_year
      and exists (
        select from public.song_ratings r left join public.songs s on s.id = r.song_id
        where r.user_id = p_member and coalesce(r.canonical_song_id, s.canonical_song_id) = track.recording_id
          and (p_starts is null or r.created_at >= p_starts) and (p_ends is null or r.created_at < p_ends)
          and (p_rule <> 'christmas_tracks' or (
            r.created_at >= make_timestamptz(p_year, 12, 1, 0, 0, 0, 'Europe/London')
            and r.created_at < make_timestamptz(p_year + 1, 1, 1, 0, 0, 0, 'Europe/London')
          ))
      )
  ) end;
$$;

create function bom_achievements.evaluate(member uuid, report boolean default false)
returns table (key text, value integer)
language sql stable set search_path = ''
as $$
  with selected as materialized (
    select d.*, c.uses_year
    from bom_achievements.definitions d join bom_achievements.criteria c on c.key = d.criterion
    where c.supported and (report or d.state = 'live')
      and (d.starts_at is null or d.starts_at <= statement_timestamp() or report)
      and (report or bom_achievements.allowed_source(c.source_feature,d.edition_year))
  ), windows as (
    select starts_at, ends_at, criterion from selected where not uses_year
    union all select null::timestamptz, null::timestamptz, null::text
  ), metric_windows as materialized (
    select starts_at, ends_at,
      bom_achievements.metrics(member, starts_at, ends_at, coalesce(bool_or(criterion in ('completed_albums','complete_rated_album')),false)) data
    from windows group by starts_at, ends_at
  )
  select d.key, coalesce((w.data->>d.criterion)::integer, 0)
  from selected d join metric_windows w on (d.starts_at is not distinct from w.starts_at and d.ends_at is not distinct from w.ends_at)
  where not d.uses_year
  union all
  select d.key, bom_achievements.edition_value(member,d.criterion,d.edition_year,d.starts_at,d.ends_at)
  from selected d where d.uses_year
  union all
  select stat.key, (w.data->>stat.metric)::integer
  from metric_windows w cross join (values ('@ratings','ratings'),('@reviews','reviews')) stat(key,metric)
  where w.starts_at is null and w.ends_at is null;
$$;

create function bom_achievements.refresh(member uuid, force boolean default false)
returns boolean language plpgsql volatile set search_path = ''
as $$
declare
  now_at timestamptz := clock_timestamp();
  rollout bom_achievements.settings;
  existing timestamptz;
  calculated jsonb;
begin
  select * into rollout from bom_achievements.settings for share;
  if rollout.state <> 'live' or rollout.launched_at is null then return false; end if;
  if not pg_try_advisory_xact_lock(hashtextextended('bom-achievements:' || member::text, 0)) then return false; end if;
  select p.checked_at into existing from bom_achievements.progress p where p.user_id = member;
  if not force and existing > now_at - interval '90 seconds' then return false; end if;
  if not exists (select from auth.users u join public.profiles p on p.id = u.id
                 where u.id = member and u.is_anonymous is not true) then return false; end if;

  select coalesce(jsonb_object_agg(e.key, e.value),'{}'::jsonb) into calculated
  from bom_achievements.evaluate(member) e;

  insert into bom_achievements.progress values (member, now_at, calculated - '@ratings' - '@reviews', (calculated->>'@ratings')::integer, (calculated->>'@reviews')::integer)
  on conflict (user_id) do update set checked_at = excluded.checked_at, values = excluded.values,
                                    ratings = excluded.ratings, reviews = excluded.reviews;

  insert into bom_achievements.awards (user_id, achievement, retrospective)
  select member, d.key, (existing is null and u.created_at < rollout.launched_at)
      or coalesce(d.ends_at <= now_at,false)
    from jsonb_each_text(calculated) e join bom_achievements.definitions d on d.key = e.key
    cross join auth.users u where u.id = member and e.value::integer >= d.threshold and d.state = 'live'
  on conflict (user_id, achievement) do nothing;
  return true;
end;
$$;

create function bom_achievements.run_batch(batch_size integer default 12)
returns integer language plpgsql volatile set search_path = ''
as $$
declare
  rollout bom_achievements.settings;
  person uuid;
  processed integer := 0;
  last_id uuid;
  swept boolean;
  unaccounted boolean;
  scanned integer := 0;
  limit_count integer := least(50,greatest(1,batch_size));
begin
  if not pg_try_advisory_xact_lock(hashtextextended('bom-achievement-worker', 0)) then return 0; end if;
  select * into rollout from bom_achievements.settings;
  if rollout.state <> 'live' or rollout.launched_at is null then return 0; end if;
  if rollout.backfill_pending then
    delete from bom_achievements.backfill_retry retry where not exists (
      select from public.profiles p join auth.users u on u.id = p.id
      where p.id = retry.user_id and u.is_anonymous is not true
    );
    for person in select retry.user_id from bom_achievements.backfill_retry retry
      where retry.retry_at <= clock_timestamp() order by retry.retry_at, retry.user_id limit limit_count
    loop
      if bom_achievements.refresh(person, true) or exists (
        select from bom_achievements.progress p where p.user_id = person and p.checked_at >= rollout.backfill_started_at
      ) then
        delete from bom_achievements.backfill_retry where user_id = person;
      else
        update bom_achievements.backfill_retry set retry_at = clock_timestamp() + interval '45 seconds' where user_id = person;
      end if;
      processed := processed + 1;
    end loop;
    swept := rollout.backfill_scanned;
    if not swept and processed < limit_count then
      for person in select p.id from public.profiles p join auth.users u on u.id = p.id
        where u.is_anonymous is not true and (rollout.backfill_cursor is null or p.id > rollout.backfill_cursor)
        order by p.id limit (limit_count - processed)
      loop
        if not bom_achievements.refresh(person, true) and not exists (
          select from bom_achievements.progress p where p.user_id = person and p.checked_at >= rollout.backfill_started_at
        ) then
          insert into bom_achievements.backfill_retry values (person, clock_timestamp() + interval '45 seconds')
          on conflict (user_id) do nothing;
        end if;
        last_id := person;
        scanned := scanned + 1;
      end loop;
      swept := scanned < limit_count - processed;
    end if;
    if swept and not exists (select from bom_achievements.backfill_retry) then
      -- Reconcile accounts that became eligible behind the cursor before
      -- marking this run complete. Later arrivals are covered by the normal sweep.
      select exists (
        select from public.profiles p join auth.users u on u.id = p.id
        left join bom_achievements.progress progress on progress.user_id = p.id
        where u.is_anonymous is not true and u.created_at <= rollout.backfill_started_at
          and (progress.checked_at is null or progress.checked_at < rollout.backfill_started_at)
      ) into unaccounted;
      if unaccounted then
        update bom_achievements.settings set backfill_scanned = false, backfill_cursor = null where singleton;
      else
        update bom_achievements.settings set backfill_scanned = true,
          backfill_cursor = coalesce(last_id,backfill_cursor), backfill_pending = false where singleton;
      end if;
    else
      update bom_achievements.settings set backfill_scanned = swept, backfill_cursor = coalesce(last_id,backfill_cursor)
      where singleton;
    end if;
    return processed + scanned;
  end if;

  for person in (
    select p.id from public.profiles p join auth.users u on u.id = p.id
    where u.is_anonymous is not true and not exists (select from bom_achievements.progress progress where progress.user_id = p.id)
    order by p.id limit limit_count
  )
  loop
    perform bom_achievements.refresh(person);
    processed := processed + 1;
  end loop;
  for person in (
    select p.user_id from bom_achievements.progress p
    where p.checked_at < statement_timestamp() - interval '4 hours'
    order by p.checked_at limit (limit_count - processed)
  )
  loop
    perform bom_achievements.refresh(person);
    processed := processed + 1;
  end loop;
  return processed;
end;
$$;

create function bom_achievements.visible(member uuid, active_only boolean default false)
returns table (key text, counts_towards_total boolean)
language sql stable set search_path = ''
as $$
  select d.key, (s.state = 'live' and d.state = 'live' and not d.secret
             and (d.ends_at is null or d.ends_at > statement_timestamp()))
  from bom_achievements.settings s cross join bom_achievements.definitions d
  join bom_achievements.criteria c on c.key = d.criterion
  left join bom_achievements.awards a on a.user_id = member and a.achievement = d.key and a.revoked_at is null
  where s.state in ('live','archived') and s.launched_at is not null
    and c.supported and d.state in ('live','archived')
    and bom_achievements.allowed_source(c.source_feature,d.edition_year)
    and (d.starts_at is null or d.starts_at <= statement_timestamp())
    and (a.user_id is not null or (not active_only and s.state = 'live' and d.state = 'live' and not d.secret
                                  and (d.ends_at is null or d.ends_at > statement_timestamp())));
$$;

create function bom_achievements.card(def bom_achievements.definitions) returns jsonb
language sql immutable set search_path = ''
as $$
  select jsonb_build_object('key', def.key, 'collection', def.collection, 'criterion', def.criterion,
    'name', def.name, 'description', def.description, 'requirement', def.requirement,
    'threshold', def.threshold, 'position', def.position, 'state', def.state, 'edition', def.edition,
    'year', def.edition_year, 'startsAt', def.starts_at, 'endsAt', def.ends_at,
    'secret', def.secret, 'version', def.version);
$$;

create function bom_achievements.picture(def bom_achievements.definitions) returns text
language sql immutable set search_path = ''
as $$
  select 'data:' || def.artwork_mime || ';base64,' || replace(def.artwork, E'\n', '');
$$;

create function public.bom_achievement_member(p_action text, p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  member uuid := bom_achievements.member_id();
  award_key text := p_data->>'key';
  room_state text;
  answer jsonb;
begin
  select state into room_state from bom_achievements.settings;
  if p_action = 'withdraw_showcase' then
    update bom_achievements.awards set showcased = false where user_id = member and showcased;
    return jsonb_build_object('saved',true);
  end if;
  if p_action = 'status' or room_state not in ('live','archived') then
    return jsonb_build_object('available', room_state in ('live','archived'));
  end if;

  if p_action = 'room' or p_action = 'summary' then
    perform bom_achievements.refresh(member);
    if p_action = 'summary' then
      return jsonb_build_object('available', true, 'next', (
        select jsonb_build_object('name', d.name, 'remaining', d.threshold - coalesce((p.values->>d.key)::integer,0))
        from bom_achievements.visible(member) v join bom_achievements.definitions d on d.key = v.key
        left join bom_achievements.progress p on p.user_id = member
        where v.counts_towards_total and d.criterion = 'ratings'
          and not exists (select from bom_achievements.awards a where a.user_id = member and a.achievement = d.key)
          and d.threshold > coalesce((p.values->>d.key)::integer,0)
        order by d.threshold limit 1
      ));
    end if;
    select jsonb_build_object('available', true,
      'collections', (select jsonb_agg(jsonb_build_object('key',c.key,'name',c.name) order by c.position)
        from bom_achievements.collections c where exists (
          select from bom_achievements.visible(member) v join bom_achievements.definitions d on d.key = v.key
          where d.collection = c.key)),
      'ratings', coalesce((select ratings from bom_achievements.progress where user_id = member),0),
      'reviews', coalesce((select reviews from bom_achievements.progress where user_id = member),0),
      'items', coalesce(jsonb_agg(
        bom_achievements.card(d) || jsonb_build_object(
          'inTotal', v.counts_towards_total, 'unlockedAt', a.unlocked_at, 'retrospective', a.retrospective,
          'favourite', coalesce(a.favourite,false), 'showcased', coalesce(a.showcased,false),
          'progress', least(d.threshold, coalesce((p.values->>d.key)::integer,0)),
          'art', case when a.user_id is not null then bom_achievements.picture(d) end
        ) order by d.position,d.name), '[]'::jsonb))
    into answer
    from bom_achievements.visible(member) v join bom_achievements.definitions d on d.key = v.key
    left join bom_achievements.awards a on a.user_id = member and a.achievement = v.key and a.revoked_at is null
    left join bom_achievements.progress p on p.user_id = member;
    return answer;
  end if;

  if p_action = 'notices' then
    -- Atomically claim visible notices across tabs and devices.
    with claimed as (
      update bom_achievements.awards a set notified_at = clock_timestamp()
      from bom_achievements.visible(member,true) visible
      where a.user_id = member and a.achievement = visible.key and a.notified_at is null and a.revoked_at is null
      returning a.achievement, a.retrospective, a.unlocked_at
    ), ranked as (
      select c.*, row_number() over (order by c.unlocked_at,d.position,d.key) rank
      from claimed c join bom_achievements.definitions d on d.key = c.achievement
    )
    select coalesce(jsonb_agg(jsonb_build_object('key', d.key,'name', d.name,'description',d.description,
      'art', case when c.rank <= 4 then bom_achievements.picture(d) end,'retrospective', c.retrospective)
      order by c.rank), '[]')
    into answer from ranked c join bom_achievements.definitions d on d.key = c.achievement;
    return answer;
  end if;

  if p_action in ('favourite','showcase') and jsonb_typeof(p_data->'enabled') = 'boolean' then
    update bom_achievements.awards a
      set favourite = case when p_action = 'favourite' then (p_data->>'enabled')::boolean else a.favourite end,
          showcased = case when p_action = 'showcase' then (p_data->>'enabled')::boolean else a.showcased end
      where a.user_id = member and a.achievement = award_key and a.revoked_at is null
        and ((p_data->>'enabled')::boolean is false
          or exists (select from bom_achievements.visible(member,true) v where v.key = a.achievement));
    return jsonb_build_object('saved',found);
  end if;
  raise exception 'Unsupported achievement action' using errcode = '22023';
end;
$$;

create function public.get_bom_achievement_showcase(p_profile_id uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('name',d.name,'art',bom_achievements.picture(d)) order by d.position,d.name),'[]'::jsonb)
  from bom_achievements.visible(p_profile_id,true) v join bom_achievements.definitions d on d.key = v.key
  join bom_achievements.awards a on a.user_id = p_profile_id and a.achievement = d.key
  where a.showcased and a.revoked_at is null;
$$;

create function bom_achievements.eligibility_page(after_id uuid, batch_size integer, only_key text default null)
returns jsonb language sql stable set search_path = ''
as $$
  with members as materialized (
    select p.id from public.profiles p join auth.users u on u.id = p.id and u.is_anonymous is not true
    where after_id is null or p.id > after_id order by p.id limit least(100,greatest(1,batch_size))
  ), results as (
    select d.key, count(*) eligible,
      count(*) filter (where a.user_id is null and d.state = 'live'
        and (d.starts_at is null or d.starts_at <= statement_timestamp())
        and bom_achievements.allowed_source(c.source_feature,d.edition_year)) pending,
      count(*) filter (where a.user_id is null and a.revoked_at is null) without_award
    from members m cross join lateral bom_achievements.evaluate(m.id,true) e
    join bom_achievements.definitions d on d.key = e.key and e.value >= d.threshold
    join bom_achievements.criteria c on c.key = d.criterion
    left join bom_achievements.awards a on a.user_id = m.id and a.achievement = d.key
    where only_key is null or d.key = only_key group by d.key
  )
  select jsonb_build_object('scanned',(select count(*) from members),
    'cursor',(select id from members order by id desc limit 1),
    'criteria',coalesce((select jsonb_object_agg(key,jsonb_build_object(
      'eligible',eligible,'pending',pending,'withoutAward',without_award)) from results),'{}'),
    'batchSize',least(100,greatest(1,batch_size)));
$$;

-- The trusted operator can still use UUID keyset pagination inside the private
-- schema. The browser receives an expiring encrypted continuation only.
create function bom_achievements.admin_eligibility_page(
  actor uuid, continuation text, batch_size integer, only_key text, cursor_secret text
) returns jsonb language plpgsql set search_path = ''
as $$
declare
  claims jsonb;
  after_id uuid;
  page jsonb;
  page_size integer := least(100,greatest(1,batch_size));
begin
  if continuation is not null then
    if length(continuation) > 1024 or continuation !~ '^[0-9a-f]+$' then
      raise exception 'Invalid eligibility cursor. Restart the report.' using errcode = '22023';
    end if;
    begin
      claims := extensions.pgp_sym_decrypt(decode(continuation,'hex'),cursor_secret)::jsonb;
    exception when data_exception or external_routine_invocation_exception then
      raise exception 'Invalid eligibility cursor. Restart the report.' using errcode = '22023';
    end;
    if claims->>'actor' is distinct from actor::text
      or claims->>'key' is distinct from only_key
      or claims->>'pageSize' is distinct from page_size::text
      or (claims->>'expires')::timestamptz <= statement_timestamp() then
      raise exception 'Invalid eligibility cursor. Restart the report.' using errcode = '22023';
    end if;
    after_id := (claims->>'after')::uuid;
  end if;

  page := bom_achievements.eligibility_page(after_id,page_size,only_key);
  if page->>'cursor' is null or (page->>'scanned')::integer < page_size then
    return page || jsonb_build_object('cursor',null);
  end if;
  return page || jsonb_build_object('cursor',encode(extensions.pgp_sym_encrypt(jsonb_build_object(
    'actor',actor,'after',page->>'cursor','key',only_key,'pageSize',page_size,
    'expires',coalesce((claims->>'expires')::timestamptz,statement_timestamp() + interval '30 minutes')
  )::text,cursor_secret,'cipher-algo=aes256'),'hex'));
end;
$$;

create function public.bom_achievement_admin(p_action text, p_data jsonb default '{}'::jsonb)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  actor uuid := bom_achievements.member_id();
  before_row bom_achievements.definitions;
  after_row bom_achievements.definitions;
  rule bom_achievements.criteria;
  input_key text := p_data->>'key';
  next_state text := p_data->>'state';
  reason text := btrim(p_data->>'reason');
  proof text := p_data->>'confirm';
  current_settings bom_achievements.settings;
  image_bytes bytea;
begin
  if private.is_bom_admin() is not true then
    raise exception 'Achievement administration requires administrator access' using errcode = '42501';
  end if;
  select * into current_settings from bom_achievements.settings;

  if p_action = 'list' then
    return jsonb_build_object(
      'state',current_settings.state,'launchedAt',current_settings.launched_at,
      'backfillPending',current_settings.backfill_pending,
      'backfillRetries',(select count(*) from bom_achievements.backfill_retry),
      'collections',(select jsonb_agg(jsonb_build_object('key',c.key,'name',c.name) order by c.position) from bom_achievements.collections c),
      'criteria',(select jsonb_agg(to_jsonb(c) order by c.label) from bom_achievements.criteria c),
      'items',(select coalesce(jsonb_agg(bom_achievements.card(d) || jsonb_build_object(
        'publishedAt',d.published_at,'unlocked',(select count(*) from bom_achievements.awards a
          where a.achievement = d.key and a.revoked_at is null)) order by collection.position,d.position,d.name),'[]'::jsonb)
        from bom_achievements.definitions d join bom_achievements.collections collection on collection.key = d.collection));
  end if;

  if p_action = 'preview' then
    return (select bom_achievements.card(d) || jsonb_build_object('art',bom_achievements.picture(d))
      from bom_achievements.definitions d where d.key = input_key);
  end if;

  if p_action = 'report' then
    return bom_achievements.admin_eligibility_page(actor,p_data->>'cursor',
      coalesce((p_data->>'limit')::integer,12),input_key,current_settings.report_cursor_secret);
  end if;

  if p_action in ('rollout','recalculate','revoke') then
    if reason is null or length(reason) not between 8 and 500 then
      raise exception 'Enter an audit reason of 8–500 characters' using errcode = '22023';
    end if;
    if proof is distinct from p_action then
      raise exception 'Explicit confirmation is required' using errcode = '22023';
    end if;

    if p_action in ('rollout','recalculate') then
      perform pg_advisory_xact_lock(hashtextextended('bom-achievement-worker', 0));
      select * into current_settings from bom_achievements.settings;
    end if;
    if p_action = 'rollout' then
      if next_state = 'live' and current_settings.launched_at is null and p_data->>'reportReviewed' is distinct from 'true' then
        raise exception 'Review aggregate eligibility before first activation' using errcode = '22023';
      end if;
      update bom_achievements.settings
        set state = next_state,
            launched_at = case when next_state = 'live' then coalesce(launched_at,clock_timestamp()) else launched_at end,
            backfill_started_at = case when next_state = 'live' and launched_at is null then clock_timestamp() else backfill_started_at end,
            backfill_pending = backfill_pending or (next_state = 'live' and launched_at is null)
        where singleton;
    elsif p_action = 'recalculate' then
      if current_settings.state <> 'live' or current_settings.launched_at is null then
        raise exception 'The room must be Live to queue a recalculation' using errcode = '22023';
      end if;
      delete from bom_achievements.backfill_retry where user_id is not null;
      update bom_achievements.settings set backfill_cursor = null, backfill_scanned = false,
        backfill_started_at = clock_timestamp(), backfill_pending = true where singleton;
    else
      update bom_achievements.awards set revoked_at = clock_timestamp(),favourite = false,showcased = false
      where user_id = (p_data->>'member')::uuid and achievement = input_key and revoked_at is null;
      if not found then raise exception 'Active award was not found' using errcode = '22023'; end if;
    end if;

    insert into bom_achievements.audit (actor,action,achievement,detail)
    values (actor,p_action,input_key,jsonb_strip_nulls(jsonb_build_object(
      'reason',reason,'state',next_state,'subject',p_data->>'member','reportReviewed',p_data->>'reportReviewed')));
    return jsonb_build_object('saved',true);
  end if;

  if p_action <> 'save' then raise exception 'Unsupported admin action' using errcode = '22023'; end if;
  perform pg_advisory_xact_lock(hashtextextended('bom-achievement-definition:' || input_key, 0));
  select * into before_row from bom_achievements.definitions where key = input_key;
  if before_row.key is not null and (p_data->>'version')::integer is distinct from before_row.version then
    raise exception 'The definition changed. Reload it before saving' using errcode = '40001';
  end if;
  select * into strict rule from bom_achievements.criteria where key = p_data->>'criterion';

  after_row := jsonb_populate_record(before_row,jsonb_build_object(
    'key',input_key,'name',btrim(p_data->>'name'),'description',btrim(p_data->>'description'),
    'requirement',btrim(p_data->>'requirement'),'collection',p_data->>'collection',
    'criterion',rule.key,'threshold',(p_data->>'threshold')::integer,'position',(p_data->>'position')::integer,
    'state',next_state,'edition',p_data->>'edition','edition_year',nullif(p_data->>'year','')::smallint,
    'starts_at',nullif(p_data->>'startsAt','')::timestamptz,'ends_at',nullif(p_data->>'endsAt','')::timestamptz,
    'secret',(p_data->>'secret')::boolean,'version',coalesce(before_row.version,0)+1
  ));
  if (rule.uses_year and after_row.edition_year is null) or
    (not rule.uses_dates and (after_row.starts_at is not null or after_row.ends_at is not null)) then
    raise exception 'This criterion does not accept the supplied edition dates or year' using errcode = '22023';
  end if;
  if before_row.published_at is not null and
    row(before_row.criterion,before_row.threshold,before_row.edition,before_row.starts_at,before_row.ends_at,before_row.edition_year,before_row.secret,before_row.requirement)
      is distinct from row(after_row.criterion,after_row.threshold,after_row.edition,after_row.starts_at,after_row.ends_at,after_row.edition_year,after_row.secret,after_row.requirement) then
    raise exception 'Published requirements are frozen. Create a new edition to change them' using errcode = '22023';
  end if;
  if rule.key in ('christmas_tracks','bond_tracks') and not exists (
      select from bom_achievements.track_sets t where t.criterion = rule.key and t.edition_year = after_row.edition_year) then
    raise exception 'No verified track manifest is registered for this edition' using errcode = '22023';
  end if;
  if next_state = 'live' and not rule.supported then
    raise exception 'This criterion is available in Admin Preview only' using errcode = '22023';
  end if;
  if next_state in ('live','archived','hidden') and before_row.state is distinct from next_state then
    if proof is distinct from next_state or coalesce(length(reason),0) not between 8 and 500 then
      raise exception 'Confirm the visibility change and record an audit reason' using errcode = '22023';
    end if;
  end if;
  if next_state = 'live' and before_row.state is distinct from 'live' then
    if rule.needs_approval and p_data->>'evidenceApproved' is distinct from 'true' then
      raise exception 'This criterion requires explicit evidence or incentive approval' using errcode = '22023';
    end if;
    after_row.published_at := coalesce(before_row.published_at,clock_timestamp());
  end if;

  if p_data ? 'artwork' then
    if length(p_data->>'artwork') > 88000 then raise exception 'Artwork exceeds 64 KiB' using errcode = '22023'; end if;
    image_bytes := decode(p_data->>'artwork','base64');
    after_row.artwork_mime := p_data->>'artworkMime';
    if image_bytes is null or octet_length(image_bytes) > 65536 or (case after_row.artwork_mime
      when 'image/png' then substring(image_bytes for 8) <> decode('89504e470d0a1a0a','hex')
      when 'image/webp' then substring(image_bytes for 4) <> convert_to('RIFF','UTF8')
        or substring(image_bytes from 9 for 4) <> convert_to('WEBP','UTF8')
      else true end) then
      raise exception 'Upload PNG or WebP artwork up to 64 KiB' using errcode = '22023';
    end if;
    after_row.artwork := encode(image_bytes,'base64');
  elsif before_row.key is null then
    raise exception 'Upload artwork for the new achievement first' using errcode = '22023';
  end if;

  insert into bom_achievements.definitions select after_row.*
  on conflict (key) do update set
    collection = excluded.collection, criterion = excluded.criterion, name = excluded.name,
    description = excluded.description, requirement = excluded.requirement, threshold = excluded.threshold,
    position = excluded.position, state = excluded.state, edition = excluded.edition, starts_at = excluded.starts_at,
    ends_at = excluded.ends_at, edition_year = excluded.edition_year, secret = excluded.secret,
    artwork_mime = excluded.artwork_mime, artwork = excluded.artwork, version = excluded.version,
    published_at = excluded.published_at;

  insert into bom_achievements.audit (actor,action,achievement,detail) values (actor,'save',input_key,
    jsonb_build_object('before',case when before_row.key is not null then bom_achievements.card(before_row) end,
                       'after',bom_achievements.card(after_row),'reason',reason,'artworkReplaced',p_data ? 'artwork',
                       'evidenceApproved',p_data->'evidenceApproved'));
  return bom_achievements.card(after_row);
end;
$$;

revoke execute on all functions in schema bom_achievements from public, anon, authenticated, service_role;
revoke execute on function public.bom_achievement_member(text,jsonb),public.bom_achievement_admin(text,jsonb),
  public.get_bom_achievement_showcase(uuid) from public,anon,authenticated,service_role;
grant execute on function public.bom_achievement_member(text,jsonb),public.bom_achievement_admin(text,jsonb) to authenticated;
grant execute on function public.get_bom_achievement_showcase(uuid) to anon, authenticated;

-- Keep scheduled work separate from existing catalogue and seasonal jobs.
-- Local test fixtures can invoke the same bounded worker without pg_cron.
do $$
begin
  if exists (select from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('bom-achievement-batch','* * * * *',
      'set statement_timeout = ''12s''; select bom_achievements.run_batch(12);');
  end if;
end;
$$;

commit;
