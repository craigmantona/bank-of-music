import { mkdir, writeFile, appendFile } from "node:fs/promises";
import { londonDate, releaseWindow, runWeekly } from "./lib/weekly-new-releases.mjs";

const env=process.env;
if (env.WEEKLY_RELEASE_DISCOVERY_ENABLED!=="true" || env.ALBUM_DISCOVERY_KILL_SWITCH!=="false") {
  console.log("Weekly releases disabled; no credentials or network used.");
  process.exit(0);
}
const apply=env.WEEKLY_RELEASE_APPLY==="true";
if (apply && env.WEEKLY_RELEASE_IMPORT_ENABLED!=="true") throw new Error("Import approval gate is closed");
const url=String(env.SUPABASE_URL||"").replace(/\/$/,"");
const key=env.SUPABASE_SERVICE_ROLE_KEY;
if (!/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) || !key || !env.MUSICBRAINZ_CONTACT_EMAIL)
  throw new Error("Required existing project credentials/contact not configured");
const window=releaseWindow({today:londonDate(),weekStart:env.WEEKLY_RELEASE_WEEK_START || undefined,catchUp:env.WEEKLY_RELEASE_CATCHUP==="true"});
const report={window,mode:apply?"import":"dry_run",rows:[],coverage_complete:false,additions:0};
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function request(path,options={}) {
  const response=await fetch(url+path,{...options,signal:AbortSignal.timeout(15000),
    headers:{apikey:key,Authorization:`Bearer ${key}`,"Content-Type":"application/json",...options.headers}});
  if (!response.ok) throw new Error(`Database request failed: ${response.status}`);
  return response.json();
}
const rpc=(name,body)=>request("/rest/v1/rpc/"+name,{method:"POST",body:JSON.stringify(body)});
async function all(table,select,order) {
  const rows=[];
  for(let offset=0;offset<20000;offset+=500){
    const page=await request(`/rest/v1/${table}?select=${select}&order=${order}&limit=500&offset=${offset}`);
    if (!Array.isArray(page)) throw new Error("Invalid catalogue response");
    rows.push(...page);
    if(page.length<500)return rows;
  }
  throw new Error("Catalogue read budget reached; no import attempted");
}
let last=0,calls=0;
async function get(path) {
  if(++calls>160)throw new Error("MusicBrainz request budget reached");
  await sleep(Math.max(0,last+1100-Date.now()));
  for(let attempt=0;attempt<5;attempt++){
    const wait=await rpc("claim_member_musicbrainz_slot",{p_retry_after_seconds:null});
    if(!Number.isFinite(wait)||wait<0||wait>10000)throw new Error("MusicBrainz coordinator unavailable");
    if(wait===0)break;
    if(attempt===4)throw new Error("MusicBrainz coordinator busy; retry next run");
    await sleep(wait+100);
  }
  last=Date.now();
  const result=await fetch("https://musicbrainz.org/ws/2"+path,{signal:AbortSignal.timeout(12000),
    headers:{Accept:"application/json","User-Agent":`BankOfMusic/1.0 (${env.MUSICBRAINZ_CONTACT_EMAIL})`}});
  if(!result.ok){
    await result.body?.cancel();
    if([429,503].includes(result.status)){
      const retry=result.headers.get("retry-after");
      const seconds=retry && /^\d+$/.test(retry)?Number(retry):60;
      await rpc("claim_member_musicbrainz_slot",{p_retry_after_seconds:Math.max(1,Math.min(86400,seconds))});
    }
    throw new Error(`MusicBrainz temporarily unavailable (HTTP ${result.status})`);
  }
  return result.json();
}
async function artworkAvailable(cover) {
  try {
    const result=await fetch(cover,{method:"HEAD",signal:AbortSignal.timeout(10000)});
    return result.ok && /^image\//i.test(result.headers.get("content-type")||"");
  } catch {return false;}
}
try {
  const albums=await all("albums","id,title,artist,is_deleted,musicbrainz_release_id,musicbrainz_release_group_id,external_source,external_id","id");
  const exclusions=await all("catalogue_release_group_exclusions","musicbrainz_release_group_id","musicbrainz_release_group_id");
  await runWeekly({get,window,albums,excluded:new Set(exclusions.map(e=>e.musicbrainz_release_group_id)),artworkAvailable,
    apply,report,storageCheck:()=>rpc("weekly_release_storage_bytes",{}),insert:async (album,tracks)=>{
      // Re-check exclusions immediately before the existing transactional insert.
      const excluded=await request(`/rest/v1/catalogue_release_group_exclusions?select=musicbrainz_release_group_id&musicbrainz_release_group_id=eq.${album.musicbrainz_release_group_id}&limit=1`);
      if(excluded.length)return {status:"needs_correction",reason:"catalogue_exclusion"};
      const outcome=await rpc("admin_add_catalogue_album",{p_album:album,p_tracks:tracks});
      return outcome;
    }});
} catch(error) {
  report.error=String(error.message).slice(0,200);
  process.exitCode=1;
} finally {
  const counts={};
  for(const row of report.rows)counts[row.status]=(counts[row.status]||0)+1;
  report.counts=counts;
  report.additions=counts.added||0;
  if(report.storage?.warning) console.warn("::warning::Database storage above 350 MiB");
  await mkdir("outputs/weekly-new-releases",{recursive:true});
  await writeFile("outputs/weekly-new-releases/report.json",JSON.stringify(report,null,2)+"\n");
  const summary=`## Weekly New Releases: ${window.start} to ${window.end}\nMode: ${report.mode}; complete discovery: ${report.coverage_complete}; provider total: ${report.total??"unknown"}; outcomes: ${JSON.stringify(counts)}.\n${report.error?"Run interrupted; see report.":""}\n`;
  console.log(summary);
  if(env.GITHUB_STEP_SUMMARY)await appendFile(env.GITHUB_STEP_SUMMARY,summary);
}
