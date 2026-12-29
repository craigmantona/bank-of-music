// Credential-free, provider-only rehearsal. Deliberately no Supabase client,
// production secrets, import path, or persistent network access.
import {mkdir,writeFile} from "node:fs/promises";
import {londonDate,releaseWindow,runWeekly} from "./lib/weekly-new-releases.mjs";
const window=releaseWindow({today:londonDate(),weekStart:"2026-12-28"});
const report={window,mode:"provider_only_rehearsal",coverage_complete:false,rows:[],additions:0};
let last=0,calls=0;
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function get(path){
  if(++calls>100)throw new Error("Rehearsal MusicBrainz request budget reached");
  await sleep(Math.max(0,last+1200-Date.now()));
  last=Date.now();
  const response=await fetch("https://musicbrainz.org/ws/2"+path,{
    signal:AbortSignal.timeout(15000),
    headers:{Accept:"application/json","User-Agent":"BankOfMusic/1.0 (https://thebankofmusic.com/)"}});
  if(!response.ok){
    await response.body?.cancel();
    throw new Error("MusicBrainz HTTP "+response.status+"; no retry in rehearsal");
  }
  return response.json();
}
async function artworkAvailable(cover){
  try {
    const response=await fetch(cover,{method:"HEAD",signal:AbortSignal.timeout(10000)});
    return response.ok && /^image\//i.test(response.headers.get("content-type")||"");
  } catch {return false;}
}
try{
  await runWeekly({get,window,albums:[],excluded:new Set(),artworkAvailable,apply:false,report,
    maxChecks:40,insert:()=>{throw new Error("Rehearsal must never write");},
    storageCheck:()=>{throw new Error("Rehearsal must never access a database");}});
}catch(error){
  report.error=String(error.message).slice(0,200);process.exitCode=1;
}finally{
  report.requests=calls;
  report.counts=Object.fromEntries([...new Set(report.rows.map(r=>r.status))].map(status=>[status,report.rows.filter(r=>r.status===status).length]));
  await mkdir("outputs/weekly-new-releases",{recursive:true});
  await writeFile("outputs/weekly-new-releases/rehearsal.json",JSON.stringify(report,null,2)+"\n");
  // Print the bounded public metadata report so a subsequent read-only BOM
  // catalogue reconciliation does not require publishing secret-bearing artifacts.
  console.log("WEEKLY_REHEARSAL_REPORT "+JSON.stringify(report));
}
