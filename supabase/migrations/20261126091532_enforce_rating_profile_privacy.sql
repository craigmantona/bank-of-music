begin;

create or replace function private.is_bom_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles profile
    where profile.id = (select auth.uid())
      and profile.is_admin is true
  );
$$;

revoke all on function private.is_bom_admin()
  from public, anon, authenticated, service_role;
grant usage on schema private to authenticated, service_role;
grant execute on function private.is_bom_admin()
  to authenticated, service_role;

-- Replace the accumulated duplicate/broad policies with a single auditable set.
-- Drop by inventory rather than by historical names so an unexpected/manual
-- permissive policy cannot survive this fail-closed transition.
do $$
declare
  existing_policy record;
begin
  for existing_policy in
    select policyname, tablename
    from pg_catalog.pg_policies
    where schemaname = 'public'
      and tablename in ('ratings', 'song_ratings', 'profiles')
  loop
    execute format(
      'drop policy %I on public.%I',
      existing_policy.policyname,
      existing_policy.tablename
    );
  end loop;
end;
$$;

create policy "Album rating owners and admins can read"
  on public.ratings for select to authenticated
  using (
    (select auth.uid()) = user_id
    or (select private.is_bom_admin())
  );
create policy "Album rating owners can insert"
  on public.ratings for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Album rating owners can update"
  on public.ratings for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Album rating owners and admins can delete"
  on public.ratings for delete to authenticated
  using (
    (select auth.uid()) = user_id
    or (select private.is_bom_admin())
  );

create policy "Song rating owners and admins can read"
  on public.song_ratings for select to authenticated
  using (
    (select auth.uid()) = user_id
    or (select private.is_bom_admin())
  );
create policy "Song rating owners can insert"
  on public.song_ratings for insert to authenticated
  with check ((select auth.uid()) = user_id);
create policy "Song rating owners can update"
  on public.song_ratings for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Song rating owners and admins can delete"
  on public.song_ratings for delete to authenticated
  using (
    (select auth.uid()) = user_id
    or (select private.is_bom_admin())
  );

create policy "Profile owners and admins can read private fields"
  on public.profiles for select to authenticated
  using (
    (select auth.uid()) = id
    or (select private.is_bom_admin())
  );
create policy "Profile owners can insert"
  on public.profiles for insert to authenticated
  with check ((select auth.uid()) = id);
create policy "Profile owners and admins can update settings"
  on public.profiles for update to authenticated
  using (
    (select auth.uid()) = id
    or (select private.is_bom_admin())
  )
  with check (
    (select auth.uid()) = id
    or (select private.is_bom_admin())
  );

-- Remove broad privileges (including TRUNCATE, REFERENCES and TRIGGER) before
-- granting only the operations used by owner and approved admin workflows.
revoke all privileges on table public.ratings
  from public, anon, authenticated;
revoke all privileges on table public.song_ratings
  from public, anon, authenticated;
revoke all privileges on table public.profiles
  from public, anon, authenticated;

grant select, delete on table public.ratings to authenticated;
grant insert (user_id, album_id, rating, album_title, artist_name)
  on table public.ratings to authenticated;
grant update (user_id, album_id, rating, album_title, artist_name)
  on table public.ratings to authenticated;

grant select, delete on table public.song_ratings to authenticated;
grant insert (user_id, song_id, canonical_song_id, rating)
  on table public.song_ratings to authenticated;
grant update (user_id, song_id, canonical_song_id, rating)
  on table public.song_ratings to authenticated;

grant select on table public.profiles to authenticated;
grant insert (id, handle, birth_year)
  on table public.profiles to authenticated;
grant update (handle, birth_year)
  on table public.profiles to authenticated;

revoke all privileges on sequence public.ratings_id_seq
  from public, anon, authenticated;
revoke all privileges on sequence public.song_ratings_id_seq
  from public, anon, authenticated;
revoke all privileges on sequence public.profiles_member_number_seq
  from public, anon, authenticated;
grant usage on sequence public.ratings_id_seq to authenticated;
grant usage on sequence public.song_ratings_id_seq to authenticated;
grant usage on sequence public.profiles_member_number_seq to authenticated;

grant all privileges on table public.ratings to service_role;
grant all privileges on table public.song_ratings to service_role;
grant all privileges on table public.profiles to service_role;
grant all privileges on sequence public.ratings_id_seq to service_role;
grant all privileges on sequence public.song_ratings_id_seq to service_role;
grant all privileges on sequence public.profiles_member_number_seq to service_role;

