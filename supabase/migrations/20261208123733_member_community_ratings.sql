begin;

-- Move the maintained summaries behind the Data API boundary. The public
-- views keep the existing result shapes and never return the eligibility flag.
-- Stop writes while seeding two-account cohorts and changing trigger targets.
lock table public.ratings, public.song_ratings,
  public.historical_chart_entry_ratings, public.songs
  in share row exclusive mode;

create function private.can_read_member_community_ratings()
returns boolean
language sql
stable
security invoker
set search_path = ''
as $$
  -- The versioned interface is opt-in. Retained tabs and other legacy
  -- clients omit this header, even when they have a member token.
  select (nullif(current_setting('request.headers', true), '')::jsonb
      ->> 'x-bom-community-ratings') = '2'
    and current_user = 'authenticated'
    and (select auth.uid()) is not null
    and ((select auth.jwt()) ->> 'is_anonymous') is distinct from 'true';
$$;

revoke all on function private.can_read_member_community_ratings() from public;
grant execute on function private.can_read_member_community_ratings()
  to anon, authenticated, service_role;

alter table public.community_album_rating_summaries set schema private;
alter table private.community_album_rating_summaries
  add column guest_eligible boolean not null default true;
drop policy "Thresholded album summaries are readable" on private.community_album_rating_summaries;
create policy "Community summaries respect the audience threshold"
  on private.community_album_rating_summaries
  for select to anon, authenticated
  using (guest_eligible or (select private.can_read_member_community_ratings()));

create view public.community_album_rating_summaries
with (security_invoker = true, security_barrier = true)
as
select album_id,
  rounded_average,
  case when rating_count_band = '3–5'
    and (select private.can_read_member_community_ratings()) then '2–5'
    else rating_count_band end as rating_count_band
from private.community_album_rating_summaries
-- Apply the guest threshold even when a maintenance or game definer bypasses RLS.
where guest_eligible or (select private.can_read_member_community_ratings());

revoke all on public.community_album_rating_summaries from public, anon, authenticated, service_role;
grant select on public.community_album_rating_summaries to anon, authenticated, service_role;

alter table public.community_song_rating_summaries set schema private;
alter table private.community_song_rating_summaries
  add column guest_eligible boolean not null default true;
drop policy "Thresholded song summaries are readable" on private.community_song_rating_summaries;
create policy "Community summaries respect the audience threshold"
  on private.community_song_rating_summaries
  for select to anon, authenticated
  using (guest_eligible or (select private.can_read_member_community_ratings()));

create view public.community_song_rating_summaries
with (security_invoker = true, security_barrier = true)
as
select rating_key, canonical_song_id, song_id,
  rounded_average,
  case when rating_count_band = '3–5'
    and (select private.can_read_member_community_ratings()) then '2–5'
    else rating_count_band end as rating_count_band
from private.community_song_rating_summaries
-- Apply the guest threshold even when a maintenance or game definer bypasses RLS.
where guest_eligible or (select private.can_read_member_community_ratings());

revoke all on public.community_song_rating_summaries from public, anon, authenticated, service_role;
grant select on public.community_song_rating_summaries to anon, authenticated, service_role;

alter table public.community_historical_chart_rating_summaries set schema private;
alter table private.community_historical_chart_rating_summaries
  add column guest_eligible boolean not null default true;
drop policy "Thresholded historical summaries are readable" on private.community_historical_chart_rating_summaries;
create policy "Community summaries respect the audience threshold"
  on private.community_historical_chart_rating_summaries
  for select to anon, authenticated
  using (guest_eligible or (select private.can_read_member_community_ratings()));

create view public.community_historical_chart_rating_summaries
with (security_invoker = true, security_barrier = true)
as
select chart_entry_id,
  rounded_average,
  case when rating_count_band = '3–5'
    and (select private.can_read_member_community_ratings()) then '2–5'
    else rating_count_band end as rating_count_band
from private.community_historical_chart_rating_summaries
-- Apply the guest threshold even when a maintenance or game definer bypasses RLS.
where guest_eligible or (select private.can_read_member_community_ratings());

revoke all on public.community_historical_chart_rating_summaries from public, anon, authenticated, service_role;
grant select on public.community_historical_chart_rating_summaries to anon, authenticated, service_role;

