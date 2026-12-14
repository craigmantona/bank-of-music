import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(process.env.CATALOGUE_TEST_PACKAGE || import.meta.url);
const { PGlite } = require("@electric-sql/pglite");
const sources = readFileSync(new URL("./fixtures/achievement-sources.sql", import.meta.url), "utf8");
const migration = readFileSync(new URL("../migrations/20261214102051_bom_achievement_room.sql", import.meta.url), "utf8");
const member = "b0000000-0000-4000-8000-000000000001";
const other = "b0000000-0000-4000-8000-000000000002";
const anonymous = "b0000000-0000-4000-8000-000000000003";
const admin = "b0000000-0000-4000-8000-000000000004";
const rec = "b0000000-0000-4000-8000-000000000100";
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aWZkAAAAASUVORK5CYII=";

async function setup(t) {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(sources);
  await db.exec(migration);
  await db.exec(`
    insert into auth.users (id,created_at,is_anonymous) values
      ('${member}','2020-01-01',false),('${other}','2024-01-01',false),
      ('${anonymous}','2025-01-01',true),('${admin}','2020-01-01',false);
    insert into profiles (id,is_admin,is_founding_member) values
      ('${member}',false,true),('${other}',false,false),('${anonymous}',false,false),('${admin}',true,false);
  `);
  return db;
}

async function definition(db, key, criterion, threshold, { state = "live", secret = false, start = null, end = null, year = null } = {}) {
  await db.query(`insert into bom_achievements.definitions
    (key,collection,criterion,name,description,requirement,threshold,position,state,edition,secret,
      starts_at,ends_at,edition_year,artwork_mime,artwork,published_at)
    values ($1,'music',$2,$1,'Description','Requirement',$3,1,$4,'permanent',$5,$6,$7,$8,'image/png',$9,
      case when $4 = 'live' then clock_timestamp() end)`,[key,criterion,threshold,state,secret,start,end,year,png]);
}

async function asRole(db, id, role = "authenticated") {
  await db.exec(`reset role; set role ${role}`);
  await db.query("select set_config('request.jwt.claims',$1,false)",[JSON.stringify(id ? { sub: id } : {})]);
}

async function one(db, statement, args = []) {
  return Object.values((await db.query(statement,args)).rows[0])[0];
}

function self(db, action, payload = {}) {
  return one(db,"select public.bom_achievement_member($1,$2::jsonb)",[action,JSON.stringify(payload)]);
}

function manage(db, action, payload = {}) {
  return one(db,"select public.bom_achievement_admin($1,$2::jsonb)",[action,JSON.stringify(payload)]);
}

test("rating and review milestones honour every threshold and only award once", async t => {
  const db = await setup(t);
  const ratingTargets = [10,50,100,250,500,1000,2500,5000,10000];
  const reviewTargets = [1,5,25,50,100,250];
  for (const threshold of ratingTargets) await definition(db,`ratings-${threshold}`,"ratings",threshold);
  for (const threshold of reviewTargets) await definition(db,`reviews-${threshold}`,"reviews",threshold);
  await db.exec(`
    insert into albums (id,artist,original_release_date) select i,'Fixture','2001-01-01' from generate_series(1,10010) i;
    update bom_achievements.settings set state='live',launched_at=now();
  `);
  let prior = 0;
  for (const threshold of ratingTargets) {
    await db.query("insert into ratings select $1,i,7,'2025-02-01' from generate_series($2::int,$3::int) i",[member,prior+1,threshold-1]);
    assert.equal(await one(db,`select value from bom_achievements.evaluate($1) where key = $2`,[member,`ratings-${threshold}`]),threshold-1);
    await db.query("insert into ratings values ($1,$2,0,'2025-02-01')",[member,threshold]);
    await one(db,"select bom_achievements.refresh($1,true)",[member]);
    assert.equal(await one(db,"select count(*)::int from bom_achievements.awards where achievement=$1 and user_id=$2",[`ratings-${threshold}`,member]),1);
    prior = threshold;
  }
  prior = 0;
  for (const threshold of reviewTargets) {
    await db.query("insert into album_reviews select $1,i,'Good.' from generate_series($2::int,$3::int) i",[member,prior+1,threshold-1]);
    assert.equal(await one(db,`select value from bom_achievements.evaluate($1) where key = $2`,[member,`reviews-${threshold}`]),threshold-1);
    await db.query("insert into album_reviews (user_id,album_id,review_text) values ($1,$2,'!')",[member,threshold]);
    await one(db,"select bom_achievements.refresh($1,true)",[member]);
    prior = threshold;
  }
  await db.exec(`
    update album_reviews set review_text='Edited.' where album_id=2;
    insert into album_reviews (user_id,album_id,review_text) values ('${member}',251,E' \t\n');
    update ratings set rating=1 where album_id=2;
    delete from ratings where album_id=1;
    delete from album_reviews where album_id=1;
  `);
  await one(db,"select bom_achievements.refresh($1,true)",[member]);
  await one(db,"select bom_achievements.refresh($1,true)",[member]);
  await asRole(db,member);
  const room = await self(db,"room");
  assert.equal(room.ratings,9999);
  assert.equal(room.reviews,249);
  assert.equal(room.items.filter(item => item.unlockedAt).length,15);
  assert.equal((await self(db,"notices")).length,15);
  assert.deepEqual(await self(db,"notices"),[]);
});

