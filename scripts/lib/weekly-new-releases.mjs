import { normaliseCatalogueText, resolveSelectedRelease, validateTrackOccurrences } from "../../supabase/functions/_shared/admin-catalogue.ts";

const DAY = 86400000;
const uuid = value => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value || "");
export function validDate(value) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value || "") && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}
const addDays = (date, days) => new Date(Date.parse(date) + days * DAY).toISOString().slice(0,10);
export function londonDate(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year:"numeric",month:"2-digit",day:"2-digit" }).format(now);
}
export function releaseWindow({today, weekStart, catchUp = false}) {
  if (!validDate(today)) throw new Error("Invalid current date");
  const monday = addDays(today, -((new Date(today).getUTCDay()+6)%7));
  const start = weekStart || (catchUp ? addDays(monday,-7) : monday);
  if (!validDate(start) || new Date(start).getUTCDay() !== 1 || start > monday || start < addDays(monday,-28))
    throw new Error("Week must be a Monday within the last four weeks");
  const end = addDays(start,6);
  return {start,end,through: today < end ? today : end};
}
const norm = normaliseCatalogueText;
const edition = /\b(deluxe|expanded|remaster(?:ed)?|anniversary|reissue|bonus tracks|special edition)\b/i;
const allowed = g => ["Album","EP"].includes(g?.["primary-type"]) &&
  Array.isArray(g["secondary-types"]) && g["secondary-types"].length === 0 &&
  !edition.test(g.title || "");
