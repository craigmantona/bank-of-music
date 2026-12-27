import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const read = file => readFileSync(new URL(file, import.meta.url), "utf8");
const [admin, first, second, third, fourth] = Array.from({ length: 5 }, (_, i) =>
  `10000000-0000-4000-8000-00000000000${i}`
);
const [songA, songB, songC] = Array.from({ length: 3 }, (_, i) =>
  `20000000-0000-4000-8000-00000000000${i + 1}`
);
const beforeClose = year => `${year}-12-20 23:59:59+00`;
const cutoff = year => `${year}-12-21 00:00:00+00`;
const reveal = year => `${year}-12-24 00:00:00+00`;
const setClock = time => `set bom_test.clock = '${time}';`;
const setRole = (user, scope = "") => `set ${scope} role authenticated; set ${scope} "request.jwt.claim.sub" = '${user}';`;
const vote = (year, song) => `select public.cast_bom_christmas_number_one_vote(${year}::smallint, '${song}');`;
const action = (year, name, song = null, note = null) =>
  `select public.admin_set_bom_christmas_number_one_year(${year}::smallint, '${name}', ${song ? `'${song}'` : 'null'}, ${note ? `'${note}'` : 'null'});`;
const capture = year => `select private.capture_christmas_contribution_snapshot(${year}::smallint);`;
const result = year => `select public.get_bom_admin_christmas_number_one_results(${year}::smallint, false, 'leader') result`;
const publicState = year => `select public.get_bom_christmas_number_one_state(${year}::smallint) result`;
const notice = "Release approved and existing voters notified.";
const note = "Recorded decision for the remaining first-place tie.";
const migration = read("../migrations/20261213221341_christmas_contribution_tiebreak.sql");
const privacy = read("../migrations/20261126091532_enforce_rating_profile_privacy.sql");
const setup = [
  `create role anon; create role authenticated; create role service_role bypassrls;
  create schema auth; create schema private; create schema cron;
  create table cron.jobs(name text, schedule text, command text);
  create function cron.schedule(text,text,text) returns bigint language sql as
    'insert into cron.jobs values ($1,$2,$3) returning 1::bigint';
  create function auth.uid() returns uuid language sql stable
    as 'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
  grant usage on schema public, auth to anon, authenticated, service_role;
  create table auth.users(id uuid primary key);
  create table public.profiles(id uuid primary key, is_admin boolean not null default false);
  insert into profiles values ('${admin}',true),('${first}',false),('${second}',false),('${third}',false),('${fourth}',false);
  insert into auth.users select id from profiles;
  create table public.albums(id bigint primary key, title text, artist text);
  create table public.songs(id bigint primary key, canonical_song_id uuid, external_source text, external_id text);
  create table public.ratings(user_id uuid, album_id bigint, album_title text, artist_name text, rating numeric not null,
    unique(user_id, album_id));
  create table public.song_ratings(user_id uuid, song_id bigint, canonical_song_id uuid, rating numeric not null,
    unique(user_id,song_id), unique(user_id,canonical_song_id));
  alter table public.ratings enable row level security;
  alter table public.song_ratings enable row level security;
  grant select, insert, update, delete on public.ratings, public.song_ratings to authenticated;
  create policy "Own album ratings" on public.ratings to authenticated using (user_id = auth.uid());
  create policy "Own song ratings" on public.song_ratings to authenticated using (user_id = auth.uid());
  create table public.quick_rate_collection_tracks(
    id bigint primary key, collection_key text, match_status text, song_id bigint, canonical_song_id uuid
  );
  create table public.canonical_recordings(id uuid primary key, title text, artist text,
    musicbrainz_recording_id text, preferred_spotify_track_id text, source_metadata jsonb
  );
  insert into public.canonical_recordings(id,title,artist,source_metadata)
  select format('20000000-0000-4000-8000-%s', lpad(n::text,12,'0'))::uuid,
    'Song ' || n, 'Artist', '{"seed":"christmas_special_verified_import"}'::jsonb
  from generate_series(1,100) n;
  insert into public.albums values (1,'Album One','Artist'),(2,'Album Two','Artist'),(3,'Album Three','Artist');
  insert into public.songs values (1,'${songA}',null,null),(2,'${songA}',null,null),(3,null,null,null);
  insert into public.quick_rate_collection_tracks values
    (1,'uk-number-ones','unresolved',null,null),(2,'uk-number-ones','resolved',1,'${songA}'),
    (3,'uk-number-ones','unresolved',null,'${songA}');
  `,
  read("../migrations/20261107151647_historical_chart_entry_ratings.sql"),
  read("../migrations/20261119120000_bom_christmas_number_one.sql"),
  privacy.slice(privacy.indexOf("create or replace function private.is_bom_admin()"), privacy.indexOf("-- Replace the accumulated")),
  read("../migrations/20261208141841_bom_feature_management.sql"),
  read("../operations/future-public-launch/20261119123000_bom_christmas_number_one_public_permissions.sql"),
  `update public.feature_settings set state='live' where feature_key='christmas-number-one';
  insert into public.christmas_number_one_years(year,voting_approved_at,voting_approved_by,
    reveal_approved_at,reveal_approved_by,result_snapshot) values
    (2025,'2025-12-01','${admin}','2025-12-21','${admin}','{"winner":{"title":"Archived song"}}'),
    (2026,'2026-12-01','${admin}',null,null,null);
  insert into public.christmas_number_one_votes(year,user_id,canonical_recording_id)
    values (2026,'${first}','${songA}');
  `,
  migration,
  `create or replace function private.christmas_number_one_now() returns timestamptz
    language sql stable set search_path='' as $$ select current_setting('bom_test.clock')::timestamptz $$;
  create or replace function private.christmas_contribution_now() returns timestamptz
    language sql volatile set search_path='' as $$ select current_setting('bom_test.clock')::timestamptz $$;`
];

