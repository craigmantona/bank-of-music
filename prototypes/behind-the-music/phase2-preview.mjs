import {readFile,writeFile} from 'node:fs/promises';
import {catalogueDraft} from './enrichment.mjs';
const rows=JSON.parse(await readFile(new URL('./pilot.json',import.meta.url),'utf8'));
const js=await readFile(new URL('../../bom-behind-the-music.js',import.meta.url),'utf8');
const css=await readFile(new URL('../../bom-behind-the-music.css',import.meta.url),'utf8');
const examples=rows.filter(r=>catalogueDraft(r).state==='editorial-example').map(r=>({...r,draft:catalogueDraft(r)}));
const safe=JSON.stringify(examples).replace(/</g,'\\u003c');
const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BOM Behind the Music – Phase 2</title><style>
:root{color-scheme:dark;font-family:Arial,sans-serif;background:#0b0f1a;color:#f2f4ff}*{box-sizing:border-box}body{margin:0;background:linear-gradient(140deg,#1b1233,#0b0f1a 50%)}main{max-width:880px;margin:auto;padding:22px 16px}header{color:#cda7ff;font-weight:bold;letter-spacing:.08em}article{border:1px solid #463461;background:#0f1630;border-radius:18px;padding:22px;margin:14px 0}h1{font-size:clamp(26px,5vw,40px);margin:.5rem 0}p{line-height:1.5}select,button,textarea{background:#151c36;color:#f2f4ff;border:1px solid #68558a;border-radius:8px;font:inherit;padding:10px;min-height:44px}select{max-width:100%}a{color:#bd9eff}.ratings{display:flex;gap:16px;flex-wrap:wrap;color:#cfd3ea}.ratings span{padding:10px;border:1px solid #453768;border-radius:8px}.subtle{color:#cfd3ea;font-size:.92rem}.demo-label{color:#ff78b7} ${css}</style></head><body><main><header>BANK OF MUSIC</header><h1>Behind the Music</h1><p class="demo-label">Phase 2 · isolated editorial preview</p><label for="choose">Choose a detail page</label> <select id="choose"></select><div id="detail"></div><p class="subtle">Ratings are illustrative placeholders. Draft changes are local to this preview and never affect BOM.</p></main><script id="records" type="application/json">${safe}</script><script>${js}</script><script>
const examples=JSON.parse(document.getElementById('records').textContent),choose=document.getElementById('choose'),detail=document.getElementById('detail'),drafts=new Map();
window.BOM_METADATA_ENABLED=true;
for(let i=0;i<examples.length;i++){const o=document.createElement('option');o.value=i;o.textContent=examples[i].kind+': '+examples[i].title;choose.append(o);}
function show(){const r=examples[+choose.value];const article=document.createElement('article'),title=document.createElement('h1');title.textContent=r.title;const artist=document.createElement('p');artist.textContent=r.artist;const rating=document.createElement('div');rating.className='ratings';rating.innerHTML='<span>Community rating —</span><span>Your rating —</span>';article.append(title,artist,rating);detail.replaceChildren(article);
const entry={...r.draft,revision:1};const key=r.kind+':'+r.key;
const old=drafts.get(key)||entry;
window.BOMBehindTheMusic.mount(detail,{kind:r.kind,key:r.kind==='artist'?r.mbid:r.key,admin:true,invoke:async body=>{if(body.action==='read')return{mode:'live',entry};if(body.action==='draft')return{mode:'admin_preview',entry:drafts.get(key)||old};const current=drafts.get(key)||old;if(body.revision!==current.revision)return{error:'Conflict'};const saved={...current,description:body.description,revision:current.revision+1};drafts.set(key,saved);return{revision:saved.revision};}});}
choose.addEventListener('change',show);show();
</script></body></html>`;
await writeFile(process.argv[2],html);
