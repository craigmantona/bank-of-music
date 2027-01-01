// Offline candidate compiler. No credentials, production network or database writes.
import {mbid,validatePilot,catalogueDraft} from './enrichment.mjs';
const types={artist:'artist',album:'release-group',song:'recording'};
const credits=new Set(['producer','performer','instrument','vocal','engineer','mix']);
const core={artist:new Set(['Artist type','Area','Start / birth']),album:new Set(['First released','Release type']),song:credits};
const bytes=value=>Buffer.byteLength(typeof value==='string'?value:JSON.stringify(value));
const validKey=(kind,key)=>kind==='artist'?mbid(key):/^[1-9][0-9]{0,15}$/.test(key);
const clean=value=>typeof value==='string'&&value.trim()&&value.length<=250&&!/[\u0000-\u001f<>]/.test(value);
export function compileCandidates(rows,results) {
 validatePilot(rows);
 const candidates=rows.map(row=>{
  const d=results[row.kind+':'+row.key];
  const rejected=reason=>({kind:row.kind,target:String(row.key),state:'identity-review',reason,entry:null,wikiReference:false});
  if(!d||d.state==='retry')return {...rejected(d?.state==='retry'?'Provider interrupted':'Not attempted'),state:d?'retry':'not-attempted'};
  const key=row.kind==='artist'?String(d.mbid??''):String(row.key);
  const url='https://musicbrainz.org/'+types[row.kind]+'/'+d.mbid;
  if(d.state!=='review'||!mbid(d.mbid)||(row.mbid&&d.mbid!==row.mbid)||!validKey(row.kind,key)||!d.sources?.some(s=>s.provider==='MusicBrainz'&&s.url===url&&s.license==='CC0 (core data)'))return rejected(d.reason?'Provider identity requires review':'Invalid typed identity or core source');
  const sources=[{provider:'MusicBrainz',url,license:'CC0 (core data)',licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/'}];
  const wd=d.sources.find(s=>s.provider==='Wikidata'&&s.license==='CC0'&&/^https:\/\/www\.wikidata\.org\/wiki\/Q[1-9]\d*$/.test(s.url));
  if(wd)sources.push({provider:'Wikidata',url:wd.url,license:'CC0',licenseUrl:'https://creativecommons.org/publicdomain/zero/1.0/'});
  const wiki=wd&&d.sources.find(s=>s.provider==='Wikipedia contributors'&&s.license==='CC BY-SA 4.0'&&s.licenseUrl==='https://creativecommons.org/licenses/by-sa/4.0/'&&/^https:\/\/en\.wikipedia\.org\/w\/index\.php\?oldid=[1-9]\d*$/.test(s.url));
  if(wiki)sources.push({provider:'Wikipedia contributors',url:wiki.url,license:'CC BY-SA 4.0',licenseUrl:wiki.licenseUrl,note:'Editorial research reference only; no article text stored.'});
  const facts=[];
  for(const f of Array.isArray(d.facts)?d.facts:[]){
   if(!Array.isArray(f)||f.length!==2||!clean(f[0])||!clean(f[1]))continue;
   if(!core[row.kind].has(f[0])&&!(wd&&/^Genre \(Wikidata Q[1-9]\d*\)$/.test(f[0])))continue;
   if(facts.some(x=>x[0]===f[0]&&x[1]===f[1]))continue;
   if(facts.length<40&&bytes([...facts,f])<=3800)facts.push(f);
  }
  // Original, already sourced editorial samples only; do not copy Wikipedia extracts.
  const example=catalogueDraft(row);
  let description='';
  if(example.state==='editorial-example'){
   const official=example.sources.find(s=>s.provider==='The Beatles official website');
   if(official){description=example.description;sources.push(official);}
  }
  // Store facts for editorial review, never label a generated fact list a song story.
  if(bytes(description)>2400||bytes(sources)>3800)throw Error('Candidate exceeds envelope');
  return {kind:row.kind,target:String(row.key),state:'matched-review',reason:null,wikiReference:!!wiki,providerExcerptAvailable:!!d.description,entry:{kind:row.kind,key,description,facts,sources}};
 });
 const seen=new Set();
 for(const c of candidates){if(!c.entry)continue;const k=c.entry.kind+':'+c.entry.key;if(seen.has(k))throw Error('Duplicate resolved key');seen.add(k);}
 return candidates;
}
export function summarise(candidates){
 const counts={};for(const c of candidates){const a=counts[c.kind]??={targets:0,matched:0,withFacts:0,withGenres:0,withEditorialText:0,wikiReferences:0,withProviderExcerpt:0,held:0,retry:0};a.targets++;if(c.entry){a.matched++;if(c.entry.facts.length)a.withFacts++;if(c.entry.facts.some(([k])=>k.startsWith('Genre (')))a.withGenres++;if(c.entry.description)a.withEditorialText++;if(c.wikiReference)a.wikiReferences++;if(c.providerExcerptAvailable)a.withProviderExcerpt++;}else{a.held++;if(c.state==='retry'||c.state==='not-attempted')a.retry++;}}
 return counts;
}