function nativePostgresBin() {
  try {
    const bin = execFileSync("pg_config", ["--bindir"], { encoding: "utf8" }).trim();
    return existsSync(join(bin, "initdb")) ? bin : null;
  } catch {
    return null;
  }
}

test("annual opt-in, genuine effective ratings, recovery, privacy and archive", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const sql of setup) await db.exec(sql);
  const exec = sql => db.exec(sql);
  const asUser = async (user, sql) => {
    await exec(setRole(user));
    try { return await db.query(sql); }
    finally { await exec('reset role; reset "request.jwt.claim.sub";'); }
  };
  const adminAction = (...args) => asUser(admin, action(...args));
  const state = async (year, user = first) => (await asUser(user, publicState(year))).rows[0].result;
  const standings = async year => (await asUser(admin, result(year))).rows[0].result;
  const frozen = async year => (await db.query(
    "select contribution_snapshot from public.christmas_number_one_years where year=$1", [year]
  )).rows[0].contribution_snapshot;

  const job = (await db.query("select schedule,command from cron.jobs")).rows[0];
  assert.equal(job.schedule, "*/5 0-1 21 12 *");
  await exec(setClock(beforeClose(2026)));
  assert.equal((await state(2026)).selectedCandidateId, songA);
  assert.equal((await state(2026)).contributionRule, "off");
  await assert.rejects(adminAction(2026, "enable_contribution_rule", null, notice), /still needs to be announced/);
  await assert.rejects(asUser(first, action(2026, "announce_contribution_rule")), /administrator access/);
  await adminAction(2026, "announce_contribution_rule");
  assert.equal((await state(2026)).contributionRule, "announced");
  await assert.rejects(adminAction(2026, "enable_contribution_rule"), /notification/);
  await adminAction(2026, "enable_contribution_rule", null, notice);
  assert.equal((await state(2026)).contributionRule, "enabled");
  await asUser(second, vote(2026, songA));
  await asUser(second, vote(2026, songB));
  await asUser(third, vote(2026, songC));
  assert.equal((await standings(2026)).turnout, 3);
  assert.equal((await state(2026, fourth)).selectedCandidateId, null);

  await asUser(first, `insert into public.song_ratings values
    ('${first}',null,'${songA}',0),('${first}',1,null,5),('${first}',2,null,5),('${first}',3,null,0)`);
  await asUser(first, `select public.set_historical_chart_entry_rating(1,0::smallint)`);
  await asUser(first, `select public.set_historical_chart_entry_rating(3,0::smallint)`);
  await exec(`insert into public.historical_chart_entry_ratings(user_id,chart_entry_id,rating) values ('${first}',2,7)`);
  await asUser(first, `insert into public.ratings values
    ('${first}',1,null,null,0),('${first}',null,'album one','ARTIST',7),('${first}',null,'Legacy album','Artist',0)`);
  await asUser(second, `insert into public.ratings values ('${second}',2,null,null,10)`);
  await asUser(third, `insert into public.ratings values ('${third}',3,null,null,0)`);
  await asUser(fourth, `insert into public.ratings values ('${fourth}',3,null,null,0)`);
  await assert.rejects(asUser(second, "select contribution_snapshot from public.christmas_number_one_years"), /permission denied/);
  await assert.rejects(asUser(second, result(2026)), /administrator access/);
  await assert.rejects(asUser(second, capture(2026)), /permission denied/);
  assert.equal((await asUser(second, "select user_id from public.ratings")).rows.length, 1);
  await exec(capture(2026));
  assert.equal(await frozen(2026), null);

  await exec(setClock(cutoff(2026)));
  await assert.rejects(asUser(first, vote(2026, songB)), /voting is open from|voting is closed/i);
  assert.equal((await standings(2026)).contributionSnapshotStatus, "pending");
  await assert.rejects(adminAction(2026, "approve_reveal"), /valid voting-cutoff contribution snapshot/);
  await assert.rejects(adminAction(2026, "resolve_tie", songB, note), /valid voting-cutoff contribution snapshot/);
  assert.equal((await state(2026)).results, null);

  // Simulate a job transaction that captured data but failed before committing.
  await exec(`begin; ${job.command}; rollback;`);
  assert.equal(await frozen(2026), null);
  // A real PostgREST-style upsert must freeze the old state before inserting.
  await asUser(second, `insert into public.ratings values ('${second}',1,null,null,9)
    on conflict(user_id,album_id) do update set rating=excluded.rating`);
  const snapshot = await frozen(2026);
  const done = await standings(2026);
  assert.equal(done.contributionSnapshotStatus, "ready");
  assert.equal(done.winner.id, songA);
  assert.deepEqual(done.contributionCalculation.leaders.map(row => [row.votes, row.songRatings, row.albumRatings, row.total]),
    [[1,3,2,5],[1,0,1,1],[1,0,1,1]]);
  assert.deepEqual(done.leaderTie, []);
  await assert.rejects(adminAction(2026, "resolve_tie", songB, note), /still tied after/);
  await asUser(first, "delete from public.song_ratings");
  await asUser(first, "delete from public.ratings where album_id=1");
  await asUser(first, "select public.set_historical_chart_entry_rating(1,null)");
  await exec("update public.quick_rate_collection_tracks set match_status='resolved' where id=3");
  await exec(capture(2026));
  assert.deepEqual(await frozen(2026), snapshot);
  await assert.rejects(exec("update public.christmas_number_one_years set contribution_snapshot=null where year=2026"),
    /snapshot is permanent/);
  assert.equal((await standings(2026)).winner.id, songA);
  await adminAction(2026, "approve_reveal");
  assert.equal((await state(2026)).results, null);
  await exec(setClock(reveal(2026)));
  const published = (await state(2026)).results;
  assert.equal(published.winner.id, songA);
  assert.equal(published.winner.contributionTieBreak, true);
  assert.doesNotMatch(JSON.stringify(published), /songRatings|albumRatings|contributionCalculation|contributionSnapshotStatus|10000000/);
  assert.deepEqual((await state(2025)).results, { winner: { title: "Archived song" } });
  const archive = (await asUser(first, "select public.get_bom_christmas_number_one_archive() result")).rows[0].result;
  assert.deepEqual(archive.map(row => row.year), [2026,2025]);
  assert.doesNotMatch(JSON.stringify(archive), /songRatings|albumRatings|10000000/);
  await assert.rejects(adminAction(2026, "enable_contribution_rule", null, notice), /before voting closes/);

  // Next year's vote winner remains ahead of a lower-voted member with ratings.
  await exec(setClock(beforeClose(2027)));
  await adminAction(2027, "approve_voting");
  await adminAction(2027, "announce_contribution_rule");
  await adminAction(2027, "enable_contribution_rule", null, notice);
  await asUser(first, vote(2027, songA));
  await asUser(second, vote(2027, songA));
  await asUser(third, vote(2027, songB));
  await exec(setClock(cutoff(2027)));
  await exec(capture(2027));
  const clear = await standings(2027);
  assert.equal(clear.winner.id, songA);
  assert.deepEqual(clear.contributionCalculation.leaders, []);
  assert.equal(clear.winner.contributionTieBreak, undefined);
});

