-- Synthetic source contract matching the columns and keys used by the engine.
create role anon;
create role authenticated;
create role service_role bypassrls;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;

create schema auth;
create schema private;
create schema extensions;
create extension pgcrypto with schema extensions;
grant usage on schema auth to authenticated,anon;
create function auth.uid() returns uuid language sql stable as $$
  select (nullif(current_setting('request.jwt.claims',true),'')::jsonb->>'sub')::uuid
$$;
create table auth.users (id uuid primary key, created_at timestamptz not null default now(), is_anonymous boolean default false);
create table public.profiles (id uuid primary key references auth.users on delete cascade, is_admin boolean default false,
  is_founding_member boolean default false, public_top_albums_enabled boolean default false);
create function private.is_bom_admin() returns boolean language sql stable as $$
  select exists (select from public.profiles where id = (select auth.uid()) and is_admin)
$$;
create table public.albums (
  id bigint primary key, artist text not null, release_date date, original_release_date date, is_deleted boolean default false,
  musicbrainz_release_id text, musicbrainz_release_group_id text, created_at timestamptz default now(),
  external_source text, external_id text, title text not null default 'Fixture album', unique (external_source,external_id));
create table public.canonical_recordings (id uuid primary key, artist text not null);
create table public.songs (id bigint primary key, canonical_song_id uuid,
  artist text not null, album_id bigint references public.albums, is_deleted boolean default false);
create index fixture_album_songs on public.songs(album_id);
create index fixture_canonical_songs on public.songs(canonical_song_id);
create table public.ratings (user_id uuid not null, album_id bigint references public.albums,
  rating numeric not null, created_at timestamptz not null, artist_name text, album_title text, unique (user_id,album_id));
create table public.song_ratings (id bigint generated always as identity primary key, user_id uuid not null,
  song_id bigint references public.songs, canonical_song_id uuid, rating numeric not null, created_at timestamptz default now(),
  unique(user_id,song_id), unique(user_id,canonical_song_id));
create table public.album_reviews (user_id uuid not null, album_id bigint not null references public.albums,
  review_text text not null, created_at timestamptz default now(), updated_at timestamptz default now(), primary key (user_id,album_id));
create table public.historical_chart_entry_ratings (user_id uuid not null, chart_entry_id bigint not null,
  created_at timestamptz not null, primary key (user_id,chart_entry_id));
create table public.quick_rate_collection_tracks (id bigint primary key, collection_key text not null,
  song_id bigint, canonical_song_id uuid, musicbrainz_recording_id text, wikidata_qid text, first_number_one_date date);
create index fixture_chart_canonical on public.quick_rate_collection_tracks(canonical_song_id);
create index fixture_chart_song on public.quick_rate_collection_tracks(song_id);
create table public.bom_daily_challenge_attempts (user_id uuid not null, challenge_date date not null, mode text not null,
  answered_count smallint not null, correct_answers smallint not null, completed_at timestamptz,
  primary key (user_id,challenge_date,mode));
create table public.remote_album_import_attempts (id bigint primary key, user_id uuid, release_id uuid, release_group_id uuid,
  attempted_at timestamptz not null, completed_at timestamptz, outcome text not null);
create index fixture_import_user on public.remote_album_import_attempts(user_id);
create table public.feature_settings (feature_key text primary key, state text not null);
create table public.christmas_number_one_years (year smallint primary key, voting_approved_at timestamptz,
  contribution_snapshot jsonb, result_snapshot jsonb);
create table public.christmas_number_one_votes (year smallint, user_id uuid, canonical_recording_id uuid,
  created_at timestamptz not null, primary key (year,user_id));
create function private.christmas_number_one_schedule(p_year smallint) returns jsonb
language sql immutable as $$
  select jsonb_build_object(
    'opensAt', make_timestamptz(p_year, 12, 1, 0, 0, 0, 'Europe/London'),
    'closesAt', make_timestamptz(p_year, 12, 21, 0, 0, 0, 'Europe/London'))
$$;
alter table public.christmas_number_one_votes enable row level security;
alter table public.christmas_number_one_years enable row level security;
revoke all on public.christmas_number_one_votes, public.christmas_number_one_years from public, anon, authenticated;
