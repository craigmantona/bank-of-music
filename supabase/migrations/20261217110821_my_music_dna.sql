begin;

create function public.get_my_music_dna_ratings(
  p_after_kind smallint default 0,
  p_after_id bigint default 0,
  p_limit integer default 200
)
returns table (
  kind smallint,
  rating_id text,
  score numeric,
  first_rated_at timestamptz,
  canonical_id uuid,
  canonical_rating boolean,
  item_id text,
  title text,
  artist text,
  artist_id text,
  album_ids text[],
  release_year integer,
  year_source text
)
language sql
stable
security invoker
set search_path = ''
as $$
  with member as materialized (
    select auth.uid() as id
    where auth.uid() is not null
      and coalesce(auth.jwt() ->> 'is_anonymous', 'false') = 'false'
  ),
  page as materialized (
    select pending.*
    from (
      select 1::smallint as kind, r.id as rating_id, r.rating as score,
        r.created_at as first_rated_at, r.album_id as item_id,
        null::uuid as saved_canonical_id, r.album_title as saved_title,
        r.artist_name as saved_artist
      from member join public.ratings r on r.user_id = member.id
      where (1::smallint, r.id) > (p_after_kind, p_after_id)
      union all
      select 2::smallint, r.id, r.rating, r.created_at, r.song_id,
        r.canonical_song_id, null::text, null::text
      from member join public.song_ratings r on r.user_id = member.id
      where (2::smallint, r.id) > (p_after_kind, p_after_id)
      union all
      select 3::smallint, r.id, r.rating::numeric, r.created_at, r.chart_entry_id,
        null::uuid, null::text, null::text
      from member join public.historical_chart_entry_ratings r on r.user_id = member.id
      join public.quick_rate_collection_tracks entry on entry.id = r.chart_entry_id
        and entry.match_status = 'unresolved'
      where (3::smallint, r.id) > (p_after_kind, p_after_id)
    ) pending
    where pending.score between 0 and 10
    order by pending.kind, pending.rating_id
    limit greatest(1, least(coalesce(p_limit, 200), 200))
  ),
  enriched as (
    select page.*,
      coalesce(page.saved_canonical_id, rated_track.canonical_song_id) as canonical_id,
      coalesce(album.title, recording.title,
        case when rated_track.is_deleted is not true then rated_track.title end, chart.title, page.saved_title) as display_title,
      coalesce(album.artist, recording.artist,
        case when rated_track.is_deleted is not true then rated_track.artist end, chart.artist, page.saved_artist) as display_artist,
      case page.kind
        when 1 then case when album.id is not null then array[album.id::text] end
        when 2 then track_albums.ids
      end as related_albums,
      case
        when album.id is not null then extract(year from coalesce(
          album.original_release_date, album.canonical_release_date, album.release_date
        ))::integer
        when track_albums.first_album_date is not null then extract(year from track_albums.first_album_date)::integer
        when chart.first_number_one_date is not null then extract(year from chart.first_number_one_date)::integer
        when chart.chart_year is not null then chart.chart_year::integer
        when (recording.source_metadata ->> 'first_number_one_date') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          then left(recording.source_metadata ->> 'first_number_one_date', 4)::integer
      end as release_year,
      case
        when coalesce(album.original_release_date, album.canonical_release_date, album.release_date) is not null
          then 'album-release'
        when track_albums.first_album_date is not null then 'track-album-release'
        when chart.id is not null or (recording.source_metadata ->> 'first_number_one_date') ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
          then 'chart-date'
      end as year_source
    from page
    left join public.albums album on page.kind = 1 and album.id = page.item_id
      and album.is_deleted is not true
    left join public.songs rated_track on page.kind = 2 and rated_track.id = page.item_id
    left join public.canonical_recordings recording
      on recording.id = coalesce(page.saved_canonical_id, rated_track.canonical_song_id)
    left join public.quick_rate_collection_tracks chart on page.kind = 3 and chart.id = page.item_id
    left join lateral (
      select array_agg(distinct occurrence_album.id::text) as ids,
        coalesce(
          min(dated.release_date) filter (where lower(btrim(occurrence_album.artist)) <> 'various artists'
            and occurrence_album.original_release_date is not null),
          min(dated.release_date) filter (where lower(btrim(occurrence_album.artist)) <> 'various artists'),
          min(dated.release_date)
        ) as first_album_date
      from (
        select song.album_id
        from public.songs song
        where song.canonical_song_id = recording.id and song.is_deleted is not true
        union
        select rated_track.album_id where rated_track.is_deleted is not true
      ) occurrence
      join public.albums occurrence_album on occurrence_album.id = occurrence.album_id
        and occurrence_album.is_deleted is not true
      cross join lateral (values (coalesce(occurrence_album.original_release_date,
        occurrence_album.canonical_release_date, occurrence_album.release_date))) dated(release_date)
    ) track_albums on page.kind = 2
  )
  select enriched.kind, enriched.rating_id::text, enriched.score, enriched.first_rated_at,
    enriched.canonical_id, enriched.saved_canonical_id is not null, enriched.item_id::text,
    enriched.display_title, enriched.display_artist, credit.mbid,
    coalesce(enriched.related_albums, '{}'::text[]), enriched.release_year, enriched.year_source
  from enriched
  left join lateral (
    select min(artist_catalog.musicbrainz_artist_id::text) as mbid
    from public.artist_catalog
    where lower(btrim(artist_catalog.artist_name)) = lower(btrim(enriched.display_artist))
    having count(distinct artist_catalog.musicbrainz_artist_id) = 1
  ) credit on true
  order by enriched.kind, enriched.rating_id;
$$;

revoke all on function public.get_my_music_dna_ratings(smallint, bigint, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.get_my_music_dna_ratings(smallint, bigint, integer)
  to authenticated;

commit;
