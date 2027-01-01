import test from 'node:test';
import assert from 'node:assert/strict';
import {compileCandidates} from '../../prototypes/behind-the-music/ingestion.mjs';
import {freshDatabase,ingest,isolatedRehearsal,pilot,snapshot} from './behind-the-music-ingest.mjs';
const types={artist:'artist',album:'release-group',song:'recording'};
const fixture=()=>Object.fromEntries(pilot.map((r,i)=>{
 const id=r.mbid||(r.kind==='artist'?'11111111-1111-4111-8111-'+String(i+1).padStart(12,'0'):null);
 return [r.kind+':'+r.key,id?{state:'review',mbid:id,description:'Unreviewed external extract — do not keep',facts:r.kind==='artist'?[['Artist type','Group']]:r.kind==='album'?[['First released','2000']]:[['performer','Test contributor']],sources:[{provider:'MusicBrainz',url:'https://musicbrainz.org/'+types[r.kind]+'/'+id,license:'CC0 (core data)'}]}:{state:'review',reason:'No typed identity',facts:[],sources:[]}];
}));
test('exact pilot, explicit holds, no copied provider text or unlicensed sources',()=>{
 const raw=fixture(),key='artist:ABBA',d=raw[key];
 d.facts.push(['Genre (Wikidata Q1)','Rock'],['Tag','unlicensed'],['Area','<script>']);
 d.sources.push({provider:'Unknown',url:'https://example.com',license:'CC0'},{provider:'Wikidata',url:'https://www.wikidata.org/wiki/Q1',license:'CC0'},{provider:'Wikipedia contributors',url:'https://en.wikipedia.org/w/index.php?oldid=42',license:'CC BY-SA 4.0',licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/'});
 const c=compileCandidates(pilot,raw);
 assert.equal(c.length,130);assert.ok(c.some(r=>r.state==='identity-review'));assert.equal(c.find(r=>r.target==='146').entry,null);
 const a=c.find(r=>r.target==='ABBA');assert.equal(a.entry.description,'');assert.equal(a.wikiReference,true);assert.equal(a.entry.sources.length,3);assert.deepEqual(a.entry.facts,[['Artist type','Group'],['Genre (Wikidata Q1)','Rock']]);assert.ok(!JSON.stringify(c).includes('Unreviewed external extract'));
});
test('wrong typed ID, missing core attribution, unknown source fail closed',()=>{
 const raw=fixture(),r=pilot.find(x=>x.kind==='album'&&x.mbid),k=r.kind+':'+r.key;
 raw[k].mbid='11111111-1111-4111-8111-111111111111';assert.equal(compileCandidates(pilot,raw).find(x=>x.target===r.key).entry,null);
 raw[k]=fixture()[k];raw[k].sources=[];assert.equal(compileCandidates(pilot,raw).find(x=>x.target===r.key).entry,null);
});
test('isolated full pilot insert, rerun, storage and protected data',async()=>{
 const c=compileCandidates(pilot,fixture());const receipt=await isolatedRehearsal(c);assert.equal(receipt.inserted,c.filter(x=>x.entry).length);assert.equal(receipt.duplicateInsertions,0);assert.equal(receipt.gate,'hidden');assert.ok(receipt.protectedSentinels);assert.ok(receipt.incrementalRelationBytes>=0);
});
test('ingestor cannot edit, publish or touch catalogue/ratings/awards; non-hidden blocks insert and existing draft remains',async()=>{
 const db=await freshDatabase();
 try{
  const c=compileCandidates(pilot,fixture()),first=c.find(x=>x.entry).entry;
  await db.query('insert into bom_metadata_drafts(kind,entity_key,description,sources) values($1,$2,$3,$4::jsonb)',[first.kind,first.key,'Manual draft',JSON.stringify(first.sources)]);
  const before=await snapshot(db);assert.equal(await ingest(db,c),c.filter(x=>x.entry).length-1);
  assert.equal((await db.query('select description from bom_metadata_drafts where kind=$1 and entity_key=$2',[first.kind,first.key])).rows[0].description,'Manual draft');
  await db.exec('set role bom_metadata_ingestor;');
  for(const sql of ["update bom_metadata_drafts set description='bad'","insert into bom_metadata_published values('album','999',1,'bad','[]','[{}]')","update ratings set rating=1","delete from achievements","update albums set title='bad'","delete from songs","update bom_metadata_gate set mode='live'"])await assert.rejects(db.query(sql));
  await db.exec('reset role;');
  assert.deepEqual(await snapshot(db),before);
  await db.exec("update bom_metadata_gate set mode='live'");
  await assert.rejects(ingest(db,c),/hidden gate/);
 }finally{await db.close()}
});