test("a late first write after rollover freezes the old year, and equal contributions use documented Admin resolution", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const sql of setup) await db.exec(sql);
  await db.exec(`${setClock(beforeClose(2026))}
    update public.christmas_number_one_years set contribution_announced_at='2026-12-13',
      contribution_enabled_at='2026-12-14' where year=2026;
    insert into public.christmas_number_one_votes(year,user_id,canonical_recording_id) values
      (2026,'${second}','${songB}'),(2026,'${third}','${songC}');
    insert into public.ratings values ('${first}',1,null,null,0),('${second}',2,null,null,0);
    ${setClock("2027-01-01 01:00:00+00")}
    ${setRole(third)}
    select public.set_historical_chart_entry_rating(1,0::smallint);
    reset role; reset "request.jwt.claim.sub";
  `);
  await db.exec(setRole(admin));
  const official = (await db.query(result(2026))).rows[0].result;
  assert.equal(official.contributionSnapshotStatus, "ready");
  assert.equal(official.publicationBlocked, true);
  assert.deepEqual(official.leaderTie.map(row => row.id), [songA, songB]);
  assert.deepEqual(official.contributionCalculation.leaders.map(row => row.total), [1,1,0]);
  await assert.rejects(db.query(action(2026, "resolve_tie", songC, note)), /still tied after/);
  await assert.rejects(db.query(action(2026, "approve_reveal")), /Resolve and document/);
  await db.query(action(2026, "resolve_tie", songB, note));
  const resolved = (await db.query(result(2026))).rows[0].result;
  assert.equal(resolved.ranking[0].id, songB);
  assert.equal(resolved.winner.tieResolved, true);
  await db.query(action(2026, "approve_reveal"));
  await db.exec('reset role; reset "request.jwt.claim.sub";');
  // A structurally plausible but incomplete snapshot must never pick a winner.
  await db.exec(`
    ${setClock(cutoff(2027))}
    insert into public.christmas_number_one_years(year, contribution_announced_at, contribution_enabled_at, contribution_snapshot)
      values (2027,'2027-12-13','2027-12-14',jsonb_build_object(
        'cutoffEpoch', extract(epoch from '2027-12-21 00:00+00'::timestamptz), 'leaders', '{}'::jsonb));
    insert into public.christmas_number_one_votes(year,user_id,canonical_recording_id) values
      (2027,'${first}','${songA}'),(2027,'${second}','${songB}');
    ${capture(2027)}
    ${setRole(admin)}
  `);
  const invalid = (await db.query(result(2027))).rows[0].result;
  assert.equal(invalid.contributionSnapshotStatus, "invalid");
  assert.equal(invalid.winner, null);
  assert.equal(invalid.publicationBlocked, true);
  await assert.rejects(db.query(action(2027, "approve_reveal")), /valid voting-cutoff contribution snapshot/);
});