test("eligibility uses canonical identity, trustworthy dates and distinct evidence", async t => {
  const db = await setup(t);
  await db.exec(`
    insert into albums values (1,'The Act',null,'1958-01-01'),(2,'the  act',null,'2011-01-01'),(3,'Various Artists',null,null);
    insert into canonical_recordings values ('${rec}','The Act');
    insert into songs values (11,'${rec}','The Act',1),(12,'${rec}','The Act',2),(13,null,'Different Act',2);
    insert into quick_rate_collection_tracks values (1,'uk-number-ones',11,'${rec}',null,null,'1958-02-01'),
      (2,'uk-number-ones',12,'${rec}',null,null,'1959-02-01'),(3,'uk-number-ones',null,null,null,'Q17','1980-02-01');
    insert into historical_chart_entry_ratings values ('${member}',1,'2025-07-01'),('${member}',2,'2025-07-01'),('${member}',3,'2025-07-01');
    insert into ratings values ('${member}',1,10,'2024-01-08 08:00Z'),('${member}',2,6,'2024-03-01'),('${member}',3,8,'2024-03-01');
    insert into song_ratings (user_id,song_id,canonical_song_id,rating,created_at) values
      ('${member}',11,null,10,'2024-01-08 20:00Z'),('${member}',12,'${rec}',10,'2024-02-01'),('${member}',13,null,9,'2024-03-01');
    insert into album_reviews values ('${member}',2,'Yes','2024-04-10','2025-01-10');
    insert into bom_daily_challenge_attempts values ('${member}','2025-03-01','songs',10,10,'2025-03-01'),
      ('${member}','2025-03-02','songs',10,8,'2025-03-02'),('${member}','2025-03-03','songs',10,10,null);
  `);
  const progress = await one(db,"select bom_achievements.metrics($1,null,null,true)",[member]);
  assert.deepEqual(Object.fromEntries(Object.keys(progress).filter(k => k !== "member_years").map(k => [k,progress[k]])),{
    albums:3, tracks:2, ratings:5, reviews:1, decades:2, artists:2, artist_albums:2, completed_albums:2,
    perfect_album:1, active_days:3, active_months:3, founding:1, top_ten:0, games:2, perfect_game:1,
    number_ones:2, imports:0, pre_1960:1, both_centuries:2
  });
  assert.ok(progress.member_years >= 1);
});

