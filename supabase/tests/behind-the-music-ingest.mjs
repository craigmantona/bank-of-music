// Local ephemeral PGlite only. No connection string, secrets, uploads or production writes.
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import {compileCandidates,summarise} from '../../prototypes/behind-the-music/ingestion.mjs';
import {createClient,runBatch,validatePilot} from '../../prototypes/behind-the-music/enrichment.mjs';
import assert from 'node:assert/strict';
const read=name=>readFile(new URL('../../prototypes/behind-the-music/'+name,import.meta.url),'utf8');
export const pilot=JSON.parse(await read('pilot.json'));
export async function freshDatabase(){
 const db=new PGlite();
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
 create table profiles(id uuid primary key,is_admin boolean);
 create table ratings(id int primary key,rating int);insert into ratings values(1,9);
 create table achievements(id int primary key);insert into achievements values(1);
 create table albums(id int primary key,title text);insert into albums values(1,'Catalogue sentinel');
 create table songs(id int primary key,title text);insert into songs values(1,'Track sentinel');`);
 await db.exec(await read('phase2-schema.sql'));
 await db.exec(await read('phase3-ingest.sql'));
 await db.exec(`insert into bom_metadata_drafts(kind,entity_key,description,sources) values('album','1','Existing editorial draft','[{"provider":"Existing"}]');
 insert into bom_metadata_published values('album','1',1,'Existing publication','[]','[{"provider":"Existing"}]');`);
 return db;
}
export async function ingest(db,candidates){
 const entries=candidates.filter(c=>c.entry).map(c=>c.entry);
 if(candidates.length!==130)throw Error('Expected exact 130-target pilot');
 // Transaction and constrained role. No updates even when provider content changes.
 let inserted=0;
 await db.exec('begin; set local role bom_metadata_ingestor;');
 try{
  const gate=(await db.query('select mode from public.bom_metadata_gate where singleton')).rows[0]?.mode;
  if(gate!=='hidden')throw Error('Ingest rehearsal requires hidden gate');
  const size=(await db.query('select pg_database_size(current_database())::int as size')).rows[0].size;
  if(size>=300000000)throw Error('Storage safety threshold');
  for(const e of entries){
   const r=await db.query(`insert into public.bom_metadata_drafts(kind,entity_key,description,facts,sources) values($1,$2,$3,$4::jsonb,$5::jsonb) on conflict do nothing returning kind,entity_key`,[e.kind,e.key,e.description,JSON.stringify(e.facts),JSON.stringify(e.sources)]);
   inserted+=r.rows.length;
  }
  await db.exec('commit;');
 }catch(error){await db.exec('rollback;');throw error;}
 return inserted;
}
export async function snapshot(db){
 return (await db.query(`select (select jsonb_agg(r) from ratings r) as ratings,(select jsonb_agg(a) from achievements a) as achievements,(select jsonb_agg(a) from albums a) as albums,(select jsonb_agg(s) from songs s) as songs,(select jsonb_agg(p) from bom_metadata_published p) as published,(select mode from bom_metadata_gate where singleton) as gate,(select count(*)::int from bom_metadata_audit) as audit`)).rows[0];
}
export async function isolatedRehearsal(candidates){
 const db=await freshDatabase();
 try{
 const before=await snapshot(db);
 const size=()=>db.query("select pg_total_relation_size('bom_metadata_drafts')::int as bytes");
 const baseline=(await size()).rows[0].bytes;
 const inserted=await ingest(db,candidates);
 const again=await ingest(db,candidates);
 const after=await snapshot(db);
 assert.deepEqual(after,before);assert.equal(again,0);assert.equal(inserted,candidates.filter(c=>c.entry).length);
 const stored=(await db.query("select count(*)::int as n, count(*) filter(where description<>'')::int as text_count from bom_metadata_drafts where entity_key<>'1'")).rows[0];
 assert.equal(stored.n,inserted);
 const measured=(await size()).rows[0].bytes-baseline;
 return {inserted,duplicateInsertions:again,stored,incrementalRelationBytes:measured,gate:after.gate,protectedSentinels:true,counts:summarise(candidates)};
 }finally{await db.close();}
}
if(process.argv.includes('--live-read-only')){
 validatePilot(pilot);
 const get=createClient({maxRequests:600});
 const cache=new Map();
 const cached=async url=>{const key=String(url);if(cache.has(key))return cache.get(key);const result=await get(url);cache.set(key,result);return result;};
 const raw=await runBatch(pilot,cached,{limit:130});
 const candidates=compileCandidates(pilot,raw.results);
 const result=await isolatedRehearsal(candidates);
 console.log('BTM_INGEST_SUMMARY '+JSON.stringify({attempted:raw.attempted,...result,distinctProviderRequests:cache.size}));
 for(const row of candidates)console.log('BTM_INGEST_ROW '+JSON.stringify({kind:row.kind,target:row.target,state:row.state,reason:row.reason,factCount:row.entry?.facts.length??0,editorial:!!row.entry?.description,wikiReference:row.wikiReference,sources:row.entry?.sources.map(s=>s.url)??[]}));
 if(raw.attempted!==130||candidates.some(c=>['retry','not-attempted'].includes(c.state)))process.exitCode=1;
}
