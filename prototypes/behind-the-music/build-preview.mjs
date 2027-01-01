import {readFile,writeFile} from 'node:fs/promises';
import {catalogueDraft,validatePilot} from './enrichment.mjs';
const rows=JSON.parse(await readFile(new URL('./pilot.json',import.meta.url),'utf8'));
validatePilot(rows);
const payload=JSON.stringify(rows.map(r=>({...r,draft:catalogueDraft(r)}))).replace(/</g,'\\u003c');
const html=(await readFile(new URL('./preview-template.html',import.meta.url),'utf8')).replace('__PAYLOAD__',()=>payload);
const target=process.argv[2];if(!target)throw Error('Specify output HTML path');await writeFile(target,html);
