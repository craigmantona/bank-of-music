import test from "node:test";
import assert from "node:assert/strict";
import {releaseWindow,londonDate,discoverWeekly,runWeekly} from "../scripts/lib/weekly-new-releases.mjs";
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,"0")}`;
const credit=[{name:"Example Artist",artist:{id:id(1),name:"Example Artist"}}];
const group={id:id(2),title:"New music","primary-type":"EP","secondary-types":[],"first-release-date":"2027-01-01","artist-credit":credit};
const release={id:id(3),title:group.title,date:"2027-01-01",country:"GB",status:"Official","artist-credit":credit,
  "release-group":group,media:[{position:1,"track-count":2,tracks:[1,2].map(n=>({id:id(n+10),position:n,title:"Track "+n,recording:{id:id(n+20)}}))}]};
const window={start:"2026-12-28",end:"2027-01-03",through:"2027-01-01"};
function fixtures({groups=[group],details=release,albums=[],excluded=new Set(),cover=true,apply=false}={}){
  let inserts=0;
  const calls=[];
  const report={rows:[]};
  const params={get:async path=>{
    calls.push(path);
    if(path.startsWith("/release-group?"))return {count:groups.length,"release-groups":groups};
    if(path.startsWith("/release?"))return {"release-count":1,releases:[release]};
    return details;
  },window,albums,excluded,artworkAvailable:async()=>cover,apply,report,storageCheck:async()=>60*1024*1024,
  insert:async()=>{inserts++;return {status:"added",album_id:12,track_count:2};}};
  return {params,report,calls,inserts:()=>inserts};
}
test("UK dates and Monday catch-up handle year boundary and summer midnight",()=>{
  assert.equal(londonDate(new Date("2027-08-01T23:30:00Z")),"2027-08-02");
  assert.deepEqual(releaseWindow({today:"2027-01-01"}),window);
  assert.deepEqual(releaseWindow({today:"2027-01-04",catchUp:true}),{...window,through:"2027-01-03"});
  assert.throws(()=>releaseWindow({today:"2027-01-01",weekStart:"2027-01-02"}));
});
test("dry run qualifies EP with exact official artwork and complete occurrences; no write",async()=>{
  const f=fixtures();await runWeekly(f.params);
  assert.equal(f.report.rows[0].status,"ready");assert.equal(f.report.rows[0].track_count,2);assert.equal(f.inserts(),0);
});
test("approved mode calls only existing transactional insert and records count",async()=>{
  const f=fixtures({apply:true});await runWeekly(f.params);
  assert.equal(f.report.rows[0].status,"added");assert.equal(f.inserts(),1);
});
test("same group and legacy title/artist matches skip, deleted match is reviewed",async()=>{
  for(const album of [{musicbrainz_release_group_id:id(2),is_deleted:false},{title:"New Music",artist:"Example Artist",is_deleted:false},{musicbrainz_release_group_id:id(2),is_deleted:true}]){
    const f=fixtures({albums:[album],apply:true});await runWeekly(f.params);
    assert.equal(f.report.rows[0].status,album.is_deleted?"review":"already_exists");assert.equal(f.inserts(),0);assert.equal(f.calls.length,1);
  }
});
test("future release, excluded group, deluxe and missing artwork fail closed",async()=>{
  const scenarios=[{groups:[{...group,"first-release-date":"2027-01-02"}]},
    {excluded:new Set([id(2)])},{groups:[{...group,title:"New music (Deluxe)"}]},{cover:false}];
  for(const scenario of scenarios){const f=fixtures({...scenario,apply:true});await runWeekly(f.params);assert.equal(f.inserts(),0);assert.notEqual(f.report.rows[0].status,"added");}
});
test("incomplete track list or changed artist identity prevents import",async()=>{
  for(const details of [{...release,media:[{...release.media[0],"track-count":3}]},
    {...release,"artist-credit":[{name:"Other",artist:{id:id(99)}}]}]){
    const f=fixtures({details,apply:true});await runWeekly(f.params);assert.equal(f.inserts(),0);assert.equal(f.report.rows[0].status,"review");
  }
});
test("pagination reports truncated coverage rather than claiming completeness",async()=>{
  const got=await discoverWeekly({get:async()=>({count:2,"release-groups":[group]}),window,pageSize:1,maxPages:1});
  assert.equal(got.complete,false);assert.equal(got.total,2);
});
test("provider failure cannot authorize an insert",async()=>{
  const f=fixtures({apply:true});f.params.get=async()=>{throw new Error("503");};
  await assert.rejects(runWeekly(f.params),/503/);assert.equal(f.inserts(),0);
});
test("incomplete provider scan blocks write",async()=>{
  const f=fixtures({apply:true});f.params.get=async()=>({count:201,"release-groups":Array.from({length:50},(_,n)=>({...group,id:id(n+100)}))});
  await assert.rejects(runWeekly(f.params),/incomplete/);assert.equal(f.inserts(),0);
});

test("write mode refuses missing or over-limit storage status",async()=>{
  for(const storageCheck of [async()=>null,async()=>400*1024*1024,async()=>{throw new Error("RPC unavailable");}]){
    const f=fixtures({apply:true});f.params.storageCheck=storageCheck;
    await assert.rejects(runWeekly(f.params));assert.equal(f.inserts(),0);
  }
});