test("guest, anonymous member, second member and administrator have separate permissions", async t => {
  const db = await setup(t);
  await definition(db,"fixture-open","founding",1);
  await definition(db,"fixture-secret-unearned","tracks",3,{secret:true});
  await definition(db,"fixture-secret-earned","founding",1,{secret:true});
  await definition(db,"fixture-hidden","founding",1,{state:"hidden"});
  await definition(db,"fixture-preview","founding",1,{state:"admin_preview"});
  await asRole(db,member);
  assert.deepEqual(await self(db,"room"),{available:false});
  await assert.rejects(manage(db,"list"),{code:"42501"});
  await assert.rejects(db.query("select * from bom_achievements.definitions"),{code:"42501"});
  await asRole(db,anonymous);
  await assert.rejects(self(db,"room"),{code:"42501"});
  await asRole(db,null,"anon");
  await assert.rejects(self(db,"room"),{code:"42501"});
  assert.deepEqual(await one(db,"select public.get_bom_achievement_showcase($1)",[member]),[]);
  await asRole(db,admin);
  assert.equal((await manage(db,"list")).items.length,5);
  assert.match((await manage(db,"preview",{key:"fixture-hidden"})).art,/^data:image\/png/);
  const report = await manage(db,"report",{limit:100});
  assert.equal(report.scanned,3);
  assert.deepEqual(report.criteria["fixture-hidden"],{eligible:1,pending:0,withoutAward:1});
  await assert.rejects(manage(db,"rollout",{confirm:"rollout",state:"live",reason:"Verify initial eligibility"}),/Review aggregate/);
  await manage(db,"rollout",{confirm:"rollout",state:"live",reason:"Verified initial eligibility",reportReviewed:true});
  await asRole(db,member);
  assert.deepEqual((await self(db,"room")).items.map(item=>item.key),["fixture-open","fixture-secret-earned"]);
  await assert.rejects(self(db,"grant",{key:"fixture-preview"}),{code:"22023"});
  await self(db,"favourite",{key:"fixture-open",enabled:true});
  await self(db,"showcase",{key:"fixture-open",enabled:true});
  await asRole(db,other);
  assert.equal((await self(db,"room",{member})).items[0].unlockedAt,null);
  assert.deepEqual(await self(db,"showcase",{key:"fixture-open",enabled:true,member}),{saved:false});
  const showcase = await one(db,"select public.get_bom_achievement_showcase($1)",[member]);
  assert.deepEqual(Object.keys(showcase[0]).sort(),["art","name"]);
  await asRole(db,member);
  await self(db,"showcase",{key:"fixture-open",enabled:false});
  assert.deepEqual(await one(db,"select public.get_bom_achievement_showcase($1)",[member]),[]);
  await asRole(db,admin);
  await manage(db,"revoke",{confirm:"revoke",key:"fixture-open",member,reason:"Test authorised correction"});
  await db.exec("reset role");
  await one(db,"select bom_achievements.refresh($1,true)",[member]);
  assert.ok(await one(db,"select revoked_at from bom_achievements.awards where user_id=$1 and achievement='fixture-open'",[member]));
  assert.equal(await one(db,"select count(*)::int from bom_achievements.audit"),2);
});

test("seasonal expiry preserves an award and private votes require approval and feature visibility", async t => {
  const db = await setup(t);
  const start = "2021-12-01T00:00:00Z";
  const end = "2022-01-01T00:00:00Z";
  await definition(db,"fixture-voting","christmas_vote",1,{start,end,year:2021});
  await definition(db,"fixture-expired","ratings",1,{start,end});
  await definition(db,"fixture-future","ratings",1,{start:"2099-12-01T00:00:00Z",end:"2100-01-01T00:00:00Z"});
  await db.exec(`
    insert into feature_settings values ('christmas-number-one','admin_preview');
    insert into christmas_number_one_years values (2021,'2021-12-01','{"sensitive":"cutoff"}','{"sensitive":"standings"}');
    insert into christmas_number_one_votes values (2021,'${member}','${rec}','2021-12-20');
    insert into albums (id,artist) values (1,'Act A');
    insert into ratings values ('${member}',1,7,'2021-12-31 23:59:59Z'),('${other}',1,7,'2022-01-01T00:00:00Z');
    update bom_achievements.settings set state='live',launched_at=now(),backfill_pending=true;
  `);
  await one(db,"select bom_achievements.run_batch(12)");
  await asRole(db,member);
  assert.deepEqual((await self(db,"room")).items.map(i=>i.key),["fixture-expired"]);
  await db.exec("reset role; update feature_settings set state='archived';");
  await one(db,"select bom_achievements.refresh($1,true)",[member]);
  await one(db,"select bom_achievements.run_batch(12)");
  await asRole(db,member);
  const room = await self(db,"room");
  assert.deepEqual(room.items.map(i=>i.key),["fixture-expired","fixture-voting"]);
  assert.ok(room.items.every(i => i.unlockedAt && !i.inTotal && i.retrospective));
  assert.doesNotMatch(JSON.stringify(room),/sensitive|cutoff|standings|canonical_recording_id/);
  await assert.rejects(db.query("select canonical_recording_id from christmas_number_one_votes"),{code:"42501"});
  await asRole(db,other);
  assert.deepEqual((await self(db,"room")).items,[]);
  await db.exec("reset role; update bom_achievements.definitions set state='archived' where key='fixture-expired';");
  await asRole(db,member);
  assert.equal((await self(db,"room")).items[0].state,"archived");
});