test("the first post-cutoff rating insert, update, removal or identity change cannot affect the frozen result", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const sql of setup) await db.exec(sql);
  const mutations = [
    ["album delete", first, `delete from public.ratings where user_id='${first}'`],
    ["song upsert", second, `insert into public.song_ratings values ('${second}',3,null,0)
      on conflict(user_id,song_id) do update set rating=excluded.rating`],
    ["song update", first, `update public.song_ratings set rating=10 where user_id='${first}'`],
    ["song delete", first, `delete from public.song_ratings where user_id='${first}'`],
    ["historical removal RPC", first, "select public.set_historical_chart_entry_rating(1,null)"],
    ["privileged rating truncate", null, "truncate public.song_ratings"],
    ["album identity update", null, "update public.albums set title='New title' where id=1"],
    ["legacy song identity update", null, `update public.songs set canonical_song_id='${songA}' where id=3`],
    ["historical reconciliation", null, "update public.quick_rate_collection_tracks set match_status='resolved', song_id=1 where id=1"]
  ];
  for (const [label, member, sql] of mutations) {
    await t.test(label, async () => {
      await db.exec(`begin; ${setClock(beforeClose(2026))}
        update public.christmas_number_one_years set contribution_announced_at='2026-12-13',
          contribution_enabled_at='2026-12-14' where year=2026;
        insert into public.christmas_number_one_votes(year,user_id,canonical_recording_id)
          values (2026,'${second}','${songB}');
        insert into public.ratings values ('${first}',1,null,null,0),('${first}',null,'Album One','Artist',0);
        insert into public.song_ratings values ('${first}',3,null,0),('${first}',null,'${songA}',0);
        insert into public.historical_chart_entry_ratings(user_id,chart_entry_id,rating) values ('${first}',1,0);
        ${setClock(cutoff(2026))}
        ${member ? setRole(member, "local") : ""}
      `);
      try {
        await db.query(sql);
        await db.exec(setRole(admin, "local"));
        const before = (await db.query(result(2026))).rows[0].result;
        assert.equal(before.contributionSnapshotStatus, "ready");
        assert.deepEqual(before.contributionCalculation.leaders.map(row => [row.songRatings, row.albumRatings]), [[3,1],[0,0]]);
      } finally { await db.exec("rollback;"); }
    });
  }
});