function base(g) {
  const credits = g?.["artist-credit"] || [];
  return {group_id:g.id,title:g.title,artist:credits.map(c=>(c.name || c.artist?.name || "")+(c.joinphrase || "")).join(""),
    date:g["first-release-date"],type:g["primary-type"],artist_id:credits.length===1?credits[0]?.artist?.id:null};
}
export function matchExisting(group, albums) {
  return albums.find(a => a.musicbrainz_release_group_id === group.group_id ||
    (norm(a.title) === norm(group.title) && norm(a.artist) === norm(group.artist)));
}
export async function discoverWeekly({get,window,pageSize=50,maxPages=4}) {
  const query = `firstreleasedate:[${window.start} TO ${window.end}] AND (primarytype:album OR primarytype:ep) AND status:official`;
  const groups = new Map();
  let total = null, complete = false;
  for (let page=0;page<maxPages;page++) {
    const data = await get(`/release-group?query=${encodeURIComponent(query)}&fmt=json&limit=${pageSize}&offset=${page*pageSize}`);
    if (!Array.isArray(data["release-groups"]) || !Number.isSafeInteger(data.count) || data.count<0)
      throw new Error("Invalid discovery page");
    total=data.count;
    for (const g of data["release-groups"]) {
      if (!uuid(g.id)) throw new Error("Invalid release-group identity");
      groups.set(g.id,g);
    }
    if ((page+1)*pageSize>=total) { complete=true; break; }
    if (data["release-groups"].length!==pageSize) throw new Error("Unexpected discovery page length");
  }
  return {groups:[...groups.values()],total,complete:complete && groups.size===total};
}
export function storageDecision(bytes) {
  if (!Number.isSafeInteger(bytes) || bytes<=0) throw new Error("Storage status unavailable");
  return {bytes,warning:bytes>=350*1024*1024,paused:bytes>=400*1024*1024};
}
export async function runWeekly({get,window,albums,excluded,artworkAvailable,insert,storageCheck,apply=false,maxAdds=10,maxChecks=40,report}) {
  async function checkStorage() {
    const decision=storageDecision(await storageCheck());
    report.storage=decision;
    if(decision.paused)throw new Error("Storage limit reached; import paused");
  }
  if(apply)await checkStorage();
  const discovery=await discoverWeekly({get,window});
  report.total=discovery.total;
  report.coverage_complete=discovery.complete;
  if (apply && !discovery.complete) throw new Error("Discovery incomplete; no import attempted");
  let additions=0,checks=0;
  for (const raw of discovery.groups.sort((a,b)=>String(a["first-release-date"]).localeCompare(String(b["first-release-date"])) || a.id.localeCompare(b.id))) {
    const g=base(raw);
    const row={...g,status:"review"};
    report.rows.push(row);
    const set=(status,reason)=>Object.assign(row,{status,reason});
    if (!allowed(raw) || !uuid(g.artist_id) || !g.artist || !g.title ||
      /various artists|karaoke|tribute/i.test(g.artist)) {set("review","unsupported_type_or_identity");continue;}
    if (!validDate(g.date) || g.date<window.start || g.date>window.end) {set("review","date_unverified");continue;}
    if (g.date>window.through) {set("upcoming","not_yet_released");continue;}
    if (excluded.has(g.group_id)) {set("excluded","catalogue_exclusion");continue;}
    const existing=matchExisting(g,albums);
    if (existing) {set(existing.is_deleted?"review":"already_exists",existing.is_deleted?"matching_deleted_album":"catalogue_match");row.album_id=existing.id;continue;}
    if (checks>=maxChecks || (apply && additions>=maxAdds)) {set("deferred","run_budget");continue;}
    checks++;
    const editions=await get(`/release?release-group=${g.group_id}&limit=100&inc=artist-credits&fmt=json`);
    if (!Array.isArray(editions.releases) || !Number.isSafeInteger(editions["release-count"]) ||
      editions["release-count"]!==editions.releases.length) {set("review","edition_list_incomplete");continue;}
    const candidates=editions.releases.filter(r=>uuid(r.id) && r.status==="Official" && r.date===g.date &&
      norm(r.title)===norm(g.title) && ["GB","XW"].includes(r.country) && !edition.test(r.title));
    candidates.sort((a,b)=>Number(b.country==="GB")-Number(a.country==="GB") || a.id.localeCompare(b.id));
    const selected=candidates[0];
    if (!selected) {set("review","no_exact_official_uk_or_worldwide_edition");continue;}
    row.release_id=selected.id;
    // Fetch the exact edition once via the established resolver; refuse group-level fallback artwork.
    let detail;
    const preview=await resolveSelectedRelease({releaseId:selected.id,
      musicBrainzGet:async path=>{detail=await get(path);return detail;},
      findExisting:async identity=>albums.find(a=>a.musicbrainz_release_id===identity.musicbrainz_release_id ||
        (a.external_source==="musicbrainz" && a.external_id===identity.musicbrainz_release_id) ||
        matchExisting(g,[a]))||null,
      artworkAvailable:async()=>false});
    if (preview.status==="already_exists") {set("already_exists","release_identity_match");row.album_id=preview.existing_album_id;continue;}
    if (preview.status!=="ready" || !detail || detail.date!==g.date || detail.country!==selected.country ||
      detail["release-group"]?.id!==g.group_id || !allowed(detail["release-group"]) ||
      detail["release-group"]["first-release-date"]!==g.date ||
      detail["artist-credit"]?.length!==1 || detail["artist-credit"][0]?.artist?.id!==g.artist_id ||
      norm(preview.album?.title)!==norm(g.title) || norm(preview.album?.artist)!==norm(g.artist) ||
      !Array.isArray(detail.media) || detail.media.some(m=>m["track-count"]!==m.tracks?.length) ||
      !validateTrackOccurrences(preview.tracks,{requireTrackIds:true}).valid) {set("review",preview.reason || "edition_or_tracks_unverified");continue;}
    const cover=`https://coverartarchive.org/release/${selected.id}/front-250`;
    if (!await artworkAvailable(cover)) {set("review","exact_edition_artwork_unavailable");continue;}
    row.track_count=preview.tracks.length;
    row.country=selected.country;
    if (!apply) {set("ready","dry_run");continue;}
    // Only the existing transactional album + tracks insert; never update/delete existing rows.
    await checkStorage();
    const result=await insert({...preview.album,cover_art_url:cover},preview.tracks);
    if (!["added","already_exists","needs_correction"].includes(result?.status)) throw new Error("Unexpected import outcome");
    set(result.status,result.reason || "transaction_result"); row.album_id=result.album_id;
    if (result.status==="added") {
      additions++;
      if (result.track_count!==row.track_count) throw new Error("Track count verification failed");
      albums.push({...preview.album,id:result.album_id,is_deleted:false});
    }
  }
  report.additions=additions;
  return report;
}