test("admin publishing validates criteria, artwork, version and immutable requirements", async t => {
  const db = await setup(t);
  await asRole(db,admin);
  const definition = { key:"new-definition", collection:"special", criterion:"ratings", name:"Fixture",
    description:"A fixture", requirement:"Rate an item", threshold:1, position:15, state:"admin_preview",
    edition:"permanent", secret:false, artwork:png, artworkMime:"image/png" };
  const result = await manage(db,"save",definition);
  assert.equal(result.version,1);
  const live = { ...definition, state:"live", version:1, confirm:"live", reason:"Approved fixture award" };
  await assert.rejects(manage(db,"save",{...live,criterion:"genres"}),/Admin Preview only/);
  await assert.rejects(manage(db,"save",{...live,artworkMime:"image/svg+xml"}),/Upload PNG or WebP/);
  await manage(db,"save",live);
  await assert.rejects(manage(db,"save",live),{code:"40001"});
  await assert.rejects(manage(db,"save",{...live,version:2,threshold:2}),/requirements are frozen/);
  const revised = await manage(db,"save",{...live,version:2,name:"Fixture revised",position:22});
  assert.equal(revised.position,22);
});

test("deduplicates verified imports and keeps prospective successes after attempt retention", async t => {
  const db = await setup(t);
  const release = "b0000000-0000-4000-8000-000000004001";
  const anotherRelease = "b0000000-0000-4000-8000-000000004002";
  const group = "b0000000-0000-4000-8000-000000009001";
  await db.exec(`
    insert into albums (id,artist,musicbrainz_release_id,musicbrainz_release_group_id,created_at,external_source,external_id) values
      (1,'An act','${release}','${group}','2024-09-01T01:00Z','musicbrainz','${release}'),
      (2,'An act','${anotherRelease}','${group}','2024-10-01T01:00Z','musicbrainz','${anotherRelease}');
    insert into remote_album_import_attempts values
      (1,'${member}','${release}','${group}','2024-09-01',null,'started'),
      (2,'${member}','${anotherRelease}','${group}','2024-10-01',null,'started'),
      (3,'${other}','${release}','${group}','2024-10-01',null,'started'),
      (4,'${other}','${anotherRelease}','${group}','2024-10-01',null,'started');
    update remote_album_import_attempts set outcome='succeeded',completed_at='2024-11-01' where id in (1,2,3);
    update remote_album_import_attempts set outcome='already_exists',completed_at='2024-11-01' where id = 4;
  `);
  assert.equal(await one(db,"select count(*)::int from bom_achievements.imports"),1);
  assert.equal((await one(db,"select bom_achievements.metrics($1,null,null,false)",[member])).imports,1);
  assert.equal((await one(db,"select bom_achievements.metrics($1,null,null,false)",[other])).imports,0);
  await db.exec("delete from remote_album_import_attempts");
  assert.equal((await one(db,"select bom_achievements.metrics($1,null,null,false)",[member])).imports,1);
});

test("repeated backfill pages preserve eligible awards, and room archival still allows consent withdrawal", async t => {
  const db = await setup(t);
  await definition(db,"fixture-founders","founding",1);
  await asRole(db,admin);
  const first = await manage(db,"report",{limit:1});
  const second = await manage(db,"report",{limit:1,cursor:first.cursor});
  assert.equal(first.scanned,1);
  assert.equal(second.scanned,1);
  assert.notEqual(first.cursor,second.cursor);
  assert.equal(first.criteria["fixture-founders"].pending,1);
  assert.deepEqual(second.criteria,{});
  await manage(db,"rollout",{confirm:"rollout",state:"live",reason:"Synthetic eligibility reviewed",reportReviewed:true});
  await db.exec("reset role");
  for (let i = 0; i < 6; i++) await one(db,"select bom_achievements.run_batch(1)");
  assert.equal(await one(db,"select count(*)::int from bom_achievements.awards"),1);
  await asRole(db,member);
  await self(db,"showcase",{key:"fixture-founders",enabled:true});
  await asRole(db,admin);
  await manage(db,"recalculate",{confirm:"recalculate",reason:"Repeat synthetic backfill"});
  await db.exec("reset role");
  for (let i = 0; i < 6; i++) await one(db,"select bom_achievements.run_batch(1)");
  assert.equal(await one(db,"select count(*)::int from bom_achievements.awards"),1);
  await asRole(db,admin);
  await manage(db,"rollout",{confirm:"rollout",state:"archived",reason:"Preserve the earned collection"});
  await asRole(db,member);
  assert.equal((await self(db,"room")).items.length,1);
  assert.equal((await self(db,"withdraw_showcase")).saved,true);
  await asRole(db,null,"anon");
  assert.deepEqual(await one(db,"select public.get_bom_achievement_showcase($1)",[member]),[]);
});