-- Reassert the allowlisted public contracts with SELECT-only privileges.
revoke all privileges on table public.community_album_rating_summaries
  from public, anon, authenticated;
revoke all privileges on table public.community_song_rating_summaries
  from public, anon, authenticated;
revoke all privileges on table public.community_historical_chart_rating_summaries
  from public, anon, authenticated;
revoke all privileges on table public.public_member_profiles
  from public, anon, authenticated;
revoke all privileges on table public.album_rating_charts
  from public, anon, authenticated;
revoke all privileges on table public.song_rating_charts
  from public, anon, authenticated;
revoke all privileges on table public.discover_album_catalogue
  from public, anon, authenticated;
revoke all privileges on table public.my_song_ratings
  from public, anon, authenticated;
revoke all privileges on table public.my_historical_chart_entry_ratings
  from public, anon, authenticated;

grant select on table public.community_album_rating_summaries
  to anon, authenticated;
grant select on table public.community_song_rating_summaries
  to anon, authenticated;
grant select on table public.community_historical_chart_rating_summaries
  to anon, authenticated;
grant select on table public.public_member_profiles
  to anon, authenticated;
grant select on table public.album_rating_charts
  to anon, authenticated;
grant select on table public.song_rating_charts
  to anon, authenticated;
grant select on table public.discover_album_catalogue
  to anon, authenticated;
grant select on table public.my_song_ratings to authenticated;
grant select on table public.my_historical_chart_entry_ratings
  to authenticated;

grant select on table public.community_album_rating_summaries,
  public.community_song_rating_summaries,
  public.community_historical_chart_rating_summaries,
  public.public_member_profiles,
  public.album_rating_charts,
  public.song_rating_charts,
  public.discover_album_catalogue,
  public.my_song_ratings,
  public.my_historical_chart_entry_ratings
to service_role;

-- Only the validated setter and bounded public-profile helper remain callable
-- through private. The obsolete raw historical summary definer is not exposed.
revoke all on function private.get_historical_chart_entry_rating_summaries(bigint[])
  from public, anon, authenticated;
revoke all on function private.set_historical_chart_entry_rating(bigint, smallint)
  from public, anon, authenticated;
grant execute on function private.set_historical_chart_entry_rating(bigint, smallint)
  to authenticated;
-- Emergency containment revoked the public invoker as well as its helper.
-- Restore only the signed-in path to the existing owner-scoped setter.
revoke all on function public.set_historical_chart_entry_rating(bigint, smallint)
  from public, anon, authenticated, service_role;
grant execute on function public.set_historical_chart_entry_rating(bigint, smallint)
  to authenticated;
grant execute on function private.get_public_profile_top_albums(uuid)
  to anon, authenticated, service_role;
revoke all on function public.set_public_top_albums_sharing(boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.set_public_top_albums_sharing(boolean)
  to authenticated;

-- Platform-owned objects must stay outside the exposed application schema.
-- Fail closed if an extension or internal administrative object has been put
-- in public, where its owner-specific defaults are outside this migration's
-- control.
do $$
begin
  if exists (
    select 1
    from pg_catalog.pg_extension extension_row
    where extension_row.extnamespace = 'public'::regnamespace
  ) then
    raise exception 'Extensions must not be installed in the public schema';
  end if;

  if pg_catalog.to_regrole('supabase_admin') is not null and (
    exists (
      select 1
      from pg_catalog.pg_class relation_row
      where relation_row.relnamespace = 'public'::regnamespace
        and relation_row.relowner = pg_catalog.to_regrole('supabase_admin')
        and relation_row.relkind in ('r', 'p', 'v', 'm', 'f', 'S')
    )
    or exists (
      select 1
      from pg_catalog.pg_proc function_row
      where function_row.pronamespace = 'public'::regnamespace
        and function_row.proowner = pg_catalog.to_regrole('supabase_admin')
    )
  ) then
    raise exception 'Platform-owned objects must not exist in the public schema';
  end if;
end;
$$;

-- Stop future objects from inheriting the legacy blanket Data API privileges.
alter default privileges for role postgres in schema public
  revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public
  revoke all on functions from anon, authenticated;
alter default privileges for role postgres
  revoke execute on functions from public;

comment on table public.public_member_profiles is
  'Persisted allowlist of profile fields intended for public member pages.';
comment on table public.community_album_rating_summaries is
  'Privacy-safe community album statistics: three-member minimum, half-point average and banded count.';
comment on table public.community_song_rating_summaries is
  'Privacy-safe canonical-or-legacy song statistics with one contribution per member.';

commit;
