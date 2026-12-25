import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const { PGlite } = createRequire(import.meta.url)("@electric-sql/pglite");
const migration = readFileSync(new URL("../migrations/20261217110821_my_music_dna.sql", import.meta.url), "utf8");
const a = "10000000-0000-4000-8000-000000000001";
const b = "10000000-0000-4000-8000-000000000002";
const admin = "10000000-0000-4000-8000-000000000003";
const recording = "20000000-0000-4000-8000-000000000001";
const chartRecording = "20000000-0000-4000-8000-000000000002";

async function setup(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
    create schema auth;
    grant usage on schema auth to authenticated, anon, service_role;
    create function auth.jwt() returns jsonb language sql stable as
      $$ select nullif(current_setting('request.jwt.claims',true),'')::jsonb $$;
    create function auth.uid() returns uuid language sql stable as
      $$ select (auth.jwt() ->> 'sub')::uuid $$;

    create table public.ratings (
      id bigint primary key, user_id uuid, album_id bigint, rating numeric, created_at timestamptz,
      album_title text, artist_name text
    );
    create table public.song_ratings (
      id bigint primary key, user_id uuid, song_id bigint, canonical_song_id uuid, rating numeric, created_at timestamptz
    );
    create table public.historical_chart_entry_ratings (
      id bigint primary key, user_id uuid, chart_entry_id bigint, rating smallint, created_at timestamptz
    );
    create table public.albums (
      id bigint primary key, title text, artist text, original_release_date date,
      canonical_release_date date, release_date date, is_deleted boolean
    );
    create table public.songs (
      id bigint primary key, title text, artist text, album_id bigint, canonical_song_id uuid, is_deleted boolean
    );
    create table public.canonical_recordings (id uuid primary key, title text, artist text, source_metadata jsonb);
    create table public.artist_catalog (artist_name text, musicbrainz_artist_id uuid);
    create table public.quick_rate_collection_tracks (
      id bigint primary key, title text, artist text, match_status text, first_number_one_date date, chart_year integer
    );
    grant select on all tables in schema public to authenticated;
    alter table public.ratings enable row level security;
    alter table public.song_ratings enable row level security;
    alter table public.historical_chart_entry_ratings enable row level security;
    create policy album_owner_or_admin on public.ratings for select to authenticated
      using (user_id = auth.uid() or auth.uid() = '${admin}');
    create policy song_owner_or_admin on public.song_ratings for select to authenticated
      using (user_id = auth.uid() or auth.uid() = '${admin}');
    create policy provisional_owner on public.historical_chart_entry_ratings for select to authenticated
      using (user_id = auth.uid());

    insert into public.albums values
      (11,'Original album','Artist A','1979-12-01','1982-01-01','2001-01-01',false),
      (12,'Compilation','Various Artists',null,null,'1960-01-01',false),
      (13,'Another edition','Artist A',null,null,'1982-01-01',false),
      (14,'Own album','Artist B',null,'2003-04-01','2004-04-01',false),
      (15,'Hidden album','Artist A',null,null,'1955-01-01',true);
    insert into public.canonical_recordings values
      ('${recording}','Canonical track','Artist A','{}'),
      ('${chartRecording}','Chart-only track','Artist A','{"first_number_one_date":"1964-02-15"}');
    insert into public.artist_catalog values
      ('Artist A','20000000-0000-4000-8000-000000000010'),
      ('artist b','20000000-0000-4000-8000-000000000011'),
      ('Artist B','20000000-0000-4000-8000-000000000012');
    insert into public.songs values
      (21,'Track occurrence','Artist A',11,'${recording}',false),
      (22,'Same recording','Various Artists',12,'${recording}',false),
      (23,'Hidden track','Artist A',15,'${recording}',true),
      (24,'No date','Artist A',null,null,false),
      (25,'Same recording again','Artist A',13,'${recording}',false);
    insert into public.quick_rate_collection_tracks values
      (31,'Provisional','Artist A','unresolved','1989-01-07',1989),
      (32,'Reconciled','Artist A','direct_mbid','1990-01-06',1990);
    insert into public.ratings values
      (1,'${a}',11,0,'2024-12-31 23:30+00',null,null),
      (2,'${b}',14,8,'2025-01-01',null,null),
      (3,'${admin}',14,7,'2025-01-01',null,null),
      (4,'${a}',15,9,'2025-01-01','Archived album credit','Artist A'),
      (5,'${a}',null,6,'2025-02-01','Unlinked old rating','Artist Old');
    insert into public.song_ratings values
      (1,'${a}',21,null,9,'2024-01-01'),
      (2,'${a}',null,'${recording}',10,'2025-01-01'),
      (3,'${b}',21,null,1,'2025-01-01'),
      (4,'${a}',24,null,0.5,'2025-01-01'),
      (5,'${a}',null,'${chartRecording}',8,'2025-01-01');
    insert into public.historical_chart_entry_ratings values
      (1,'${a}',31,0,'2025-01-01'),
      (2,'${a}',32,10,'2025-01-01'),
      (3,'${b}',31,2,'2025-01-01');
  `);
  await db.exec(migration);
  return db;
}

async function signIn(db, user, { role = "authenticated", anonymous = false } = {}) {
  await db.exec(`reset role; set role ${role};`);
  await db.query("select set_config('request.jwt.claims', $1, false)", [
    JSON.stringify({ sub: user, role, is_anonymous: anonymous })
  ]);
}

function read(db, ...params) {
  const sql = params.length
    ? "select * from public.get_my_music_dna_ratings($1::smallint, $2::bigint, $3)"
    : "select * from public.get_my_music_dna_ratings()";
  return db.query(sql, params).then(({ rows }) => rows);
}

test("DNA is invoker-only and returns solely the caller's ratings, including for admins", async (t) => {
  const db = await setup(t);
  const { rows: [functionInfo] } = await db.query(
    "select prosecdef, provolatile from pg_proc where oid = 'public.get_my_music_dna_ratings(smallint,bigint,integer)'::regprocedure");
  assert.deepEqual(functionInfo, { prosecdef: false, provolatile: "s" });
  await signIn(db, null, { role: "anon" });
  await assert.rejects(read(db), /permission denied/);
  await signIn(db, a, { role: "service_role" });
  await assert.rejects(read(db), /permission denied/);
  await signIn(db, a, { anonymous: true });
  assert.deepEqual(await read(db), []);
  await signIn(db, null);
  assert.deepEqual(await read(db), []);

  await signIn(db, a);
  const first = await read(db);
  assert.deepEqual(first.map((row) => row.score), ["0", "9", "6", "9", "10", "0.5", "8", "0"]);
  assert.deepEqual(Object.keys(first[0]).sort(), [
    "album_ids", "artist", "artist_id", "canonical_id", "canonical_rating", "first_rated_at", "item_id",
    "kind", "rating_id", "release_year", "score", "title", "year_source"
  ]);
  await signIn(db, b);
  assert.deepEqual((await read(db)).map((row) => row.score), ["8", "1", "2"]);
  await signIn(db, admin);
  assert((await db.query("select count(*)::integer as count from public.ratings")).rows[0].count > 1);
  assert.deepEqual((await read(db)).map((row) => row.score), ["7"]);
  await assert.rejects(db.query("select * from public.get_my_music_dna_ratings(p_user_id => $1::uuid)", [a]),
    /function.*does not exist/);
});

test("release dates, canonical and chart context are explicit, and pagination is stable and bounded", async (t) => {
  const db = await setup(t);
  await db.exec(`insert into public.ratings
    select i, '${a}', i + 1000, 3, '2025-01-01', 'Synthetic ' || i, null from generate_series(100, 300) as i`);
  await signIn(db, a);
  const first = await read(db, 0, "0", 10000);
  assert.equal(first.length, 200);
  assert.equal(first[0].release_year, 1979);
  assert.equal(first[0].artist_id, "20000000-0000-4000-8000-000000000010");
  assert.deepEqual([first[1].title, first[1].release_year], ["Archived album credit", null]);
  assert.deepEqual([first[2].title, first[2].item_id], ["Unlinked old rating", null]);

  const last = first.at(-1);
  const second = await read(db, last.kind, last.rating_id, 200);
  assert.equal(first.length + second.length, 209);
  assert(!second.some((row) => row.kind === last.kind && row.rating_id === last.rating_id));
  const tracks = second.filter((row) => row.kind === 2);
  assert.deepEqual(tracks.map((row) => [row.title, row.release_year, row.year_source]), [
    ["Canonical track", 1979, "track-album-release"],
    ["Canonical track", 1979, "track-album-release"],
    ["No date", null, null],
    ["Chart-only track", 1964, "chart-date"]
  ]);
  assert.deepEqual(tracks[1].album_ids, ["11", "12", "13"]);
  assert.equal(tracks[0].canonical_rating, false);
  assert.equal(tracks[1].canonical_rating, true);
  assert.equal(second.at(-1).title, "Provisional");
  assert.equal(second.at(-1).release_year, 1989);
  assert.equal(second.at(-1).year_source, "chart-date");
  assert.equal((await read(db, 3, second.at(-1).rating_id, 200)).length, 0);
  assert.equal((await read(db, 0, "0", -1)).length, 1);

  await signIn(db, b);
  assert.equal((await read(db))[0].artist_id, null);
});
