// Isolated read-only enrichment prototype. No database credentials or write endpoints.
import { setTimeout as sleep } from 'node:timers/promises';
export const mbid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
const norm = value => String(value ?? '').normalize('NFKC').toLowerCase().trim().replace(/[’‘]/g, "'").replace(/\s+/g,' ');
const same = (a,b) => norm(a) === norm(b);
const types = {artist:'artist',album:'release-group',song:'recording'};
const source = (type,id) => ({provider:'MusicBrainz',url:'https://musicbrainz.org/'+type+'/'+id,license:'CC0 (core data)'});
const creditNames = entity => (entity['artist-credit'] || []).map(c=>c.artist?.name || c.name).filter(Boolean);
const hasCredit = (entity,artist) => creditNames(entity).length===1 && same(creditNames(entity)[0],artist);
const wdId = entity => {
  const ids = [...new Set((entity.relations || []).filter(r=>r.type==='wikidata').map(r=>r.url?.resource?.match(/^https?:\/\/www\.wikidata\.org\/wiki\/(Q[1-9]\d*)$/)?.[1]).filter(Boolean))];
  return ids.length===1 ? ids[0] : null;
};
export function validatePilot(rows) {
  const count = kind => rows.filter(r=>r.kind===kind).length;
  if(count('artist')!==10 || count('album')!==20 || count('song')!==100 || rows.length!==130) throw Error('Pilot must be 10 / 20 / 100');
  if(new Set(rows.map(r=>r.kind+':'+r.key)).size!==130) throw Error('Duplicate key');
  const albums=rows.filter(r=>r.kind==='album');
  for(const album of albums) {
    if(rows.filter(r=>r.kind==='song'&&r.albumKey===album.key).length!==5) throw Error('Five tracks per album required');
    if(!rows.some(r=>r.kind==='artist'&&r.artist===album.artist)) throw Error('Orphan album');
  }
  for(const row of rows) if(!types[row.kind] || !row.key || !row.title || !row.artist || (row.mbid && !mbid(row.mbid))) throw Error('Invalid target');
  return true;
}
// Editorial examples: original factual prose, not copied provider text; still require owner review.
const editorialExamples = {
  'artist:The Beatles': {
    description:'John, Paul, George and Ringo became the core of The Beatles. The group recorded together for the final time while making Abbey Road, although Let It Be reached listeners afterwards.',
    url:'https://www.thebeatles.com/abbey-road-anniversary-editions-out-now'
  },
  'album:146': {
    description:'Abbey Road arrived in September 1969. It was the last album the group made together, even though Let It Be appeared later. Its now-famous crossing photograph was taken just outside the London studio.',
    url:'https://www.thebeatles.com/abbey-road'
  },
  'song:4377': {
    description:'George Harrison began writing Something in 1968, when work on the White Album was nearing completion. The Beatles refined it during the 1969 sessions; it later appeared on Abbey Road.',
    url:'https://www.thebeatles.com/something-0'
  }
};
export function catalogueDraft(row) {
  let description, facts=[];
  if(row.kind==='artist') {
    description = row.cached ? row.title+' is recorded in the existing MusicBrainz artist cache as '+(row.cached.type==='Group'?'a group':'an individual artist')+(row.cached.area?' associated with '+row.cached.area:'')+'.' : 'Artist background has not yet been verified.';
    if(row.cached?.begin) facts.push(['MusicBrainz start / birth',row.cached.begin]);
    if(row.cached?.end) facts.push(['MusicBrainz end / death',row.cached.end]);
  } else if(row.kind==='album') {
    description = row.title+' is listed in BOM under '+row.artist+'.'+(row.date?' Catalogue release date: '+row.date+'.':'');
    facts.push(['Track occurrences with MusicBrainz IDs',String(row.trackCount)]);
  } else {
    description = row.title+' is listed in BOM under '+row.artist+'.';
    if(row.position!=null) facts.push(['Track position',String(row.position)]);
    if(row.duration>0) facts.push(['Duration',Math.floor(row.duration/60000)+':'+String(Math.floor(row.duration/1000)%60).padStart(2,'0')]);
  }
  const sources=row.mbid?[source(types[row.kind],row.mbid)]:[];
  const example=editorialExamples[row.kind+':'+row.key];
  if(example) {
    sources.push({provider:'The Beatles official website',url:example.url,license:'Original BOM paraphrase of factual information'});
    return {description:example.description,facts,state:'editorial-example',sources,note:'Source-backed editorial example. Pending owner review; not published.'};
  }
  return {description,facts,state:'catalogue-only',sources,note:'Existing catalogue facts only; linked identifier is a candidate until checked.'};
}
// Serial, per-host delay; caller must coordinate with existing BOM imports before any production use.
export function createClient({fetcher=fetch,wait=sleep,now=Date.now,agent='BankOfMusicMetadataPilot/0.1 (https://www.thebankofmusic.com)',maxRequests=600}={}) {
  let requests=0; const last=new Map(); const allowed=new Set(['musicbrainz.org','www.wikidata.org','en.wikipedia.org']);
  return async function get(url) {
    const u=new URL(url);
    if(u.protocol!=='https:' || !allowed.has(u.hostname)||u.username||u.password||u.port) throw Error('Provider URL not allowed');
    for(let attempt=0;attempt<3;attempt++){
      if(requests>=maxRequests) throw Error('Request budget exhausted');
      const prior=last.get(u.hostname);
      if(prior!==undefined) await wait(Math.max(0,1200-(now()-prior)));
      last.set(u.hostname,now()); requests++;
      const response=await fetcher(u,{headers:{'User-Agent':agent,'Accept':'application/json'},redirect:'error',signal:AbortSignal.timeout(12000)});
      if(response.ok) return response.json();
      if(![429,503].includes(response.status)||attempt===2) throw Error('Provider HTTP '+response.status);
      const retry=response.headers.get('Retry-After');
      const ms=retry ? (/^\d+$/.test(retry)?Number(retry)*1000:Math.max(0,Date.parse(retry)-now())) : 2000*2**attempt;
      if(!Number.isFinite(ms)||ms>60000) throw Error('Provider requested deferred retry');
      await wait(Math.max(ms,1200));
    }
  };
}
const mburl=(kind,id,inc)=>'https://musicbrainz.org/ws/2/'+kind+'/'+id+'?fmt=json&inc='+encodeURIComponent(inc);
export async function enrich(row,get) {
  const review = reason => ({state:'review',reason,sources:[],facts:[],description:''});
  let id=row.mbid;
  if(row.kind==='artist'&&!id&&mbid(row.anchorGroup)) {
    const anchor=await get(mburl('release-group',row.anchorGroup,'artist-credits'));
    const credit=anchor['artist-credit']?.[0];
    if(anchor.id!==row.anchorGroup || !hasCredit(anchor,row.artist)||!mbid(credit?.artist?.id)) return review('Artist anchor ambiguous');
    id=credit.artist.id;
  }
  if(!mbid(id)) return review('No typed MusicBrainz ID; legacy ID requires manual resolution');
  const type=types[row.kind], inc=row.kind==='artist'?'url-rels':row.kind==='album'?'artist-credits+url-rels':'artist-credits+url-rels+artist-rels';
  const entity=await get(mburl(type,id,inc));
  if(entity.id!==id || !same(entity.title??entity.name,row.title) || (row.kind!=='artist'&&!hasCredit(entity,row.artist))) return review('Identifier/title/artist mismatch');
  const draft={state:'review',description:'',facts:[],sources:[source(type,id)],mbid:id,note:'Matched provider entity. Editorial approval required.'};
  const add=(label,value)=>{if(typeof value==='string'&&value.trim()) draft.facts.push([label,value.slice(0,250)]);};
  if(row.kind==='artist') {add('Artist type',entity.type);add('Area',entity.area?.name);add('Start / birth',entity['life-span']?.begin);}
  if(row.kind==='album') {add('First released',entity['first-release-date']);add('Release type',entity['primary-type']);}
  if(row.kind==='song') {
    if(entity.length>0 && row.duration>0 && Math.abs(entity.length-row.duration)>5000) return review('Recording duration mismatch');
    for(const rel of (entity.relations||[]).filter(r=>r.artist?.name && ['producer','performer','instrument','vocal','engineer','mix'].includes(r.type)).slice(0,20)) add(rel.type,rel.artist.name);
  }
  const qid=wdId(entity);
  if(qid) {
    // Use only cross-links, never free-text title searches. Verify returned Wikidata identity.
    const wd=await get('https://www.wikidata.org/wiki/Special:EntityData/'+qid+'.json');
    const item=wd.entities?.[qid];
    if(item?.id===qid) {
      draft.sources.push({provider:'Wikidata',url:'https://www.wikidata.org/wiki/'+qid,license:'CC0'});
      const genreIds=[...new Set((item.claims?.P136||[]).filter(c=>c.rank!=='deprecated').map(c=>c.mainsnak?.datavalue?.value?.id).filter(q=>/^Q[1-9]\d*$/.test(q||'')))].slice(0,12);
      for(const genre of genreIds) {
        const genreData=await get('https://www.wikidata.org/wiki/Special:EntityData/'+genre+'.json');
        const entry=genreData.entities?.[genre]; if(entry?.id===genre && entry.labels?.en?.value) add('Genre (Wikidata '+genre+')',entry.labels.en.value);
      }
      const title=item.sitelinks?.enwiki?.title;
      if(title) {
        const params=new URLSearchParams({action:'query',format:'json',formatversion:'2',prop:'extracts|pageprops|revisions',exintro:'1',explaintext:'1',rvprop:'ids',titles:title});
        const wiki=await get('https://en.wikipedia.org/w/api.php?'+params);
        const page=wiki.query?.pages?.[0], rev=page?.revisions?.[0]?.revid;
        if(page?.pageprops?.wikibase_item===qid && !Object.hasOwn(page.pageprops,'disambiguation') && Number.isSafeInteger(rev)&&typeof page.extract==='string') {
          // Review excerpts for exceptions, attribution and factual quality before publication.
          const full=page.extract.trim();
          draft.description=full.length<=600?full:full.slice(0,600).replace(/\s+\S*$/,'')+'…';
          draft.sources.push({provider:'Wikipedia contributors',url:'https://en.wikipedia.org/w/index.php?oldid='+rev,license:'CC BY-SA 4.0',licenseUrl:'https://creativecommons.org/licenses/by-sa/4.0/',note:full.length>600?'Excerpt shortened':'Intro excerpt'});
        }
      }
    }
  }
  return draft;
}
// Never publish a draft automatically. Retain existing results on transient failures.
export async function runBatch(rows,get,{limit=10,previous={}}={}) {
  if(!Number.isInteger(limit)||limit<1||limit>130) throw Error('Invalid batch size');
  const results={...previous}; let attempted=0;
  for(const row of rows) {
    const key=row.kind+':'+row.key;
    if(results[key]?.state==='review') continue;
    if(attempted>=limit) break;
    attempted++;
    try {results[key]=await enrich(row,get);}
    catch(e){results[key]={state:'retry',reason:String(e.message).slice(0,160)};break;}
  }
  return {attempted,results};
}
