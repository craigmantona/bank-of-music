import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const sql=await readFile(new URL('../../prototypes/behind-the-music/phase2-schema.sql',import.meta.url),'utf8');
test('isolated Postgres role matrix, hidden default, CAS and audit preserve published and rating data',async()=>{
 const db=new PGlite();
 try{
 await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
 alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
 alter default privileges in schema public grant all on functions to anon,authenticated,service_role;
 create table profiles(id uuid primary key,is_admin boolean);
 create table ratings(id integer primary key,rating integer);insert into ratings values(1,9);
 create table achievements(id integer primary key);insert into achievements values(1);
 insert into profiles values('10000000-0000-4000-8000-000000000001',true),('10000000-0000-4000-8000-000000000002',false);
 `);
 await db.exec(sql);
 await db.exec(`insert into bom_metadata_drafts(kind,entity_key,description,sources) values('album','1','Draft','[{"provider":"MusicBrainz"}]');
 insert into bom_metadata_published values('album','1',1,'Published','[]','[{"provider":"MusicBrainz"}]');`);
 for(const role of ['anon','authenticated']){
 await db.exec('set role '+role);
 await assert.rejects(db.query('select * from bom_metadata_drafts'));
 await assert.rejects(db.query('select * from bom_metadata_published'));
 await assert.rejects(db.query("select bom_metadata_save_draft('album','1',1,'bad','10000000-0000-4000-8000-000000000001')"));
 await db.exec('reset role');
 }
 await db.exec('set role service_role');
 const save=(id,rev)=>db.query('select bom_metadata_save_draft($1,$2,$3,$4,$5) as rev',['album','1',rev,'Changed',id]);
 assert.equal((await save('10000000-0000-4000-8000-000000000001',1)).rows[0].rev,null);
 await db.exec("reset role;update bom_metadata_gate set mode='admin_preview';set role service_role;");
 assert.equal((await save('10000000-0000-4000-8000-000000000002',1)).rows[0].rev,null);
 assert.equal((await save('10000000-0000-4000-8000-000000000001',1)).rows[0].rev,2);
 assert.equal((await save('10000000-0000-4000-8000-000000000001',1)).rows[0].rev,null);
 await assert.rejects(db.query("update bom_metadata_published set description='oops'"));
 await db.exec('reset role');
 assert.equal((await db.query('select description from bom_metadata_published')).rows[0].description,'Published');
 assert.equal((await db.query('select count(*)::int as n from bom_metadata_audit')).rows[0].n,1);
 assert.equal((await db.query('select rating from ratings')).rows[0].rating,9);
 assert.equal((await db.query('select count(*)::int as n from achievements')).rows[0].n,1);
 }finally{await db.close();}
});
