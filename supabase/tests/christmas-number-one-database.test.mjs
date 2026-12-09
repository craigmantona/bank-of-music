import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { after, before, test } from "node:test";

const require = createRequire(process.env.CATALOGUE_TEST_PACKAGE || import.meta.url);
const { PGlite } = require("@electric-sql/pglite");
const migration = readFileSync(new URL("../migrations/20261119120000_bom_christmas_number_one.sql", import.meta.url), "utf8");
const manifest = JSON.parse(readFileSync(new URL("../../christmas-100.json", import.meta.url), "utf8"));

const ADMIN = "11111111-1111-4111-8111-111111111111";
const MEMBER = "22222222-2222-4222-8222-222222222222";
const MEMBER_2 = "33333333-3333-4333-8333-333333333333";
const MEMBER_3 = "44444444-4444-4444-8444-444444444444";
const MEMBER_4 = "55555555-5555-4555-8555-555555555555";
const NO_PROFILE = "66666666-6666-4666-8666-666666666666";
const MEMBER_5 = "77777777-7777-4777-8777-777777777777";
const MEMBER_6 = "88888888-8888-4888-8888-888888888888";
let db;
let candidates;

async function asUser(userId, sql, values = []) {
  await db.exec(`set role authenticated; set "request.jwt.claim.sub"='${userId}'`);
  try { return await db.query(sql, values); }
  finally { await db.exec('reset role; reset "request.jwt.claim.sub"'); }
}

async function clock(value) {
  await db.exec(`create or replace function private.christmas_number_one_now()
    returns timestamptz language sql stable set search_path=''
    as $$ select '${value}'::timestamptz $$`);
}

async function adminAction(year, action, winner = null, note = null) {
  return asUser(ADMIN, "select public.admin_set_bom_christmas_number_one_year($1,$2,$3::uuid,$4) result", [year, action, winner, note]);
}

async function vote(userId, year, candidateId) {
  return asUser(userId, "select public.cast_bom_christmas_number_one_vote($1,$2::uuid) result", [year, candidateId]);
}