const postgresBin = nativePostgresBin();
test("concurrent ballot and rating writes are settled before the cutoff snapshot", {
  skip: !postgresBin && !process.env.GITHUB_ACTIONS ? "native PostgreSQL is unavailable" : false,
  timeout: 20000
}, async t => {
  assert.ok(postgresBin, "native PostgreSQL is required for the CI concurrency test");
  const scratch = mkdtempSync(join(tmpdir(), "bom-pg-"));
  const data = join(scratch, "data");
  const args = ["-XqAt", "-h", scratch, "-U", "postgres", "-d", "postgres", "-v", "ON_ERROR_STOP=1"];
  const pg = (name, options, input) => execFileSync(join(postgresBin, name), options, { input, encoding: "utf8" });
  pg("initdb", ["-A", "trust", "--no-locale", "-U", "postgres", "-D", data]);
  t.after(() => {
    if (existsSync(join(data, "postmaster.pid"))) pg("pg_ctl", ["-D", data, "-m", "immediate", "-w", "stop"]);
    rmSync(scratch, { recursive: true, force: true });
  });
  pg("pg_ctl", ["-D", data, "-l", join(scratch, "pg.log"), "-o", `-h '' -k '${scratch}'`, "-w", "start"]);
  const sql = input => pg("psql", args, input).trim();
  sql(setup.join("\n"));

  function openSession(marker, commands) {
    const child = spawn(join(postgresBin, "psql"), args, { stdio: ["pipe", "pipe", "pipe"] });
    let output = "", errors = "";
    const ready = new Promise((resolve, reject) => {
      createInterface({ input: child.stdout }).on("line", line => {
        output += line + "\n";
        if (line === marker) resolve();
      });
      child.once("error", reject);
      child.once("exit", status => {
        if (!output.includes(marker)) reject(new Error(`psql (${status}): ${errors}`));
      });
    });
    child.stderr.on("data", chunk => { errors += chunk; });
    const done = new Promise(resolve => child.once("exit", status => resolve({ status, output, errors })));
    child.stdin.write(commands + "\n\\echo " + marker + "\n");
    t.after(() => { if (child.exitCode === null) child.kill(); });
    return { ready, done, finish: commands => child.stdin.end(commands + "\n") };
  }

  const year = 2026;
  sql(`${setClock(beforeClose(year))}
    update public.christmas_number_one_years set contribution_announced_at='2026-12-13',
      contribution_enabled_at='2026-12-14' where year=2026;`);
  const ballot = openSession("ballot_saved", `begin; ${setClock(beforeClose(year))}
    ${setRole(second, "local")} ${vote(year, songB)}`);
  await ballot.ready;
  const rating = openSession("rating_saved", `begin; ${setClock(beforeClose(year))} ${setRole(first, "local")}
    insert into public.song_ratings values ('${first}',null,'${songA}',0);
    select public.set_historical_chart_entry_rating(1,0::smallint);`);
  await rating.ready;
  const job = openSession("capture_start", setClock(cutoff(year)));
  await job.ready;
  job.finish(sql("select command from cron.jobs") + ";");
  let isWaiting = false;
  for (let attempt = 0; attempt < 40 && !isWaiting; attempt++) {
    isWaiting = sql("select exists(select 1 from pg_locks where locktype='advisory' and classid=1602881329 and not granted);") === "t";
    if (!isWaiting) await delay(25);
  }
  assert.equal(isWaiting, true, "the job must wait for the in-flight writes");
  // A post-cutoff write can be retried safely if it collides with the closing transaction.
  const late = openSession("late_write_start", `${setClock(cutoff(year))} ${setRole(second)}`);
  await late.ready;
  late.finish(`insert into public.ratings values ('${second}',1,null,null,0);`);
  const lateResult = await late.done;
  assert.notEqual(lateResult.status, 0);
  assert.match(lateResult.errors, /Retry the rating change/);
  rating.finish("commit;");
  assert.equal((await rating.done).status, 0);
  assert.equal(sql("select contribution_snapshot is null from public.christmas_number_one_years where year=2026"), "t");
  ballot.finish("commit;");
  assert.equal((await ballot.done).status, 0);
  assert.equal((await job.done).status, 0);

  sql(`${setClock(cutoff(year))} ${setRole(second)}
    insert into public.ratings values ('${second}',1,null,null,0);`);
  const official = JSON.parse(sql(`${setClock(cutoff(year))} ${setRole(admin)} ${result(year)}`));
  assert.equal(official.winner.id, songA);
  assert.deepEqual(official.contributionCalculation.leaders.map(row => [row.votes, row.songRatings, row.albumRatings]),
    [[1,2,0],[1,0,0]]);
});