-- Resolve existing dependent views through the new audience-filtered views.
create or replace view public.album_rating_charts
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

create or replace view public.song_rating_charts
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

create or replace view public.discover_album_catalogue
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

  insert into private.community_album_rating_summaries (
    album_id, rounded_average, rating_count_band, guest_eligible
  )
  select
    p_album_id,
    round(avg(effective.rating)::numeric * 2) / 2,
    case
      when count(*) <= 5 then '3–5'
      when count(*) <= 10 then '6–10'
      else '11+'
    end,
    count(*) >= 3
  from (
    select distinct on (rating_row.user_id) rating_row.rating
    from public.ratings rating_row
    where rating_row.album_id = p_album_id
    order by rating_row.user_id, rating_row.created_at desc, rating_row.id desc
  ) effective
  having count(*) >= 2
  on conflict (album_id) do update set
    rounded_average = excluded.rounded_average,
    rating_count_band = excluded.rating_count_band,
    guest_eligible = excluded.guest_eligible;

  if not found then
    delete from private.community_album_rating_summaries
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

  insert into private.community_song_rating_summaries (
    rating_key, canonical_song_id, song_id,
    rounded_average, rating_count_band, guest_eligible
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
    end,
    count(*) >= 3
  from effective
  having count(*) >= 2
  on conflict (rating_key) do update set
    canonical_song_id = excluded.canonical_song_id,
    song_id = excluded.song_id,
    rounded_average = excluded.rounded_average,
    rating_count_band = excluded.rating_count_band,
    guest_eligible = excluded.guest_eligible;

  if not found then
    delete from private.community_song_rating_summaries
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

  insert into private.community_historical_chart_rating_summaries (
    chart_entry_id, rounded_average, rating_count_band, guest_eligible
  )
  select
    p_chart_entry_id,
    round(avg(rating_row.rating)::numeric * 2) / 2,
    case
      when count(distinct rating_row.user_id) <= 5 then '3–5'
      when count(distinct rating_row.user_id) <= 10 then '6–10'
      else '11+'
    end,
    count(distinct rating_row.user_id) >= 3
  from public.historical_chart_entry_ratings rating_row
  where rating_row.chart_entry_id = p_chart_entry_id
  having count(distinct rating_row.user_id) >= 2
  on conflict (chart_entry_id) do update set
    rounded_average = excluded.rounded_average,
    rating_count_band = excluded.rating_count_band,
    guest_eligible = excluded.guest_eligible;

  if not found then
    delete from private.community_historical_chart_rating_summaries
    where chart_entry_id = p_chart_entry_id;
  end if;
end;
$$;

-- Existing guest-visible rows are already seeded. Only add two-account cohorts.
insert into private.community_album_rating_summaries (
  album_id, rounded_average, rating_count_band, guest_eligible
)
select
  effective.album_id,
  round(avg(effective.rating)::numeric * 2) / 2,
  '3–5',
  false
from (
  select distinct on (rating_row.album_id, rating_row.user_id)
    rating_row.album_id, rating_row.user_id, rating_row.rating
  from public.ratings rating_row
  where rating_row.album_id is not null
  order by rating_row.album_id, rating_row.user_id,
    rating_row.created_at desc, rating_row.id desc
) effective
group by effective.album_id
having count(*) = 2;

insert into private.community_song_rating_summaries (
  rating_key, canonical_song_id, song_id,
  rounded_average, rating_count_band, guest_eligible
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
  '3–5',
  false
from effective
where effective.canonical_song_id is not null or effective.song_id is not null
group by effective.canonical_song_id, effective.song_id
having count(*) = 2;

insert into private.community_historical_chart_rating_summaries (
  chart_entry_id, rounded_average, rating_count_band, guest_eligible
)
select
  rating_row.chart_entry_id,
  round(avg(rating_row.rating)::numeric * 2) / 2,
  '3–5',
  false
from public.historical_chart_entry_ratings rating_row
group by rating_row.chart_entry_id
having count(distinct rating_row.user_id) = 2;

-- Quick Rate uses the published band floor for its existing ranking.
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
        when '2–5' then 2 when '3–5' then 3 when '6–10' then 6 else 11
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
            when '11+' then 3 when '6–10' then 2 when '3–5' then 1 when '2–5' then 1 else 0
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

commit;