before(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create function auth.uid() returns uuid language sql stable
      as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
    create table public.profiles(id uuid primary key, is_admin boolean not null default false);
    insert into public.profiles(id,is_admin) values
      ('${ADMIN}',true),('${MEMBER}',false),('${MEMBER_2}',false),('${MEMBER_3}',false),('${MEMBER_4}',false),
      ('${MEMBER_5}',false),('${MEMBER_6}',false);
    create table public.canonical_recordings(
      id uuid primary key default gen_random_uuid(), title text not null, artist text not null,
      musicbrainz_recording_id text, preferred_spotify_track_id text, source_metadata jsonb not null default '{}'::jsonb
    );
    grant usage on schema public to anon,authenticated,service_role;
    grant select on public.profiles to authenticated;
  `);
  for (const track of manifest.tracks) {
    await db.query(`insert into public.canonical_recordings(title,artist,musicbrainz_recording_id,preferred_spotify_track_id,source_metadata)
      values($1,$2,$3,$4,$5::jsonb)`, [track.title, track.artist, track.musicbrainzRecordingId, track.spotifyId || null, JSON.stringify({ seed: "christmas_special_verified_import" })]);
  }
  await db.exec(migration);
  candidates = (await db.query("select canonical_recording_id::text id from public.christmas_number_one_candidates order by sort_order")).rows.map(row => row.id);
});

after(async () => db.close());

test("the migration captures exactly the curated 100 and exposes no direct vote data", async () => {
  assert.equal(candidates.length, 100);
  const privileges = (await db.query(`select
    has_table_privilege('anon','christmas_number_one_votes','select') anon_votes,
    has_table_privilege('authenticated','christmas_number_one_votes','select') member_votes,
    has_table_privilege('authenticated','christmas_number_one_preview_votes','select') member_preview,
    has_table_privilege('authenticated','christmas_number_one_preview_tie_resolutions','select') member_preview_ties,
    has_function_privilege('authenticated','cast_bom_christmas_number_one_vote(smallint,uuid)','execute') official_rpc,
    has_function_privilege('authenticated','cast_bom_admin_christmas_number_one_preview_vote(smallint,uuid)','execute') preview_rpc,
    has_function_privilege('authenticated','resolve_bom_admin_christmas_number_one_preview_tie(smallint,uuid,text)','execute') preview_tie_rpc,
    has_function_privilege('anon','resolve_bom_admin_christmas_number_one_preview_tie(smallint,uuid,text)','execute') anon_preview_tie_rpc`)).rows[0];
  assert.deepEqual(privileges, {
    anon_votes: false, member_votes: false, member_preview: false, member_preview_ties: false,
    official_rpc: false, preview_rpc: true, preview_tie_rpc: true, anon_preview_tie_rpc: false
  });
});

test("admin preview writes are admin-only, changeable and isolated from official votes", async () => {
  await assert.rejects(asUser(MEMBER, "select public.get_bom_admin_christmas_number_one_preview(2026::smallint)"), /administrator access/i);
  await asUser(ADMIN, "select public.cast_bom_admin_christmas_number_one_preview_vote(2026::smallint,$1::uuid)", [candidates[0]]);
  await asUser(ADMIN, "select public.cast_bom_admin_christmas_number_one_preview_vote(2026::smallint,$1::uuid)", [candidates[1]]);
  assert.equal((await db.query("select count(*)::int count from christmas_number_one_preview_votes where year=2026")).rows[0].count, 1);
  assert.equal((await db.query("select canonical_recording_id::text id from christmas_number_one_preview_votes where year=2026")).rows[0].id, candidates[1]);
  assert.equal((await db.query("select count(*)::int count from christmas_number_one_votes")).rows[0].count, 0);
});

test("preview tie resolution is documented, admin-only and isolated from official state", async () => {
  await assert.rejects(asUser(MEMBER, `select public.resolve_bom_admin_christmas_number_one_preview_tie(
    2026::smallint,$1::uuid,'A sufficiently long preview-only tie resolution note.')`, [candidates[0]]), /administrator access/i);
  const tied = (await asUser(ADMIN, "select public.get_bom_admin_christmas_number_one_results(2026::smallint,true,'tie') result")).rows[0].result;
  assert.equal(tied.publicationBlocked, true);
  assert.equal(tied.leaderTie.length, 2);
  await assert.rejects(asUser(ADMIN, `select public.resolve_bom_admin_christmas_number_one_preview_tie(
    2026::smallint,$1::uuid,'too short')`, [candidates[0]]), /at least 20 characters/i);
  await assert.rejects(asUser(ADMIN, `select public.resolve_bom_admin_christmas_number_one_preview_tie(
    2026::smallint,$1::uuid,'A long note for a song that is not a simulated leader.')`, [candidates[2]]), /tied first-place songs/i);
  const resolution = (await asUser(ADMIN, `select public.resolve_bom_admin_christmas_number_one_preview_tie(
    2026::smallint,$1::uuid,'Preview editorial decision documented for safe testing only.') result`, [candidates[0]])).rows[0].result;
  assert.equal(resolution.officialVotesAffected, false);
  assert.equal(resolution.officialApprovalsAffected, false);
  const resolved = (await asUser(ADMIN, "select public.get_bom_admin_christmas_number_one_results(2026::smallint,true,'tie') result")).rows[0].result;
  assert.equal(resolved.publicationBlocked, false);
  assert.equal(resolved.winner.id, candidates[0]);
  assert.equal(resolved.winner.tieResolved, true);
  assert.match(resolved.tieResolution.note, /safe testing only/);
  assert.equal((await db.query("select count(*)::int count from christmas_number_one_votes")).rows[0].count, 0);
  assert.equal((await db.query("select count(*)::int count from christmas_number_one_years")).rows[0].count, 0);
  assert.equal((await db.query("select count(*)::int count from christmas_number_one_admin_audit")).rows[0].count, 0);
});

test("server time enforces approval and the 1–20 December UK voting window", async () => {
  await db.exec("grant execute on function public.cast_bom_christmas_number_one_vote(smallint,uuid) to authenticated");
  await clock("2026-11-30T23:59:59Z");
  await adminAction(2026, "approve_voting");
  await assert.rejects(vote(MEMBER, 2026, candidates[0]), /open from 1 December/i);
  await clock("2026-12-01T00:00:00Z");
  await vote(MEMBER, 2026, candidates[0]);
  await clock("2026-12-20T23:59:59.999Z");
  const changed = (await vote(MEMBER, 2026, candidates[1])).rows[0].result;
  assert.equal(changed.changed, true);
  assert.equal((await db.query("select count(*)::int count from christmas_number_one_votes where year=2026 and user_id=$1", [MEMBER])).rows[0].count, 1);
  assert.equal((await db.query("select canonical_recording_id::text id from christmas_number_one_votes where year=2026 and user_id=$1", [MEMBER])).rows[0].id, candidates[1]);
  await clock("2026-12-21T00:00:00Z");
  await assert.rejects(vote(MEMBER, 2026, candidates[0]), /20 December at 23:59 UK time/i);
});

test("eligibility and curated-song constraints reject tampering", async () => {
  await clock("2026-12-10T12:00:00Z");
  await assert.rejects(vote(NO_PROFILE, 2026, candidates[0]), /Bank of Music account/i);
  await assert.rejects(vote(MEMBER_2, 2026, "77777777-7777-4777-8777-777777777777"), /curated Christmas 100/i);
  await assert.rejects(vote(MEMBER_2, 2027, candidates[0]), /not been approved/i);
});

test("standings remain hidden until an approved Christmas Eve reveal", async () => {
  await db.exec("grant execute on function public.get_bom_christmas_number_one_state(smallint) to authenticated");
  const state = (await asUser(MEMBER, "select public.get_bom_christmas_number_one_state(2026::smallint) result")).rows[0].result;
  assert.equal(state.results, null);
  await assert.rejects(asUser(MEMBER, "select * from public.christmas_number_one_votes"), /permission denied/i);
});

test("first-place ties block publication until a documented resolution", async () => {
  await clock("2025-11-20T12:00:00Z");
  await adminAction(2025, "approve_voting");
  await clock("2025-12-10T12:00:00Z");
  await vote(MEMBER, 2025, candidates[0]);
  await vote(MEMBER_2, 2025, candidates[0]);
  await vote(MEMBER_3, 2025, candidates[1]);
  await vote(MEMBER_4, 2025, candidates[1]);
  await vote(MEMBER_5, 2025, candidates[2]);
  await vote(MEMBER_6, 2025, candidates[3]);
  await clock("2025-12-21T00:00:00Z");
  const tied = (await asUser(ADMIN, "select public.get_bom_admin_christmas_number_one_results(2025::smallint,false,'leader') result")).rows[0].result;
  assert.equal(tied.publicationBlocked, true);
  assert.equal(tied.leaderTie.length, 2);
  await assert.rejects(adminAction(2025, "approve_reveal"), /Resolve and document/i);
  await assert.rejects(adminAction(2025, "resolve_tie", candidates[0], "too short"), /at least 20 characters/i);
  await adminAction(2025, "resolve_tie", candidates[0], "Editorial panel decision recorded after reviewing the tied vote.");
  await adminAction(2025, "approve_reveal");
  const audit = (await db.query("select action,details from christmas_number_one_admin_audit where year=2025 order by id")).rows;
  assert.deepEqual(audit.map(row => row.action), ["approve_voting", "resolve_tie", "approve_reveal"]);
  assert.match(audit[1].details.note, /Editorial panel decision/);
});

test("Christmas Eve reveal, deterministic tied ranks, archive and year rollover are safe", async () => {
  await clock("2025-12-23T23:59:59Z");
  let state = (await asUser(MEMBER, "select public.get_bom_christmas_number_one_state(2025::smallint) result")).rows[0].result;
  assert.equal(state.results, null);
  await clock("2025-12-24T00:00:00Z");
  state = (await asUser(MEMBER, "select public.get_bom_christmas_number_one_state(2025::smallint) result")).rows[0].result;
  assert.equal(state.phase, "revealed");
  assert.equal(state.results.winner.id, candidates[0]);
  assert.equal(state.results.winner.tieResolved, true);
  assert.equal(state.results.ranking[0].isTied, true);
  assert.equal(state.results.ranking[1].isTied, true);
  const tiedRows = state.results.ranking.slice(0, 2);
  assert.deepEqual(tiedRows.map(row => row.title), [...tiedRows.map(row => row.title)].sort((a, b) => a.localeCompare(b)));
  const lowerTie = state.results.ranking.filter(row => row.votes === 1);
  assert.equal(lowerTie.length, 2);
  assert(lowerTie.every(row => row.isTied && row.voteRank === lowerTie[0].voteRank));
  assert.deepEqual(lowerTie.map(row => row.title), [...lowerTie.map(row => row.title)].sort((a, b) => a.localeCompare(b)));
  await db.exec("grant execute on function public.get_bom_christmas_number_one_archive() to authenticated");
  const archive = (await asUser(MEMBER, "select public.get_bom_christmas_number_one_archive() result")).rows[0].result;
  assert.equal(archive.length, 1);
  assert.equal(archive[0].year, 2025);
  await assert.rejects(adminAction(2025, "revoke_reveal"), /archive is permanent/i);
  await assert.rejects(adminAction(2025, "resolve_tie", candidates[1], "Attempt to replace a published tie resolution is blocked."), /archive is permanent/i);
  await assert.rejects(adminAction(2025, "approve_reveal"), /archive is permanent/i);
  const immutable = (await db.query("select result_snapshot from christmas_number_one_years where year=2025")).rows[0].result_snapshot;
  assert.equal(immutable.winner.id, candidates[0]);
  await clock("2027-01-01T00:00:00Z");
  const rollover = (await asUser(MEMBER, "select public.get_bom_christmas_number_one_state(2027::smallint) result")).rows[0].result;
  assert.equal(rollover.phase, "disabled");
  assert.equal(rollover.votingApproved, false);
});

test("Feature Management preserves the Soundtracks flag, ratings, official votes and published winners", async () => {
  const management = readFileSync(new URL("../migrations/20261208141841_bom_feature_management.sql", import.meta.url), "utf8");
  const release = readFileSync(new URL("../operations/future-public-launch/20261119123000_bom_christmas_number_one_public_permissions.sql", import.meta.url), "utf8");
  const privacy = readFileSync(new URL("../migrations/20261126091532_enforce_rating_profile_privacy.sql", import.meta.url), "utf8");

  await db.exec(`
    grant usage on schema auth to authenticated;
    create table auth.users(id uuid primary key);
    insert into auth.users select id from public.profiles;
    create table public.feature_settings (
      feature_key text primary key,
      enabled boolean not null default false,
      updated_at timestamptz not null default timezone('utc', now()),
      updated_by uuid references auth.users(id) on delete set null
    );
    insert into public.feature_settings(feature_key, enabled) values ('classic-film-soundtracks', true);
    alter table public.feature_settings enable row level security;
    grant select on public.feature_settings to anon, authenticated;
    create policy "Feature settings are publicly readable" on public.feature_settings for select using (true);
    create table public.song_ratings(user_id uuid not null, canonical_song_id uuid not null, rating int not null,
      primary key (user_id, canonical_song_id));
    alter table public.song_ratings enable row level security;
    grant select, insert on public.song_ratings to authenticated;
    create policy "Own ratings" on public.song_ratings to authenticated
      using (user_id = auth.uid()) with check (user_id = auth.uid());
  `);
  await db.exec(privacy.slice(privacy.indexOf("create or replace function private.is_bom_admin()"), privacy.indexOf("-- Replace the accumulated")));
  await db.exec(management);

  const get = user => asUser(user, "select public.get_bom_feature_states() result").then(result => result.rows[0].result);
  const set = (user, feature, state) => asUser(user, "select public.set_bom_feature_state($1,$2)", [feature, state]);
  const setCompetition = state => set(ADMIN, "christmas-number-one", state);
  const stateFor = year => asUser(MEMBER, "select public.get_bom_christmas_number_one_state($1) result", [year]).then(result => result.rows[0].result);
  const archive = () => asUser(MEMBER, "select public.get_bom_christmas_number_one_archive() result").then(result => result.rows[0].result);
  const voteCount = () => db.query("select count(*)::int count from public.christmas_number_one_votes").then(result => result.rows[0].count);

  assert.deepEqual(await get(ADMIN), { "christmas-top-100": "live", "christmas-number-one": "admin_preview", "james-bond-special": "hidden" });
  assert.deepEqual(await get(MEMBER), { "christmas-top-100": "live" });
  assert.deepEqual((await asUser(MEMBER, "select feature_key, enabled from public.feature_settings")).rows,
    [{ feature_key: "classic-film-soundtracks", enabled: true }]);
  await asUser(ADMIN, "update public.feature_settings set enabled=false where feature_key='classic-film-soundtracks'");
  assert.equal((await asUser(MEMBER, "select enabled from public.feature_settings")).rows[0].enabled, false);
  await assert.rejects(asUser(MEMBER, "select state from public.feature_settings"), /permission denied/i);
  await assert.rejects(set(MEMBER, "christmas-top-100", "hidden"), /administrator access/i);
  await assert.rejects(set(ADMIN, "classic-film-soundtracks", "archived"), /unsupported feature/i);
  await assert.rejects(set(ADMIN, "christmas-top-100", "invalid"), /unsupported feature/i);
  await assert.rejects(asUser(MEMBER, "select public.get_bom_admin_christmas_number_one_release(2026::smallint)"), /administrator access/i);
  await assert.rejects(asUser(MEMBER, "select public.get_bom_admin_christmas_number_one_preview(2026::smallint)"), /administrator access/i);
  await assert.rejects(setCompetition("live"), /requires approved public RPC grants/i);
  await assert.rejects(vote(MEMBER, 2026, candidates[0]), /permission denied/i);

  await db.exec(release);
  await clock("2027-12-10T12:00:00Z");
  await assert.rejects(setCompetition("live"), /approve voting for the current UK year/i);

  await clock("2026-12-10T12:00:00Z");
  await setCompetition("live");
  await assert.rejects(asUser(MEMBER, "select private.cast_bom_christmas_number_one_vote(2026::smallint,$1::uuid)", [candidates[0]]), /permission denied/i);
  await assert.rejects(vote(MEMBER, 2025, candidates[0]), /unavailable for that year/i);
  const countBefore = await voteCount();
  const recording = candidates[1];
  await asUser(MEMBER, "insert into public.song_ratings values ($1,$2,9)", [MEMBER, recording]);
  await vote(MEMBER, 2026, candidates[0]);
  assert.equal(await voteCount(), countBefore);
  assert.equal((await stateFor(2026)).results, null);
  assert.equal((await stateFor(2026)).selectedCandidateId, candidates[0]);
  await set(ADMIN, "christmas-top-100", "hidden");
  await vote(MEMBER, 2026, recording);
  assert.equal((await stateFor(2026)).selectedCandidateId, recording);
  await set(ADMIN, "christmas-top-100", "live");

  const before = await db.query("select result_snapshot from public.christmas_number_one_years where year=2025");
  for (const mode of ["hidden", "admin_preview", "archived"]) {
    await setCompetition(mode);
    await assert.rejects(vote(MEMBER, 2026, candidates[0]), /voting is unavailable/i);
    assert.equal((await stateFor(2026)).selectedCandidateId, undefined);
    if (mode === "archived") {
      assert.equal((await stateFor(2026)).phase, "archived");
      assert.deepEqual((await stateFor(2025)).results, before.rows[0].result_snapshot);
      assert.equal((await archive())[0].year, 2025);
    } else {
      assert.equal((await stateFor(2026)).phase, "disabled");
      assert.deepEqual(await archive(), []);
    }
  }
  await setCompetition("live");
  assert.equal((await stateFor(2026)).selectedCandidateId, recording);
  assert.equal(await voteCount(), countBefore);
  assert.equal((await asUser(MEMBER, "select rating from public.song_ratings where canonical_song_id=$1", [recording])).rows[0].rating, 9);
  assert.deepEqual(await db.query("select result_snapshot from public.christmas_number_one_years where year=2025"), before);

  await clock("2027-01-01T00:00:00Z");
  await setCompetition("archived");
  assert.equal((await archive())[0].year, 2025);
  assert.equal((await stateFor(null)).phase, "archived");
});