test("public results and archive omit counts below five without changing snapshots or Admin results", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  for (const sql of setup) await db.exec(sql);
  const migrationSql = read("../migrations/20261224091359_christmas_public_vote_count_privacy.sql");
  const original = {year:2027, turnout:2, ranking:[
    {id:songA,title:"Sample winner",votes:1,position:1,voteRank:1,isTied:true},
    {id:songB,title:"Sample runner-up",votes:1,position:2,voteRank:1,isTied:true},
    {id:songC,title:"Sample zero",votes:0,position:3,voteRank:2,isTied:false}
  ], winner:{id:songA,title:"Sample winner",votes:1,contributionTieBreak:true},leaderTie:[]};
  const boundary = {year:2028, turnout:9, winner:{id:songA,title:"Sample five",votes:5},
    ranking:[{id:songA,votes:5,position:1},{id:songB,votes:4,position:2}],leaderTie:[]};
  for (const snapshot of [original,boundary]) {
    await db.query(`insert into public.christmas_number_one_years(year,voting_approved_at,voting_approved_by,reveal_approved_at,reveal_approved_by,result_snapshot)
      values ($1::smallint,make_timestamptz($1::smallint,12,1,0,0,0,'UTC'),$2,make_timestamptz($1::smallint,12,24,0,0,0,'UTC'),$2,$3::jsonb)`,
      [snapshot.year,admin,JSON.stringify(snapshot)]);
  }
  await db.exec(migrationSql);
  await db.exec(setClock("2028-12-24T10:00:00Z"));
  const readAs = async (role, sql) => {
    await db.exec(`set role ${role};`);
    try { return (await db.query(sql)).rows[0].result; }
    finally { await db.exec("reset role"); }
  };
  for (const role of ["anon","authenticated"]) {
    const reduced = (await readAs(role, publicState(2027))).results;
    assert.equal(reduced.winner.title, original.winner.title);
    assert.equal(reduced.winner.contributionTieBreak,true);
    assert.equal("votes" in reduced.winner,false);
    assert.equal("turnout" in reduced,false);
    assert.deepEqual(reduced.ranking.map(row => row.position),[1,2,3]);
    assert.ok(reduced.ranking.every(row => !("votes" in row)));
    const above = (await readAs(role, publicState(2028))).results;
    assert.equal(above.turnout,9);
    assert.equal(above.winner.votes,5);
    assert.equal(above.ranking[0].votes,5);
    assert.equal("votes" in above.ranking[1],false);
    const archive = await readAs(role,"select public.get_bom_christmas_number_one_archive() result");
    assert.equal(archive.find(row => row.year===2028).votes,5);
    assert.equal("votes" in archive.find(row => row.year===2027),false);
    const pending = await readAs(role,publicState(2026));
    assert.equal(pending.results,null);
  }
  const stored = await db.query("select result_snapshot from public.christmas_number_one_years where year=2027");
  assert.deepEqual(stored.rows[0].result_snapshot,original);
  await db.exec(setRole(admin));
  const official = (await db.query(result(2026))).rows[0].result;
  assert.equal(official.turnout,1);
  assert.equal(official.ranking[0].votes,1);
  await db.exec('reset role; reset "request.jwt.claim.sub";');
  await db.exec("update public.feature_settings set state='archived' where feature_key='christmas-number-one'");
  const archived = await readAs("anon",publicState(2027));
  assert.equal(archived.phase,"revealed");
  assert.equal("votes" in archived.results.winner,false);
  await db.exec("update public.feature_settings set state='hidden' where feature_key='christmas-number-one'");
  assert.deepEqual(await readAs("anon","select public.get_bom_christmas_number_one_archive() result"),[]);
  assert.equal((await db.query("select has_function_privilege('anon','private.christmas_public_result_counts(jsonb)','EXECUTE') as access")).rows[0].access,false);
});
