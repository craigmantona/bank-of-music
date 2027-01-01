import {readFile,writeFile} from 'node:fs/promises';
import {validatePilot,createClient,runBatch} from './enrichment.mjs';
const rows=JSON.parse(await readFile(new URL('./pilot.json',import.meta.url),'utf8'));
validatePilot(rows);
if(!process.argv.includes('--live')) {
  console.log('Validated 130 candidates. No provider calls or database changes. Use --live to run a bounded read-only batch.');
} else {
  const dest=process.argv[process.argv.indexOf('--live')+1];
  if(!dest || dest.startsWith('-')) throw Error('Supply a new output filename after --live');
  const result=await runBatch(rows,createClient(),{limit:10});
  await writeFile(dest,JSON.stringify(result,null,2),{flag:'wx'});
  console.log(JSON.stringify({attempted:result.attempted,states:Object.values(result.results).map(r=>r.state)}));
}
