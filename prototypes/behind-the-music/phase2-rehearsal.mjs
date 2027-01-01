// One-off read-only PR rehearsal. Never reads environment secrets or writes to a database.
import {readFile} from 'node:fs/promises';
import {validatePilot,createClient,runBatch} from './enrichment.mjs';
const rows=JSON.parse(await readFile(new URL('./pilot.json',import.meta.url),'utf8'));
validatePilot(rows);
const raw=await runBatch(rows,createClient({maxRequests:600}),{limit:130});
const report=rows.map(({key,kind,title})=>{
 const d=raw.results[kind+':'+key];
 return {kind,key,title,state:!d?'not-attempted':d.state==='retry'?'retry':d.mbid?'matched-review':'identity-review',reason:d?.reason??null,descriptionChars:d?.description?.length??0,factCount:d?.facts?.length??0,genres:d?.facts?.filter(([k])=>k.startsWith('Genre')).length??0,sources:d?.sources?.map(({provider,url,license})=>({provider,url,license}))??[]};
});
const counts={};for(const row of report) counts[row.state]=(counts[row.state]??0)+1;
console.log('BTM_REHEARSAL_SUMMARY '+JSON.stringify({attempted:raw.attempted,counts,descriptionDrafts:report.filter(r=>r.descriptionChars>0).length,genreDrafts:report.filter(r=>r.genres>0).length}));
for(const row of report) console.log('BTM_REHEARSAL_ROW '+JSON.stringify(row));
// All excerpts remain transient review drafts, never emitted to a public workflow log.
if(raw.attempted!==130||report.some(r=>r.state==='retry')) process.exitCode=1;
