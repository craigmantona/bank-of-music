// BoM v29: Spotify-style sharing, public user profiles, handle editing, and follower system.
/*

Bank of Music - FULL app.js

Full-code version with blank-line spacing preserved for Textastic readability.

Fixes: helper nesting, recommendations visibility, album autosave on selection,

album rating save support, album star clicks, and savedAlbumId carried into detail view.

*/



// Bank of Music app.js v20 - admin UI controls
// Adds admin dashboard plus selected item controls for artwork, hiding albums, and hiding songs.

// Bank of Music app.js v21 full admin controls fix
// Fixes selected album crash caused by missing renderSelectedAdminControls.

document.addEventListener("DOMContentLoaded", () => {

const supabaseClient = window.supabase.createClient(

  window.SUPABASE_URL,

  window.SUPABASE_ANON_KEY,

  {
    global: {
      fetch(input, options) {
        const url = new URL(input instanceof Request ? input.url : input);
        if (url.origin !== new URL(window.SUPABASE_URL).origin || !url.pathname.startsWith("/rest/v1/")) {
          return window.fetch(input, options);
        }
        const headers = new Headers(options?.headers ?? (input instanceof Request ? input.headers : undefined));
        headers.set("x-bom-community-ratings", "2");
        return window.fetch(input, { ...options, headers, cache: "no-store" });
      }
    }
  }

);

const emailInput = document.getElementById("email");

const passwordInput = document.getElementById("password");

const birthYearInput = document.getElementById("birthYear");

const handleInput = document.getElementById("handleInput");

const marketingEmailConsentInput = document.getElementById("marketingEmailConsent");

const signupBtn = document.getElementById("signupBtn");

const loginBtn = document.getElementById("loginBtn");

const logoutBtn = document.getElementById("logoutBtn");

const forgotPasswordBtn = document.getElementById("forgotPasswordBtn");

const authMessage = document.getElementById("authMessage");

const globalSearchInput = document.getElementById("globalSearchInput");

const globalSearchBtn = document.getElementById("globalSearchBtn");

const globalSearchMessage = document.getElementById("globalSearchMessage");

const globalSearchResults = document.getElementById("globalSearchResults");

const followArtistInput = document.getElementById("followArtistInput");

const followArtistBtn = document.getElementById("followArtistBtn");

const followArtistMessage = document.getElementById("followArtistMessage");



const selectedItemDetail = document.getElementById("selectedItemDetail");



const refreshLibraryBtn = document.getElementById("refreshLibraryBtn");

const albumsList = document.getElementById("albumsList");

const songsList = document.getElementById("songsList");

let recommendationsList = document.getElementById("recommendationsList");

const loadChartsBtn = document.getElementById("loadChartsBtn");
const globalAlbumCharts = document.getElementById("globalAlbumCharts");
const ageAlbumCharts = document.getElementById("ageAlbumCharts");

const sessionStatus = document.getElementById("sessionStatus");

const authCard = document.getElementById("authCard");

const topNavButtons = document.querySelectorAll(".top-nav-btn");

const adminSection = document.getElementById("adminSection");

const adminDashboard = document.getElementById("adminDashboard");

const adminSearchInput = document.getElementById("adminSearchInput");

const adminRefreshBtn = document.getElementById("adminRefreshBtn");
const missingArtistArtworkBtn = document.getElementById("missingArtistArtworkBtn");

const adminMessage = document.getElementById("adminMessage");
let christmasNumberOneAdminPreview = document.getElementById("christmasNumberOneAdminPreview");

const profileModal = document.getElementById("profileModal") || createProfileModal();

injectProfileStyles();

const LASTFM_API_KEY = window.LASTFM_API_KEY || null;

const releaseGroupCoverCache = {};

const albumTrackCache = {};
const albumTrackDetailPromises = new Map();

let historicalCoverAllowlistPromise = null;

function loadHistoricalCoverAllowlist() {
  if (!historicalCoverAllowlistPromise) {
    historicalCoverAllowlistPromise = fetch("historical-uk-number-ones-cover-art.json?v=4", { cache: "force-cache" })
      .then(response => {
        if (!response.ok) throw new Error(`Historical artwork allowlist failed (${response.status})`);
        return response.json();
      })
      .then(payload => {
        const covers = new Map();
        Object.entries(payload?.entries || {}).forEach(([chartEntryId, entry]) => {
          const id = Number(chartEntryId);
          const releaseGroupMbid = String(entry?.releaseGroupMbid || "").toLowerCase();
          const coverUrl = String(entry?.coverUrl || "");
          if (!Number.isSafeInteger(id) || id <= 0 || !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(releaseGroupMbid)) return;
          if (coverUrl !== `https://coverartarchive.org/release-group/${releaseGroupMbid}/front-500`) return;
          covers.set(id, coverUrl);
        });
        return covers;
      })
      .catch(() => new Map());
  }
  return historicalCoverAllowlistPromise;
}

let currentUser = null;
let privateSessionGeneration = 0;

const STALE_PRIVATE_SESSION_CODE = "STALE_PRIVATE_SESSION";

function capturePrivateSession(userId = currentUser?.id || "") {
  return {
    generation: privateSessionGeneration,
    userId: String(userId || "")
  };
}

function isPrivateSessionCurrent(snapshot) {
  return Boolean(snapshot) &&
    snapshot.generation === privateSessionGeneration &&
    snapshot.userId === String(currentUser?.id || "");
}

function stalePrivateSessionError() {
  const error = new Error("The signed-in account changed while private data was loading.");
  error.name = "StalePrivateSessionError";
  error.code = STALE_PRIVATE_SESSION_CODE;
  return error;
}

function assertPrivateSessionCurrent(snapshot) {
  if (!isPrivateSessionCurrent(snapshot)) throw stalePrivateSessionError();
}

function isStalePrivateSessionError(error) {
  return error?.code === STALE_PRIVATE_SESSION_CODE;
}

function setCurrentUser(nextUser) {
  const previousUserId = String(currentUser?.id || "");
  const next = nextUser || null;
  const nextUserId = String(next?.id || "");
  currentUser = next;
  if (previousUserId !== nextUserId) {
    privateSessionGeneration += 1;
    invalidatePrivateSessionState();
  }
  return previousUserId;
}
let missingArtistArtworkRows = null;
let missingArtistArtworkFilter = "all";

let passwordRecovery = null;

let authCaptcha = null;

let allAlbums = [];

let allSongs = [];

let allAlbumRatings = [];

let allSongRatings = [];

// Raw rating rows are private and these arrays contain only the signed-in
// member's rows (except inside explicitly guarded administrator tooling).
// Community data is kept separately so it can only come from privacy-safe
// database projections.
let communityAlbumRatingSummariesById = new Map();
let communitySongRatingSummariesByKey = new Map();
let adminAlbumRatingCountsById = new Map();
let adminSongRatingCountsById = new Map();

let allCanonicalRecordings = [];
let loadedArtistIdentities = [];

let followedArtists = [];

let excludedReleaseGroupIds = new Set();
let fullCatalogueReady = false;
let discoverAlbumStatsById = new Map();

let selectedItem = null;
let currentSectionId = "searchSection";
let stageOneInitialDataReady = false;
let previousSectionId = "searchSection";

let currentProfile = null;

let isAdmin = false;
let adminEditingTrackAlbumId = null;

/*
  Prevents the tap that opens a profile from also opening
  one of the albums inside the newly displayed profile.
*/
let profileOpenedAt = 0;

/*
  Prevents an iPhone/iPad synthetic second tap from opening an
  album card immediately after a track-rating star changes the DOM.
*/
let lastTrackRatingInteractionAt = 0;

/*
  Prevent album-card navigation when a Spotify control is tapped
  inside an album detail card on touch devices.
*/
let lastMusicProviderInteractionAt = 0;


function setMessage(element, text) {

  if (element) {
    element.textContent = text || "";
    if (element === authMessage) element.classList.remove("auth-error");
  }

}



function escapeHtml(value) {

  return String(value ?? "")

    .replace(/&/g, "&amp;")

    .replace(/</g, "&lt;")

    .replace(/>/g, "&gt;")

    .replace(/\"/g, "&quot;")

    .replace(/'/g, "&#39;");

}

function renderClickableProfileHandle(
  profile,
  userId,
  fallbackText = "BoM member"
) {
  const handle = profile?.handle
    ? `@${String(profile.handle).replace(/^@+/, "")}`
    : fallbackText;

  if (!userId) {
    return `
      <span class="review-member-handle">
        ${escapeHtml(handle)}
      </span>
    `;
  }

  return `
    <button
      type="button"
      class="review-member-handle clickable-profile-handle"
      data-profile-user-id="${escapeHtml(userId)}"
      onclick="
        event.preventDefault();
        event.stopPropagation();
        window.openPublicProfileById('${escapeHtml(userId)}');
        return false;
      "
      title="View ${escapeHtml(handle)}'s profile"
    >
      ${escapeHtml(handle)}
    </button>
  `;
}

function getLoadedArtistIdentities(extraIdentities = []) {
  const albumIdentities = (allAlbums || []).map(album => ({
    artist_name: album.artist,
    musicbrainz_artist_id: album.musicbrainz_artist_id || album.artist_id || "",
    catalogue_artist: true
  }));
  const songIdentities = (allSongs || []).map(song => ({artist_name:song.artist,musicbrainz_artist_id:"",catalogue_artist:true}));
  const selectedArtistId = selectedItem?.artistId || selectedItem?.musicbrainz_artist_id || (selectedItem?.type === "artist" ? selectedItem.externalId : "");
  const selectedIdentity = selectedArtistId
    ? [{artist_name:selectedItem.artist || selectedItem.name || selectedItem.title,musicbrainz_artist_id:selectedArtistId}]
    : [];
  return [...extraIdentities,...loadedArtistIdentities,...albumIdentities,...songIdentities,...selectedIdentity].filter(identity => identity?.artist_name);
}

function resolveLoadedArtistIdentity(artistName, extraIdentities = []) {
  const cleanName = normaliseText(artistName);
  const artistKey = value => normaliseText(value).normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/&amp;/g,"&").replace(/[^a-z0-9]+/g,"");
  const key = artistKey(cleanName);
  if (!key) return null;
  const matches = getLoadedArtistIdentities(extraIdentities).filter(identity => artistKey(identity.artist_name) === key);
  const ids = new Set(matches.map(identity => String(identity.musicbrainz_artist_id || "")).filter(Boolean));
  if (ids.size > 1) return null;
  if (ids.size === 1) return {artist:cleanName,artistId:[...ids][0]};
  return matches.some(identity => identity.catalogue_artist) ? {artist:cleanName,artistId:""} : null;
}

function splitArtistCredit(artistCredit, extraIdentities = []) {
  const credit = normaliseText(artistCredit);
  if (!credit) return [];
  const exact = resolveLoadedArtistIdentity(credit,extraIdentities);
  if (exact) return [{text:credit,separator:false,destination:exact}];
  return credit.split(/(\s+(?:&|and|with|feat\.?|ft\.?|featuring|x)\s+|,\s*)/i).filter(Boolean).map((text,index) => ({
    text,
    separator:index%2===1,
    destination:index%2===0?resolveLoadedArtistIdentity(text,extraIdentities):null
  }));
}

function getArtistCreditLookupNames(artistCredits = []) {
  return [...new Set(artistCredits.flatMap(credit => {
    const clean = normaliseText(credit);
    if (!clean) return [];
    const parts = clean.split(/(\s+(?:&|and|with|feat\.?|ft\.?|featuring|x)\s+|,\s*)/i).filter(Boolean);
    return [clean,...parts.filter((_,index) => index%2===0).map(normaliseText)];
  }).filter(Boolean))];
}

function renderArtistCreditLinks(artistCredit, extraIdentities = [], {quickRate=false} = {}) {
  const parts = splitArtistCredit(artistCredit,extraIdentities);
  if (!parts.length) return "";
  return `<span class="bom-artist-credit">${parts.map(part => {
    if (part.separator) return `<span class="bom-artist-credit-separator">${escapeHtml(part.text)}</span>`;
    if (!part.destination) return `<span class="bom-artist-credit-unavailable" title="Artist page not available">${escapeHtml(part.text)}</span>`;
    const attributes=quickRate
      ? `data-quick-artist="${escapeHtml(part.destination.artistId)}" data-quick-artist-name="${escapeHtml(part.destination.artist)}"`
      : `data-artist-id="${escapeHtml(part.destination.artistId)}" data-artist-name="${escapeHtml(part.destination.artist)}"`;
    return `<button type="button" class="artist-link-btn bom-artist-credit-link" ${attributes}>${escapeHtml(part.text)}</button>`;
  }).join("")}</span>`;
}

function renderClickableArtistName(artistName, extraIdentities = []) {
  return renderArtistCreditLinks(artistName,extraIdentities);
}

window.openArtistPage = async function (artistName, knownArtistId = "", openHeroEditor = false) {

  const cleanArtistName = normaliseText(artistName);

  if (!cleanArtistName) {
    return;
  }

  selectedItem = {
    type: "artist",
    title: cleanArtistName,
    name: cleanArtistName,
    artist: cleanArtistName,
    externalId: knownArtistId,
    artistId: knownArtistId
  };

  showOnlySection("detailSection");

  await renderSelectedItem();
  if (openHeroEditor) selectedItemDetail?.querySelector("[data-bom-artist-hero-pick]")?.click();
};


function normaliseText(value) {

  return String(value || "").trim().replace(/\s+/g, " ");

}



function normaliseCompare(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/^the\s+/i, "")
    .replace(/\u2019/gi, "")
    .replace(/\U2019/g, "")
    .replace(/[’'`]/g, "")
    .replace(/&amp;/g, "&")
    .replace(/[^a-z0-9]+/g, "")
    .trim();
}

function normaliseAlbumTitleKey(value) {
  const source = String(value || "").normalize("NFKC").trim();
  const ordinary = source
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[’'`]/g, "")
    .replace(/&amp;/g, "&")
    .replace(/[^\p{L}\p{N}]+/gu, "");
  if (ordinary) return ordinary;
  return source
    ? `symbols:${Array.from(source).map((character) => character.codePointAt(0).toString(16)).join("-")}`
    : "";
}

function albumIdentityMatches(album, candidate) {
  if (!album || !candidate) return false;

  const explicitAlbumId = Number(candidate.savedAlbumId || candidate.albumId || candidate.album_id || 0);
  if (Number.isSafeInteger(explicitAlbumId) && explicitAlbumId > 0) {
    return Number(album.id) === explicitAlbumId;
  }

  const albumGroupId = album.musicbrainz_release_group_id || album.release_group_id || album.releaseGroupId || "";
  const candidateGroupId = candidate.musicbrainz_release_group_id || candidate.release_group_id || candidate.releaseGroupId || "";
  if (albumGroupId && candidateGroupId) return albumGroupId === candidateGroupId;

  const albumReleaseId = album.musicbrainz_release_id ||
    (album.external_source === "musicbrainz" ? album.external_id : "") || "";
  const candidateReleaseId = candidate.musicbrainz_release_id ||
    candidate.externalId ||
    (candidate.external_source === "musicbrainz" ? candidate.external_id : "") || "";
  if (albumReleaseId && candidateReleaseId) return albumReleaseId === candidateReleaseId;
  const titleKey = normaliseAlbumTitleKey(candidate.title);
  const artistKey = normaliseCompare(candidate.artist);
  return Boolean(titleKey && artistKey &&
    normaliseAlbumTitleKey(album.title) === titleKey &&
    normaliseCompare(album.artist) === artistKey);
}



function normaliseReleaseDate(value) {

  const raw = String(value || "").replace(/^"+|"+$/g, "").trim();



  if (!raw) return null;



  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {

    return raw;

  }



  if (/^\d{4}-\d{2}$/.test(raw)) {

    return `${raw}-01`;

  }



  if (/^\d{4}$/.test(raw)) {

    return `${raw}-01-01`;

  }



  return null;

}



function setActiveTopNav(targetId) {

  topNavButtons.forEach((button) => {

    button.classList.toggle("active-nav", button.dataset.target === targetId);

  });

}



function goToSection(targetId) {

  const section = document.getElementById(targetId);

  if (!section) return;

  section.scrollIntoView({ behavior: "smooth", block: "start" });

  setActiveTopNav(targetId);

}

let pendingSongNavigationKey = "";
let lastSongNavigationKey = "";
let lastSongNavigationAt = 0;

function scrollSelectedDetailToTop() {
  const detail = document.getElementById("detailSection");
  if (detail) detail.scrollTop = 0;
  const pageScroller = document.scrollingElement || document.documentElement;
  const root = document.documentElement;
  const previousBehavior = root.style.scrollBehavior;
  root.style.scrollBehavior = "auto";
  pageScroller.scrollTop = 0;
  pageScroller.scrollLeft = 0;
  void pageScroller.scrollTop;
  root.style.scrollBehavior = previousBehavior;
}

function triggerSelectedArtistEasterEgg(item = selectedItem) {
  if (!item || (item.type !== "album" && item.type !== "song")) return false;
  const albumId = Number(item.albumId || item.savedAlbumId || 0);
  const album = albumId ? allAlbums.find((row) => Number(row.id) === albumId) : null;
  return window.BOMArtistEasterEggs?.play({
    artistId: item.artistId || item.musicbrainz_artist_id || album?.musicbrainz_artist_id || album?.artist_id || "",
    artistName: item.artist || album?.artist || ""
  }) || false;
}

function markSongNavigation(trigger, active) {
  if (!trigger) return;
  trigger.classList.toggle("is-song-navigating", active);
  if (active) trigger.setAttribute("aria-busy", "true");
  else trigger.removeAttribute("aria-busy");
}

async function openSongDetail(song, trigger = null, { force = false } = {}) {
  if (!song) return;
  const songId = Number(song.id || song.savedSongId || song.songId || 0);
  const key = songId ? `song:${songId}` : `recording:${song.external_id || song.externalId || ""}`;
  if (!force && (pendingSongNavigationKey === key || (lastSongNavigationKey === key && Date.now() - lastSongNavigationAt < 700))) return;
  pendingSongNavigationKey = key;
  lastSongNavigationKey = key;
  lastSongNavigationAt = Date.now();
  markSongNavigation(trigger, true);
  selectedItem = {
    type: "song",
    title: song.title,
    artist: song.artist,
    externalId: song.external_id || song.externalId || "",
    releaseTitle: song.releaseTitle || (song.album_id ? getAlbumNameById(song.album_id) : ""),
    savedSongId: songId || "",
    albumId: song.album_id || song.albumId || "",
    canonicalSongId: song.canonical_song_id || song.canonicalSongId || "",
    coverUrl: song.cover_art_url || song.coverUrl || ""
  };
  triggerSelectedArtistEasterEgg(selectedItem);
  showOnlySection("detailSection");
  const renderPromise = renderSelectedItem();
  selectedItemDetail.querySelector("h1")?.focus({ preventScroll: true });
  scrollSelectedDetailToTop();
  try {
    await renderPromise;
  } finally {
    markSongNavigation(trigger, false);
    if (pendingSongNavigationKey === key) pendingSongNavigationKey = "";
  }
}





function showOnlySection(targetId, { preserveSearchFocus = false } = {}) {
  if (targetId === "bomTrophyRoom" && !window.BOMAchievements?.isAvailable()) targetId = "recommendationsSection";
  const trophyNavigation = targetId === "bomTrophyRoom" || currentSectionId === "bomTrophyRoom";

  if (targetId && targetId !== currentSectionId) {
    previousSectionId = currentSectionId || "searchSection";
    currentSectionId = targetId;
  }

  [
  "searchSection",
  "recommendationsSection",
  "librarySection",
  "detailSection",
  "chartsSection",
  "settingsSection",
  "bomTrophyRoom",
  "adminSection"
].forEach((id) => {

    const section = document.getElementById(id);

    if (!section) return;

    section.classList.toggle("hidden", id !== targetId);

  });

  setActiveTopNav(targetId);
  if (trophyNavigation) window.dispatchEvent(new Event("bom:trophy-navigation"));
  if (targetId === "recommendationsSection" || targetId === "adminSection") void refreshFeatureStates();

  if (targetId === "searchSection" && !preserveSearchFocus) {
    setTimeout(() => {
      const searchInput = document.getElementById("globalSearchInput");

      if (searchInput) {
  const y =
    searchInput.getBoundingClientRect().top +
    window.pageYOffset -
    160;

  window.scrollTo({
    top: y,
    behavior: "smooth"
  });

        searchInput.focus();
    }
  }, 100);
}

}

/*
  Stage 1 presentation bridge.
  It exposes existing application actions without duplicating their data,
  authentication, Spotify, rating, review or catalogue behaviour.
*/
function resolveHistoricalSongCandidate(row, sources, artworkForSong = () => "") {
  if (["ambiguous", "unresolved"].includes(String(row?.match_status || "").toLowerCase())) return null;
  const directSong = sources.songsById.get(Number(row.song_id));
  const canonicalCandidates = sources.songsByCanonicalId.get(String(row.canonical_song_id || "").trim()) || [];
  const recordingCandidates = sources.songsByRecordingId.get(String(row.musicbrainz_recording_id || "").trim()) || [];
  const identityCandidates = sources.songsByHistoricalIdentity.get(sources.historicalIdentity(row.title, row.artist)) || [];
  const identityKeys = new Set(identityCandidates.map((song) => song.canonical_song_id ? `canonical:${song.canonical_song_id}` : `song:${song.id}`));
  const safeIdentityCandidates = identityKeys.size === 1 ? identityCandidates : [];
  return [...new Map([directSong, ...canonicalCandidates, ...recordingCandidates, ...safeIdentityCandidates]
    .filter(Boolean)
    .map((song) => [Number(song.id), song])).values()]
    .sort((left, right) => Number(Boolean(artworkForSong(right))) - Number(Boolean(artworkForSong(left))) || Number(left.id) - Number(right.id))[0] || null;
}

const historicalChartRatingSummaries = new Map();
let historicalChartRatingViewer = null;

function getHistoricalChartRatingViewer() {
  return currentUser?.id || "anonymous";
}

function resetHistoricalChartRatingCacheForViewer() {
  const viewer = getHistoricalChartRatingViewer();
  if (viewer !== historicalChartRatingViewer) {
    historicalChartRatingViewer = viewer;
    historicalChartRatingSummaries.clear();
  }
}

function normaliseHistoricalChartRatingSummary(row, chartEntryId) {
  const countBand = normaliseCommunityRatingCountBand(row?.community_rating_count_band);
  const average = countBand && Number.isFinite(Number(row?.community_rounded_average))
    ? Number(row.community_rounded_average)
    : null;
  const personal = row?.personal_rating === null || row?.personal_rating === undefined
    ? null
    : Number(row.personal_rating);
  return {
    chartEntryId: Number(chartEntryId),
    communityAverage: average,
    communityRatingCountBand: countBand,
    personalRating: Number.isInteger(personal) && personal >= 0 && personal <= 10 ? personal : null
  };
}

async function loadHistoricalChartRatingSummaries(chartEntryIds, { force = false } = {}) {
  const sessionSnapshot = capturePrivateSession();
  resetHistoricalChartRatingCacheForViewer();
  const ids = [...new Set((chartEntryIds || []).map(Number).filter(id => Number.isSafeInteger(id) && id > 0))];
  const missing = force ? ids : ids.filter(id => !historicalChartRatingSummaries.has(id));
  for (let offset = 0; offset < missing.length; offset += 250) {
    const batch = missing.slice(offset, offset + 250);
    const { data: rows, error } = await supabaseClient.rpc("get_historical_chart_entry_rating_summaries", {
      p_chart_entry_ids: batch
    });
    if (error) throw error;
    assertPrivateSessionCurrent(sessionSnapshot);
    const byId = new Map((rows || []).map(row => [Number(row.chart_entry_id), row]));
    batch.forEach(id => historicalChartRatingSummaries.set(id, normaliseHistoricalChartRatingSummary(byId.get(id), id)));
  }
  assertPrivateSessionCurrent(sessionSnapshot);
  return new Map(ids.map(id => [id, historicalChartRatingSummaries.get(id) || normaliseHistoricalChartRatingSummary(null, id)]));
}

function classifyHistoricalRatingError(error) {
  const code = String(error?.code || "");
  const message = String(error?.message || "");
  if (code === "P0002") return { code: "resolved", message: "This entry has since been matched to a verified recording. Reopen it to use the canonical rating." };
  if (code === "42501" || error?.status === 401 || error?.status === 403 || /jwt|session|auth/i.test(message)) {
    return { code: "authentication", message: "Your session has expired. Please sign in again before rating." };
  }
  return { code: "failed", message: "Your rating could not be saved. Please try again." };
}

async function saveHistoricalChartEntryRating(chartEntryId, rating) {
  const sessionSnapshot = capturePrivateSession();
  const id = Number(chartEntryId);
  const value = rating === null ? null : Number(rating);
  if (!Number.isSafeInteger(id) || id <= 0 || (value !== null && (!Number.isInteger(value) || value < 0 || value > 10))) {
    return { ok: false, code: "invalid", message: "Choose a whole-number rating from 0 to 10." };
  }
  const { data: sessionData, error: sessionError } = await supabaseClient.auth.getSession();
  if (sessionError || !sessionData?.session?.user || sessionData.session.user.id !== sessionSnapshot.userId || !isPrivateSessionCurrent(sessionSnapshot)) {
    return { ok: false, code: "authentication", message: "Your session has expired. Please sign in again before rating." };
  }
  const { error } = await supabaseClient.rpc("set_historical_chart_entry_rating", {
    p_chart_entry_id: id,
    p_rating: value
  });
  if (error) return { ok: false, ...classifyHistoricalRatingError(error) };
  if (!isPrivateSessionCurrent(sessionSnapshot)) {
    return { ok: false, code: "authentication", message: "Your account changed before this rating finished saving." };
  }
  historicalChartRatingSummaries.delete(id);
  try {
    const summaries = await loadHistoricalChartRatingSummaries([id], { force: true });
    return { ok: true, summary: summaries.get(id) };
  } catch {
    return { ok: true, summary: null, message: "Rating saved. Community totals will refresh next time this entry opens." };
  }
}

let higherLowerAssetPromise = null;

function isHigherLowerFeatureEnabled() {
  return window.BOM_HIGHER_LOWER_FEATURE?.enabled === true;
}

async function loadHigherLowerPool(mode) {
  const quickfireEnabled = window.BOM_QUICKFIRE_FEATURE?.enabled === true;
  if (!isHigherLowerFeatureEnabled() && !quickfireEnabled) throw new Error("Higher or Lower is unavailable.");
  const settings = isHigherLowerFeatureEnabled() ? window.BOM_HIGHER_LOWER_FEATURE : window.BOM_QUICKFIRE_FEATURE || {};
  const minimumRaters = Math.max(3, Math.min(1000, Number(settings.minimumRaters) || 3));
  const poolSize = Math.max(2, Math.min(100, Number(settings.poolSize) || 60));
  const seed = globalThis.crypto?.randomUUID?.() || `${Date.now()}:${Math.random()}`;
  const { data, error } = await supabaseClient.rpc("get_bom_higher_lower_pool", {
    p_mode: mode,
    p_min_raters: minimumRaters,
    p_limit: poolSize,
    p_seed: seed
  });
  if (error) throw error;
  return Object.freeze((data || []).map(row => Object.freeze({ ...row })));
}

async function openHigherLower() {
  if (!isHigherLowerFeatureEnabled()) return false;
  showOnlySection("recommendationsSection");
  const root = document.getElementById("recommendationsList");
  if (!root) return false;
  if (!higherLowerAssetPromise) {
    higherLowerAssetPromise = new Promise((resolve, reject) => {
      if (!document.querySelector('link[data-bom-higher-lower-style]')) {
        const style = document.createElement("link");
        style.rel = "stylesheet";
        style.href = "bom-higher-lower.css?v=1";
        style.dataset.bomHigherLowerStyle = "1";
        document.head.append(style);
      }
      const script = document.createElement("script");
      script.src = "bom-higher-lower.js?v=2";
      script.async = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error("Higher or Lower could not load."));
      document.body.append(script);
    }).catch(error => { higherLowerAssetPromise = null; throw error; });
  }
  await higherLowerAssetPromise;
  return window.BOMHigherLowerUI?.open?.(root) || false;
}

async function openHigherLowerItem(mode, itemId) {
  if (!isHigherLowerFeatureEnabled()) return false;
  await ensureFullCatalogue();
  if (mode === "albums") return openStageOneRatingsAlbum(itemId);
  const song = allSongs.find(item => Number(item.id) === Number(itemId));
  if (!song) return false;
  return openSongDetail(song);
}

const gameAssetPromises = new Map();

async function loadBOMGameAsset(name) {
  if ((name === "bom-daily-challenge" || name === "bom-game-preview") && !window.BOMDailyChallengeResults) {
    await loadBOMGameAsset("bom-daily-results");
  }
  if (!document.querySelector('link[data-bom-higher-lower-style]')) {
    const style = document.createElement("link");
    style.rel = "stylesheet";
    style.href = "bom-higher-lower.css?v=2";
    style.dataset.bomHigherLowerStyle = "1";
    document.head.append(style);
  }
  if (!document.querySelector('link[data-bom-games-style]')) {
    const gameStyle = document.createElement("link");
    gameStyle.rel = "stylesheet";
    gameStyle.href = "bom-games.css?v=1";
    gameStyle.dataset.bomGamesStyle = "1";
    document.head.append(gameStyle);
  }
  if (!document.querySelector('link[data-bom-preview-style]')) {
    const previewStyle = document.createElement("link");
    previewStyle.rel = "stylesheet";
    previewStyle.href = "bom-game-preview.css?v=1";
    previewStyle.dataset.bomPreviewStyle = "1";
    document.head.append(previewStyle);
  }
  if (!gameAssetPromises.has(name)) {
    const load = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const version = {
        "bom-daily-results": 3,
        "bom-daily-challenge": 4,
        "bom-game-preview": 4,
        "bom-quickfire": 2
      }[name] || 1;
      script.src = `${name}.js?v=${version}`;
      script.async = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error("The game could not load."));
      document.body.append(script);
    }).catch(error => { gameAssetPromises.delete(name); throw error; });
    gameAssetPromises.set(name, load);
  }
  return gameAssetPromises.get(name);
}

async function openBOMGame(name, uiName, enabled) {
  if (!enabled) return false;
  const sessionSnapshot = capturePrivateSession();
  showOnlySection("recommendationsSection");
  const root = document.getElementById("recommendationsList");
  if (!root) return false;
  await loadBOMGameAsset(name);
  assertPrivateSessionCurrent(sessionSnapshot);
  return window[uiName]?.open?.(root) || false;
}

async function loadDailyChallenge(mode) {
  if (window.BOM_DAILY_CHALLENGE_FEATURE?.enabled !== true) throw new Error("Daily BOM is unavailable.");
  const sessionSnapshot = capturePrivateSession();
  const challenge = await supabaseClient.rpc("get_bom_daily_challenge", { p_mode: mode });
  if (challenge.error) throw challenge.error;
  assertPrivateSessionCurrent(sessionSnapshot);
  let attempt = null;
  if (sessionSnapshot.userId) {
    const result = await supabaseClient.rpc("get_my_bom_daily_attempt", { p_mode: mode });
    if (result.error) throw result.error;
    assertPrivateSessionCurrent(sessionSnapshot);
    attempt = result.data?.[0] || null;
    const challengeDate = challenge.data?.[0]?.challenge_date;
    if (!attempt && challengeDate) attempt = await startDailyChallenge(mode, challengeDate, sessionSnapshot);
  }
  assertPrivateSessionCurrent(sessionSnapshot);
  return { questions: challenge.data || [], attempt, authenticated: Boolean(sessionSnapshot.userId) };
}

async function submitDailyChallenge(mode, answers) {
  if (!currentUser || window.BOM_DAILY_CHALLENGE_FEATURE?.enabled !== true) throw new Error("Sign in to record a Daily BOM score.");
  const sessionSnapshot = capturePrivateSession();
  const challengeDate = String(answers?.[0]?.challengeDate || "");
  const payload = (answers || []).map(({ position, guess }) => ({ position, guess }));
  assertPrivateSessionCurrent(sessionSnapshot);
  const { data, error } = await supabaseClient.rpc("submit_bom_daily_attempt", { p_mode: mode, p_challenge_date: challengeDate, p_answers: payload });
  if (error) throw error;
  assertPrivateSessionCurrent(sessionSnapshot);
  return data?.[0] || null;
}

async function startDailyChallenge(mode, challengeDate, sessionSnapshot = capturePrivateSession()) {
  if (!sessionSnapshot.userId) return null;
  assertPrivateSessionCurrent(sessionSnapshot);
  const { data, error } = await supabaseClient.rpc("start_bom_daily_attempt", { p_mode: mode, p_challenge_date: challengeDate });
  if (error) throw error;
  assertPrivateSessionCurrent(sessionSnapshot);
  return data?.[0] || null;
}

async function loadGamePreviewPool(mode, seed) {
  if (!currentUser || !isAdmin) throw new Error("Sign in with an administrator account.");
  const sessionSnapshot = capturePrivateSession();
  const { data, error } = await supabaseClient.rpc("get_bom_admin_game_preview_pool", { p_mode: mode, p_seed: seed });
  if (error) throw error;
  assertPrivateSessionCurrent(sessionSnapshot);
  return data || [];
}

async function openGamePreview() {
  const sessionSnapshot = capturePrivateSession();
  showOnlySection("recommendationsSection");
  const root = document.getElementById("recommendationsList");
  if (!root) return false;
  await loadBOMGameAsset("bom-game-preview");
  assertPrivateSessionCurrent(sessionSnapshot);
  return window.BOMGamePreviewUI?.open?.(root) || false;
}

let featureStatesRequest = null;
let featureStatesLoadedAt = 0;

function memberFeatureMode(key) {
  return window.BOMFeatures?.memberMode(key) || "hidden";
}

function ratingFeatureMode(key, preview = false) {
  if (!currentUser) return "hidden";
  if (preview) return isAdmin && window.BOMFeatures?.state(key) === "admin_preview" ? "preview" : "hidden";
  return memberFeatureMode(key);
}

function applyFeatureStates(states, competitionPhase, available) {
  window.BOMFeatures?.replace(states, competitionPhase, available);
  window.BOMDiscoverUI?.updateSeasonalEntries?.();
  for (const [key, id] of [
    ["christmas-top-100", "bomChristmasSpecial"],
    ["christmas-number-one", "bomChristmasNumberOne"],
    ["james-bond-special", "bomBondSpecial"]
  ]) {
    const mode = document.getElementById(id)?.dataset.bomFeatureMode;
    if (mode && mode !== ratingFeatureMode(key, mode === "preview")) closeAndRemovePrivateDialog(id);
  }
  if (currentUser && isAdmin) {
    window.BOMFeatures?.renderAdmin(document.getElementById("bomFeatureSettings"), {
      save: saveFeatureState,
      preview: key => key === "christmas-top-100" ? openChristmasSpecial(true) : openBondSpecial(true)
    });
    setMessage(document.getElementById("bomFeatureManagementStatus"), available ? "" : "Feature settings could not be loaded. Reopen Admin to retry.");
  }
}

function refreshFeatureStates(force = false) {
  if (!window.BOMFeatures || !currentUser) return;
  if (featureStatesRequest) return featureStatesRequest;
  if (!force && Date.now() - featureStatesLoadedAt < 30000) return;
  const sessionSnapshot = capturePrivateSession();
  const request = (async () => {
    try {
      const { data, error } = await supabaseClient.rpc("get_bom_feature_states");
      if (error) throw error;
      assertPrivateSessionCurrent(sessionSnapshot);
      let phase = "";
      const competitionMode = data?.["christmas-number-one"];
      if (competitionMode === "live" || competitionMode === "archived") {
        const competition = await supabaseClient.rpc("get_bom_christmas_number_one_state", { p_year: null });
        assertPrivateSessionCurrent(sessionSnapshot);
        if (competition.data?.votingApproved || (competitionMode === "archived" && competition.data?.phase !== "disabled")) {
          phase = competition.data?.phase || "";
        }
      }
      applyFeatureStates(data, phase, true);
      featureStatesLoadedAt = Date.now();
    } catch (error) {
      if (!isPrivateSessionCurrent(sessionSnapshot)) return;
      applyFeatureStates({}, "", false);
      featureStatesLoadedAt = 0;
    }
  })();
  featureStatesRequest = request;
  void request.finally(() => { if (featureStatesRequest === request) featureStatesRequest = null; });
  return request;
}

async function saveFeatureState(key, state) {
  if (!currentUser || !isAdmin) throw new Error("Feature Management requires an administrator account.");
  const sessionSnapshot = capturePrivateSession();
  const { data, error } = await supabaseClient.rpc("set_bom_feature_state", { p_feature_key: key, p_state: state });
  assertPrivateSessionCurrent(sessionSnapshot);
  if (error) throw error;
  // A read already underway may have started before the update committed.
  await featureStatesRequest;
  assertPrivateSessionCurrent(sessionSnapshot);
  await refreshFeatureStates(true);
  assertPrivateSessionCurrent(sessionSnapshot);
  return data;
}

function refreshVisibleSeasonalFeatures() {
  if (!document.hidden && (["recommendationsSection", "adminSection"].includes(currentSectionId)
    || document.querySelector("dialog[open][data-bom-feature-mode]"))) void refreshFeatureStates(true);
}

function initialiseSeasonalFeatureManagement() {
  window.addEventListener("focus", refreshVisibleSeasonalFeatures);
  window.addEventListener("pageshow", refreshVisibleSeasonalFeatures);
  document.addEventListener("visibilitychange", refreshVisibleSeasonalFeatures);

  const competitionTools = document.getElementById("bomChristmasCompetitionTools");
  competitionTools?.addEventListener("toggle", () => {
    if (!competitionTools.open) return;
    void globalThis.mountChristmasNumberOneAdminPreview?.().catch(error => {
      if (christmasNumberOneAdminPreview) setMessage(christmasNumberOneAdminPreview, error.message || "Christmas Number 1 preview unavailable.");
    });
  });
}

let bondFeatureAssetPromise = null;

async function openBondSpecial(preview = false) {
  const sessionSnapshot = capturePrivateSession();
  await refreshFeatureStates();
  if (!isPrivateSessionCurrent(sessionSnapshot)) return false;
  const mode = ratingFeatureMode("james-bond-special", preview);
  if (mode === "hidden") return false;
  if (window.BOMBondUI?.open) return window.BOMBondUI.open(mode);
  if (!bondFeatureAssetPromise) {
    bondFeatureAssetPromise = new Promise((resolve, reject) => {
      if (!document.querySelector('link[data-bom-bond-style]')) {
        const style = document.createElement("link");
        style.rel = "stylesheet";
        style.href = "bom-bond.css?v=2";
        style.dataset.bomBondStyle = "1";
        document.head.append(style);
      }
      const script = document.createElement("script");
      script.src = "bom-bond.js?v=5";
      script.async = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error("The 007 experience could not load."));
      document.body.append(script);
    }).catch(error => {
      bondFeatureAssetPromise = null;
      throw error;
    });
  }
  await bondFeatureAssetPromise;
  assertPrivateSessionCurrent(sessionSnapshot);
  return ratingFeatureMode("james-bond-special", preview) === mode && (window.BOMBondUI?.open?.(mode) || false);
}

async function loadBondMusicData(manifest, mode) {
  if (ratingFeatureMode("james-bond-special", mode === "preview") !== mode || mode === "hidden") throw new Error("The 007 feature is unavailable.");
  const sessionSnapshot = capturePrivateSession();
  const entries = [...(manifest?.films || []), ...(manifest?.bonusTracks || [])];
  const trackIds = [...new Set(entries.map(entry => Number(entry.catalogueTrackId)).filter(Number.isSafeInteger))];
  if (!trackIds.length) return { tracks: [], launch: window.BOM_BOND_FEATURE };
  const canonicalIds = [...new Set(entries.map(entry => String(entry.canonicalRecordingId || "")).filter(Boolean))];
  const [songsResult, personalByCanonical, personalBySong, communityResult] = await Promise.all([
    supabaseClient.from("songs").select("id,title,artist,album_id,canonical_song_id,spotify_track_id,is_deleted").in("id", trackIds).eq("is_deleted", false),
    canonicalIds.length ? supabaseClient.from("song_ratings").select("song_id,canonical_song_id,rating").eq("user_id", sessionSnapshot.userId).in("canonical_song_id", canonicalIds) : Promise.resolve({ data: [], error: null }),
    supabaseClient.from("song_ratings").select("song_id,canonical_song_id,rating").eq("user_id", sessionSnapshot.userId).in("song_id", trackIds),
    supabaseClient.from("song_rating_charts").select("item_id,rounded_average,rating_count_band").in("item_id", trackIds)
  ]);
  for (const result of [songsResult, personalByCanonical, personalBySong]) if (result.error) throw result.error;
  assertPrivateSessionCurrent(sessionSnapshot);
  const songs = songsResult.data || [];
  allSongs = mergeRowsById(allSongs, songs);
  const personal = [...(personalByCanonical.data || []), ...(personalBySong.data || [])];
  allSongRatings = mergeRatingRows(allSongRatings, personal.map(row => ({ ...row, user_id: sessionSnapshot.userId })), row => `${row.user_id}:${row.canonical_song_id || `song:${row.song_id}`}`);
  const community = communityResult.error ? [] : (communityResult.data || []);
  return {
    tracks: trackIds.map(id => {
      const song = songs.find(row => Number(row.id) === id);
      const canonicalId = getCanonicalSongId(song);
      const mine = personal.find(row => canonicalId ? row.canonical_song_id === canonicalId : Number(row.song_id) === id);
      const aggregate = community.find(row => Number(row.item_id) === id);
      return { catalogueTrackId: id, available: Boolean(song), personalRating: mine?.rating ?? null, communityAverage: aggregate?.rounded_average ?? null, communityRatingCountBand: normaliseCommunityRatingCountBand(aggregate?.rating_count_band) };
    }),
    launch: window.BOM_BOND_FEATURE
  };
}

async function saveBondTrackRating(catalogueTrackId, rating) {
  const sessionSnapshot = capturePrivateSession();
  await refreshFeatureStates();
  assertPrivateSessionCurrent(sessionSnapshot);
  if (ratingFeatureMode("james-bond-special") !== "live") return { ok: false, message: "The Bond collection is currently read-only or hidden." };
  const id = Number(catalogueTrackId), value = Number(rating);
  if (!Number.isSafeInteger(id) || !Number.isInteger(value) || value < 0 || value > 10) return { ok: false, message: "Choose a whole-number rating from 0 to 10." };
  await saveTrackRating(id, value);
  assertPrivateSessionCurrent(sessionSnapshot);
  const song = allSongs.find(row => Number(row.id) === id);
  const saved = getCanonicalSongId(song) ? getYourCanonicalRecordingRating(getCanonicalSongId(song)) : getYourSongRating(id);
  return { ok: Number(saved) === value, rating: saved, message: Number(saved) === value ? `Saved ${value} / 10.` : "Your rating could not be saved." };
}

let christmasFeatureAssetPromise = null;

async function openChristmasSpecial(preview = false) {
  const sessionSnapshot = capturePrivateSession();
  await refreshFeatureStates();
  if (!isPrivateSessionCurrent(sessionSnapshot)) return false;
  const mode = ratingFeatureMode("christmas-top-100", preview);
  if (mode === "hidden") return false;
  if (window.BOMChristmasUI?.open) return window.BOMChristmasUI.open(mode);
  if (!christmasFeatureAssetPromise) {
    christmasFeatureAssetPromise = new Promise((resolve, reject) => {
      if (!document.querySelector('link[data-bom-christmas-style]')) {
        const style = document.createElement("link");
        style.rel = "stylesheet";
        style.href = "bom-christmas.css?v=5";
        style.dataset.bomChristmasStyle = "1";
        document.head.append(style);
      }
      const script = document.createElement("script");
      script.src = "bom-christmas.js?v=7";
      script.async = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error("The Christmas Special could not load."));
      document.body.append(script);
    }).catch(error => {
      christmasFeatureAssetPromise = null;
      throw error;
    });
  }
  await christmasFeatureAssetPromise;
  assertPrivateSessionCurrent(sessionSnapshot);
  return ratingFeatureMode("christmas-top-100", preview) === mode && (window.BOMChristmasUI?.open?.(mode) || false);
}

async function loadChristmasMusicData(manifest, mode) {
  if (ratingFeatureMode("christmas-top-100", mode === "preview") !== mode || mode === "hidden") throw new Error("The Christmas Special is unavailable.");
  const sessionSnapshot = capturePrivateSession();
  const entries = manifest?.tracks || [];
  const recordingIds = [...new Set(entries.map(entry => String(entry.musicbrainzRecordingId || "").toLowerCase()).filter(Boolean))];
  if (!recordingIds.length) return { tracks: [] };
  const canonicalResult = await supabaseClient.from("canonical_recordings")
    .select("id,title,artist,musicbrainz_recording_id,preferred_spotify_track_id")
    .in("musicbrainz_recording_id", recordingIds);
  if (canonicalResult.error) throw canonicalResult.error;
  const canonicals = canonicalResult.data || [];
  const canonicalIds = canonicals.map(row => row.id);
  assertPrivateSessionCurrent(sessionSnapshot);
  const ratingsResult = canonicalIds.length && sessionSnapshot.userId
    ? await supabaseClient.from("song_ratings").select("user_id,canonical_song_id,rating").eq("user_id", sessionSnapshot.userId).in("canonical_song_id", canonicalIds)
    : { data: [], error: null };
  if (ratingsResult.error) throw ratingsResult.error;
  const personal = ratingsResult.data || [];
  await loadCommunityRatingContext({ songRatingKeys: canonicalIds.map(id => `canonical:${id}`) });
  assertPrivateSessionCurrent(sessionSnapshot);
  allSongRatings = mergeRatingRows(allSongRatings, personal, row => `${row.user_id}:${row.canonical_song_id}`);
  const canonicalByRecording = new Map(canonicals.map(row => [String(row.musicbrainz_recording_id || "").toLowerCase(), row]));
  return { tracks: entries.map(entry => {
    const recordingId = String(entry.musicbrainzRecordingId || "").toLowerCase();
    const canonical = canonicalByRecording.get(recordingId);
    const mine = canonical ? personal.find(row => row.canonical_song_id === canonical.id) : null;
    const community = canonical
      ? communitySongRatingSummariesByKey.get(`canonical:${canonical.id}`)
      : null;
    return {
      musicbrainzRecordingId: recordingId,
      canonicalRecordingId: canonical?.id || "",
      available: Boolean(canonical),
      spotifyId: canonical?.preferred_spotify_track_id || entry.spotifyId || "",
      personalRating: mine?.rating ?? null,
      communityAverage: community?.avg ?? null,
      communityRatingCountBand: community?.band || ""
    };
  }) };
}

async function saveChristmasTrackRating(canonicalRecordingId, rating) {
  const sessionSnapshot = capturePrivateSession();
  await refreshFeatureStates();
  assertPrivateSessionCurrent(sessionSnapshot);
  if (ratingFeatureMode("christmas-top-100") !== "live") return { ok: false, message: "The Christmas Top 100 is currently read-only or hidden." };
  const id = String(canonicalRecordingId || "").toLowerCase(), value = Number(rating);
  if (!/^[0-9a-f-]{36}$/.test(id) || !Number.isInteger(value) || value < 0 || value > 10) return { ok: false, message: "Choose a whole-number rating from 0 to 10." };
  await saveCanonicalRecordingRating(id, value);
  assertPrivateSessionCurrent(sessionSnapshot);
  const saved = getYourCanonicalRecordingRating(id);
  return { ok: Number(saved) === value, rating: saved, message: Number(saved) === value ? `Saved ${value} / 10.` : "Your rating could not be saved." };
}

let christmasNumberOneAssetPromise = null;

function loadChristmasNumberOneAssets() {
  if (christmasNumberOneAssetPromise) return christmasNumberOneAssetPromise;
  christmasNumberOneAssetPromise = new Promise((resolve, reject) => {
    if (!document.querySelector('link[data-bom-christmas-number-one-style]')) {
      const style = document.createElement("link");
      style.rel = "stylesheet";
      style.href = "bom-christmas-number-one.css?v=5";
      style.dataset.bomChristmasNumberOneStyle = "1";
      document.head.append(style);
    }
    if (window.BOMChristmasNumberOneUI) { resolve(); return; }
    const script = document.createElement("script");
    script.src = "bom-christmas-number-one.js?v=7";
    script.async = true;
    script.onload = resolve;
    script.onerror = () => reject(new Error("The Christmas Number 1 preview could not load."));
    document.body.append(script);
  }).catch(error => {
    christmasNumberOneAssetPromise = null;
    throw error;
  });
  return christmasNumberOneAssetPromise;
}

async function loadChristmasNumberOneAdminPreview(year, scenario = "leader") {
  if (!currentUser || !isAdmin) throw new Error("Christmas Number 1 preview requires an administrator account.");
  const sessionSnapshot = capturePrivateSession();
  const previewYear = Number(year) || Number(new Intl.DateTimeFormat("en-GB", { year: "numeric", timeZone: "Europe/London" }).format(new Date()));
  const previewResults = scenario !== "official";
  const [preview, standings, release] = await Promise.all([
    supabaseClient.rpc("get_bom_admin_christmas_number_one_preview", { p_year: previewYear }),
    supabaseClient.rpc("get_bom_admin_christmas_number_one_results", {
      p_year: previewYear,
      p_preview: previewResults,
      p_scenario: previewResults ? scenario : "leader"
    }),
    supabaseClient.rpc("get_bom_admin_christmas_number_one_release", { p_year: previewYear })
  ]);
  const error = preview.error || standings.error || release.error;
  if (error) throw error;
  assertPrivateSessionCurrent(sessionSnapshot);
  return { state: preview.data, results: standings.data, release: release.data };
}

async function saveChristmasNumberOneAdminPreviewVote(year, canonicalRecordingId) {
  if (!currentUser || !isAdmin) throw new Error("Christmas Number 1 preview requires an administrator account.");
  const sessionSnapshot = capturePrivateSession();
  assertPrivateSessionCurrent(sessionSnapshot);
  const { data, error } = await supabaseClient.rpc("cast_bom_admin_christmas_number_one_preview_vote", {
    p_year: Number(year), p_canonical_recording_id: canonicalRecordingId
  });
  if (error) throw error;
  assertPrivateSessionCurrent(sessionSnapshot);
  return data;
}

async function resolveChristmasNumberOneAdminPreviewTie(year, canonicalRecordingId, note) {
  if (!currentUser || !isAdmin) throw new Error("Christmas Number 1 preview requires an administrator account.");
  const sessionSnapshot = capturePrivateSession();
  assertPrivateSessionCurrent(sessionSnapshot);
  const { data, error } = await supabaseClient.rpc("resolve_bom_admin_christmas_number_one_preview_tie", {
    p_year: Number(year),
    p_winner_canonical_recording_id: canonicalRecordingId,
    p_note: String(note || "")
  });
  if (error) throw error;
  assertPrivateSessionCurrent(sessionSnapshot);
  return data;
}

async function loadChristmasNumberOnePublicState(year) {
  if (!currentUser || memberFeatureMode("christmas-number-one") === "hidden") throw new Error("Christmas Number 1 is unavailable.");
  const sessionSnapshot = capturePrivateSession();
  const { data, error } = await supabaseClient.rpc("get_bom_christmas_number_one_state", { p_year: Number(year) || null });
  if (error) throw error;
  assertPrivateSessionCurrent(sessionSnapshot);
  return data;
}

async function saveChristmasNumberOneVote(year, canonicalRecordingId) {
  if (!currentUser || memberFeatureMode("christmas-number-one") !== "live") throw new Error("Christmas Number 1 voting is unavailable.");
  const sessionSnapshot = capturePrivateSession();
  assertPrivateSessionCurrent(sessionSnapshot);
  const { data, error } = await supabaseClient.rpc("cast_bom_christmas_number_one_vote", {
    p_year: Number(year), p_canonical_recording_id: canonicalRecordingId
  });
  if (error) throw error;
  assertPrivateSessionCurrent(sessionSnapshot);
  return data;
}

async function loadChristmasNumberOneArchive() {
  if (!currentUser || memberFeatureMode("christmas-number-one") === "hidden") throw new Error("Christmas Number 1 is unavailable.");
  const sessionSnapshot = capturePrivateSession();
  const { data, error } = await supabaseClient.rpc("get_bom_christmas_number_one_archive");
  if (error) throw error;
  assertPrivateSessionCurrent(sessionSnapshot);
  return data || [];
}

globalThis.mountChristmasNumberOneAdminPreview = async () => {
  if (!christmasNumberOneAdminPreview || !currentUser || !isAdmin) return false;
  const sessionSnapshot = capturePrivateSession();
  await loadChristmasNumberOneAssets();
  assertPrivateSessionCurrent(sessionSnapshot);
  return window.BOMChristmasNumberOneUI?.mountAdmin?.(christmasNumberOneAdminPreview) || false;
};

async function openChristmasNumberOne() {
  const sessionSnapshot = capturePrivateSession();
  await refreshFeatureStates();
  assertPrivateSessionCurrent(sessionSnapshot);
  if (!currentUser || memberFeatureMode("christmas-number-one") === "hidden") return false;
  await loadChristmasNumberOneAssets();
  assertPrivateSessionCurrent(sessionSnapshot);
  const mode = memberFeatureMode("christmas-number-one");
  return mode !== "hidden" && (window.BOMChristmasNumberOneUI?.openPublic(mode) || false);
}

async function manageChristmasNumberOneYear(year, action, winnerId, note) {
  if (!currentUser || !isAdmin) throw new Error("Christmas Number 1 administration requires an administrator account.");
  const sessionSnapshot = capturePrivateSession();
  const { error } = await supabaseClient.rpc("admin_set_bom_christmas_number_one_year", {
    p_year: year, p_action: action, p_winner_canonical_recording_id: winnerId || null, p_note: note || null
  });
  assertPrivateSessionCurrent(sessionSnapshot);
  if (error) throw error;
  void refreshFeatureStates(true);
}

function openUKNumberOnesCollection({ fromHistory = false } = {}) {
  if (!fromHistory) {
    window.history.replaceState({
      ...(window.history.state || {}),
      bomQuickRate: null,
      bomQuickRateCollection: null,
      bomQuickRateTrack: false,
      bomQuickRateArtist: false,
      bomQuickRateCollectionView: false,
      bomHistoricalDetail: false,
      historicalId: null,
      historicalOrigin: null,
      bomHistoricalList: false,
      bomNumberOneTrack: false,
      bomNumberOneSongId: null,
      bomNumberOneOrigin: null,
      bomDiscover: true,
      scrollY: window.scrollY
    }, "", window.location.href);
    window.history.pushState({
      bomQuickRateCollectionView: true,
      bomQuickRateCollection: "uk-number-ones"
    }, "", window.location.href);
  }
  return openQuickRate(
    { selectedCollection: "uk-number-ones" },
    { collectionHistoryOwned: true }
  );
}

window.BOMPresentationBridge = Object.freeze({
  showSection: async (sectionId) => {
    if (sectionId === "adminSection") {
      showOnlySection(sectionId);
      try {
        await ensureFullCatalogue();
        renderAdminDashboard();
      } catch (error) {
        setMessage(adminMessage, "The catalogue tools could not load, but isolated admin previews remain available.");
        console.warn("Admin catalogue unavailable", error);
      }
      return;
    }
    showOnlySection(sectionId);
  },
  showDiscover: () => {
    selectedItem = null;
    showOnlySection("recommendationsSection");
    renderRecommendations();
  },
  showQuickRate: () => openQuickRate(),
  showUKNumberOnes: () => openUKNumberOnesCollection(),
  showHigherLower: () => openHigherLower(),
  loadHigherLowerPool: mode => loadHigherLowerPool(mode),
  openHigherLowerItem: (mode, itemId) => openHigherLowerItem(mode, itemId),
  showQuickfire: () => openBOMGame("bom-quickfire", "BOMQuickfireUI", window.BOM_QUICKFIRE_FEATURE?.enabled === true),
  showDailyChallenge: () => openBOMGame("bom-daily-challenge", "BOMDailyChallengeUI", window.BOM_DAILY_CHALLENGE_FEATURE?.enabled === true),
  loadQuickfirePool: mode => loadHigherLowerPool(mode),
  loadDailyChallenge: mode => loadDailyChallenge(mode),
  submitDailyChallenge: (mode, answers) => submitDailyChallenge(mode, answers),
  startDailyChallenge: (mode, challengeDate) => startDailyChallenge(mode, challengeDate),
  showGamePreview: () => openGamePreview(),
  loadGamePreviewPool: (mode, seed) => loadGamePreviewPool(mode, seed),
  showBondSpecial: () => openBondSpecial(),
  showChristmasSpecial: () => openChristmasSpecial(),
  showChristmasNumberOne: () => openChristmasNumberOne(),
  loadBondMusicData: (manifest, mode) => loadBondMusicData(manifest, mode),
  saveBondTrackRating: (catalogueTrackId, rating) => saveBondTrackRating(catalogueTrackId, rating),
  loadChristmasMusicData: (manifest, mode) => loadChristmasMusicData(manifest, mode),
  saveChristmasTrackRating: (catalogueTrackId, rating) => saveChristmasTrackRating(catalogueTrackId, rating),
  loadChristmasNumberOneAdminPreview: (year, scenario) => loadChristmasNumberOneAdminPreview(year, scenario),
  saveChristmasNumberOneAdminPreviewVote: (year, canonicalRecordingId) => saveChristmasNumberOneAdminPreviewVote(year, canonicalRecordingId),
  resolveChristmasNumberOneAdminPreviewTie: (year, canonicalRecordingId, note) => resolveChristmasNumberOneAdminPreviewTie(year, canonicalRecordingId, note),
  manageChristmasNumberOneYear: (year, action, winnerId, note) => manageChristmasNumberOneYear(year, action, winnerId, note),
  loadChristmasNumberOnePublicState: year => loadChristmasNumberOnePublicState(year),
  saveChristmasNumberOneVote: (year, canonicalRecordingId) => saveChristmasNumberOneVote(year, canonicalRecordingId),
  loadChristmasNumberOneArchive: () => loadChristmasNumberOneArchive(),
  showSearch: () => showOnlySection("searchSection"),
  showCharts: () => window.goCharts(),
  showRatings: async () => {
    showOnlySection("librarySection");
    await ensureFullCatalogue();
    renderLibrary();
  },
  showSpotify: () => {
    showOnlySection("settingsSection");
    return refreshSpotifyConnectionUI();
  },
  connectSpotify: () => {
    showOnlySection("settingsSection");
    return connectSpotify();
  },
  showProfile: async () => {
    await ensureFullCatalogue();
    return showUserProfile();
  },
  logout: () => logOut(),
  prepareAuthentication: () => authCaptcha?.initialize(),
  runSearch: (term, { restore = false } = {}) => {
    if (restore && restoreMemberAlbumSearch(term)) return;
    if (globalSearchInput) globalSearchInput.value = String(term || "");
    showOnlySection("searchSection");
    return runGlobalSearch();
  },
  searchCatalogueSuggestions: (query, options) => searchCatalogueSuggestions(query, options),
  openSearchSuggestion: async (item) => {
    if (item.selection) {
      selectedItem = item.selection;
      triggerSelectedArtistEasterEgg(selectedItem);
      showOnlySection("detailSection");
      await renderSelectedItem();
      return;
    }
    if (item.kind === "Artist") return window.openArtistPage(item.title);
    const row = item.row;
    if (item.album && !allAlbums.some((album) => album.id === item.album.id)) allAlbums.push(item.album);
    if (item.kind === "Album" && !allAlbums.some((album) => album.id === row.id)) allAlbums.push(row);
    if (item.kind === "Track" && !allSongs.some((song) => song.id === row.id)) allSongs.push(row);
    selectedItem = {
      type: item.kind === "Album" ? "album" : "song", title: row.title, artist: row.artist,
      externalId: row.external_id || "", coverUrl: item.artworkUrl,
      releaseDate: (item.kind === "Album" ? row.original_release_date : item.album?.original_release_date) || row.release_date || "", albumId: item.kind === "Album" ? row.id : row.album_id,
      ...(item.kind === "Album" ? { savedAlbumId: row.id } : { savedSongId: row.id })
    };
    triggerSelectedArtistEasterEgg(selectedItem);
    showOnlySection("detailSection");
    await renderSelectedItem();
  },
  openArtist: (artistName) => window.openArtistPage(artistName),
  refreshDiscover: () => refreshDiscoverUI(),
  refreshCharts: () => loadCharts(),
  refreshRatings: async () => {
    const root = document.getElementById("librarySection");
    if (isStageOnePresentation() && window.BOMRatingsUI && root) root.innerHTML = window.BOMRatingsUI.renderLoading();
    try {
      await loadLibrary();
      renderLibrary();
    } catch (error) {
      if (isStageOnePresentation() && window.BOMRatingsUI && root) root.innerHTML = window.BOMRatingsUI.renderError();
    }
  },
  openAlbumById: (albumId) => openStageOneRatingsAlbum(albumId),
  openTrackById: async (songId, trigger = null) => {
    const song = allSongs.find((item) => Number(item.id) === Number(songId));
    if (!song) return;
    await openSongDetail(song, trigger);
  },
  loadHistoricalChartRatingSummaries,
  saveHistoricalChartEntryRating,
  loadHistoricalDiscovery: async () => {
    const sessionSnapshot = capturePrivateSession();
    const historicalCoversPromise = loadHistoricalCoverAllowlist();
    const rows = [];
    for (let offset = 0; ; offset += 1000) {
      const result = await supabaseClient.from("quick_rate_collection_tracks")
        .select("id,collection_key,chart_year,title,artist,first_number_one_date,weeks_at_number_one,number_one_runs,musicbrainz_recording_id,song_id,canonical_song_id,match_status")
        .eq("collection_key", "uk-number-ones")
        .order("id", { ascending: true })
        .range(offset, offset + 999);
      if (result.error) throw result.error;
      rows.push(...(result.data || []));
      if (!result.data || result.data.length < 1000) break;
    }
    const albumById = new Map(allAlbums.map((album) => [Number(album.id), album]));
    const matchingRows = window.BOMDiscoverHelpers?.numberOnes?.(rows) || [];
    const songIds = [...new Set(matchingRows.map((row) => Number(row.song_id)).filter((id) => Number.isSafeInteger(id) && id > 0))];
    const canonicalIds = [...new Set(matchingRows.map((row) => String(row.canonical_song_id || "").trim()).filter(Boolean))];
    const recordingIds = [...new Set(matchingRows.map((row) => String(row.musicbrainz_recording_id || "").trim()).filter(Boolean))];
    const historicalTitles = [...new Set(matchingRows.map((row) => String(row.title || "").trim()).filter(Boolean))];
    const unresolvedChartIds = matchingRows.filter(row => row.match_status === "unresolved" && !row.song_id).map(row => Number(row.id));
    const [directSongs, canonicalSongs, recordingSongs, titleSongs, provisionalSummaries, historicalCovers] = await Promise.all([
      fetchRowsInChunks("songs", "id", songIds, "id,title,artist,album_id,external_id,canonical_song_id,is_deleted"),
      fetchRowsInChunks("songs", "canonical_song_id", canonicalIds, "id,title,artist,album_id,external_id,canonical_song_id,is_deleted"),
      fetchRowsInChunks("songs", "external_id", recordingIds, "id,title,artist,album_id,external_id,canonical_song_id,is_deleted"),
      fetchRowsInChunks("songs", "title", historicalTitles, "id,title,artist,album_id,external_id,canonical_song_id,is_deleted"),
      loadHistoricalChartRatingSummaries(unresolvedChartIds).catch(() => new Map()),
      historicalCoversPromise
    ]);
    const songs = mergeRowsById(directSongs, [...canonicalSongs, ...recordingSongs, ...titleSongs]).filter((song) => !song.is_deleted);
    allSongs = mergeRowsById(allSongs, songs);
    const songsById = new Map(songs.map((song) => [Number(song.id), song]));
    const songsByCanonicalId = new Map();
    const songsByRecordingId = new Map();
    songs.forEach((song) => {
      const canonicalId = String(song.canonical_song_id || "").trim();
      if (canonicalId) songsByCanonicalId.set(canonicalId, [...(songsByCanonicalId.get(canonicalId) || []), song]);
      const recordingId = String(song.external_id || "").trim();
      if (recordingId) songsByRecordingId.set(recordingId, [...(songsByRecordingId.get(recordingId) || []), song]);
    });
    const artworkForSong = (song) => {
      const album = albumById.get(Number(song?.album_id));
      return album ? getAlbumArtworkUrl(album) : "";
    };
    const historicalIdentity = (title, artist) => `${normaliseCompare(title)}\n${normaliseCompare(artist)}`;
    const songsByHistoricalIdentity = new Map();
    songs.forEach((song) => {
      const key = historicalIdentity(song.title, song.artist);
      songsByHistoricalIdentity.set(key, [...(songsByHistoricalIdentity.get(key) || []), song]);
    });
    const resolveHistoricalSong = (row) => {
      return resolveHistoricalSongCandidate(row, {
        songsById,
        songsByCanonicalId,
        songsByRecordingId,
        songsByHistoricalIdentity,
        historicalIdentity
      }, artworkForSong);
    };
    const resolvedRows = matchingRows.map((row) => ({ row, song: resolveHistoricalSong(row) }));
    const resolvedSongIds = [...new Set(resolvedRows.map(({ song }) => Number(song?.id)).filter((id) => Number.isSafeInteger(id) && id > 0))];
    const resolvedCanonicalIds = [...new Set(resolvedRows.map(({ song, row }) => String(song?.canonical_song_id || row.canonical_song_id || "").trim()).filter(Boolean))];
    const [occurrenceRatings, canonicalRatings] = await Promise.all([
      fetchOwnerRowsInChunks(
        "song_ratings",
        "song_id",
        resolvedSongIds,
        "user_id,song_id,canonical_song_id,rating",
        sessionSnapshot.userId,
        sessionSnapshot
      ),
      fetchOwnerRowsInChunks(
        "song_ratings",
        "canonical_song_id",
        resolvedCanonicalIds,
        "user_id,song_id,canonical_song_id,rating",
        sessionSnapshot.userId,
        sessionSnapshot
      ),
      loadCommunityRatingContext({
        songs: resolvedRows.map(({ song }) => song).filter(Boolean),
        songRatingKeys: resolvedCanonicalIds.map((id) => `canonical:${id}`)
      })
    ]);
    assertPrivateSessionCurrent(sessionSnapshot);
    const historicalOwnerRatings = mergeRatingRows(
      [],
      [...occurrenceRatings, ...canonicalRatings],
      (rating) => `${rating.user_id}:${rating.canonical_song_id || `song:${rating.song_id}`}`
    );
    allSongRatings = mergeRatingRows(
      allSongRatings,
      historicalOwnerRatings,
      (rating) => `${rating.user_id}:${rating.canonical_song_id || `song:${rating.song_id}`}`
    );
    const ratingBySongId = new Map(historicalOwnerRatings.map((rating) => [Number(rating.song_id), Number(rating.rating)]));
    const ratingByCanonicalId = new Map(historicalOwnerRatings.map((rating) => [String(rating.canonical_song_id || "").trim(), Number(rating.rating)]));
    return {
      albums: allAlbums.filter((album) => !album.is_deleted).map((album) => {
        const community = getAlbumAverage(album.id);
        return {
          id: album.id, title: album.title, artist: album.artist,
          artworkUrl: getAlbumArtworkUrl(album),
          originalReleaseDate: album.original_release_date || "",
          releaseDate: album.release_date || "",
          releaseGroupId: album.musicbrainz_release_group_id || "",
          rating: community?.avg ?? null,
          ratingCountBand: community?.band || ""
        };
      }),
      numberOnes: resolvedRows.map(({ row, song }) => {
        const canonicalId = String(song?.canonical_song_id || row.canonical_song_id || "").trim();
        const community = song?.id ? getSongAverage(song.id) : null;
        return {
          ...row,
          resolvedSongId: song?.id || null,
          artworkUrl: artworkForSong(song) || historicalCovers.get(Number(row.id)) || "",
          communityAverage: community?.avg ?? null,
          communityRatingCountBand: community?.band || "",
          personalRating: ratingByCanonicalId.get(canonicalId) ?? ratingBySongId.get(Number(song?.id)) ?? null,
          provisionalRatingSummary: provisionalSummaries.get(Number(row.id)) || null
        };
      })
    };
  },
  openRequestedRoute: () => {
    const params = new URLSearchParams(window.location.search);
    if (!stageOneInitialDataReady || params.get("ui") === "legacy") return;
    if (params.get("view") === "search" && window.BOMSearchUI) {
      const query = params.get("q") || "";
      const shellInput = document.getElementById("bomV1Search");
      if (shellInput) shellInput.value = query;
      if (query) return window.BOMPresentationBridge.runSearch(query);
    }
    if (params.get("view") === "charts" && window.BOMChartsUI) return window.goCharts();
    if (params.get("view") === "ratings" && window.BOMRatingsUI) {
      showOnlySection("librarySection");
      return renderLibrary();
    }
  },
  getState: () => ({
    authenticated: Boolean(currentUser),
    displayName: getUserDisplayName(),
    isAdmin: Boolean(isAdmin),
    currentSectionId,
    spotifyConnected: spotifyConnectionState
  })
});

function createProfileModal() {

 injectProfileStyles();

 const modal = document.createElement("div");

 modal.id = "profileModal";

 modal.className = "profile-modal hidden";

 modal.setAttribute("aria-hidden", "true");

 modal.innerHTML = "";

 document.body.appendChild(modal);

 return modal;

}



function injectProfileStyles() {

 if (document.getElementById("profileFeatureStyles")) return;



 const style = document.createElement("style");

 style.id = "profileFeatureStyles";

 style.textContent = `

   .session-profile-btn {
     background: linear-gradient(135deg, rgba(255,45,141,0.92), rgba(0,212,255,0.92)) !important;
     border: 0 !important;
     border-radius: 18px !important;
     color: #fff !important;
     font: inherit !important;
     font-weight: 950 !important;
     cursor: pointer !important;
     padding: 10px 18px !important;
     box-shadow: 0 12px 34px rgba(0, 212, 255, 0.22), 0 12px 34px rgba(255, 45, 141, 0.18) !important;
   }

   .session-profile-btn:hover {
     filter: brightness(1.08) !important;
     transform: translateY(-1px) !important;
   }

   .profile-modal.hidden {
     display: none !important;
   }

   .profile-modal {
     position: fixed !important;
     inset: 0 !important;
     width: 100vw !important;
     height: 100vh !important;
     z-index: 999999 !important;
     display: flex !important;
     align-items: center !important;
     justify-content: center !important;
     padding: 20px !important;
     overflow: hidden !important;
   }
   .profile-modal-backdrop {
     position: absolute !important;
     inset: 0 !important;
     background: rgba(2, 6, 23, 0.78) !important;
     backdrop-filter: blur(16px) !important;
     -webkit-backdrop-filter: blur(16px) !important;
   }

   .profile-card-panel {
     position: relative !important;
     width: min(760px, 94vw) !important;
     max-height: 82vh !important;
     overflow: auto !important;
     border: 1px solid rgba(147, 51, 234, 0.58) !important;
     border-radius: 30px !important;
     background:
       radial-gradient(circle at top left, rgba(255, 45, 141, 0.32), transparent 28%),
       radial-gradient(circle at top right, rgba(0, 212, 255, 0.28), transparent 30%),
       linear-gradient(135deg, rgba(15, 23, 42, 0.98), rgba(5, 8, 22, 0.98)) !important;
     color: #fff !important;
     box-shadow: 0 34px 120px rgba(0,0,0,0.70), 0 0 0 1px rgba(255,255,255,0.05) inset !important;
     padding: 26px !important;
     animation: profilePopIn 0.22s ease-out !important;
   }

   @keyframes profilePopIn {
     from { opacity: 0; transform: translateY(18px) scale(0.98); }
     to { opacity: 1; transform: translateY(0) scale(1); }
   }

   .profile-card-header {
     display: flex !important;
     justify-content: space-between !important;
     gap: 18px !important;
     align-items: flex-start !important;
     margin-bottom: 22px !important;
   }

   .profile-card-header h2 {
     margin: 4px 0 0 !important;
     font-size: clamp(2rem, 4vw, 3.2rem) !important;
     line-height: 1 !important;
     letter-spacing: -0.04em !important;
   }

   .profile-card-header p {
     margin: 8px 0 0 !important;
     color: #cbd5e1 !important;
     font-weight: 900 !important;
     font-size: 1.05rem !important;
   }

   .profile-kicker {
     color: #22f5a7 !important;
     text-transform: uppercase !important;
     letter-spacing: 0.14em !important;
     font-size: 0.78rem !important;
     font-weight: 950 !important;
   }

   .profile-close-btn {
     width: 46px !important;
     height: 46px !important;
     min-width: 46px !important;
     border-radius: 50% !important;
     border: 1px solid rgba(255,255,255,0.18) !important;
     background: linear-gradient(135deg, rgba(255,45,141,0.95), rgba(0,212,255,0.95)) !important;
     color: white !important;
     font-size: 1.6rem !important;
     line-height: 1 !important;
     cursor: pointer !important;
     display: grid !important;
     place-items: center !important;
     box-shadow: 0 12px 32px rgba(0, 212, 255, 0.22) !important;
   }

   .profile-stats-grid {
     display: grid !important;
     grid-template-columns: repeat(3, minmax(0, 1fr)) !important;
     gap: 14px !important;
     margin-bottom: 24px !important;
   }

   .profile-stat-card {
     border-radius: 20px !important;
     background: rgba(255,255,255,0.08) !important;
     border: 1px solid rgba(255,255,255,0.13) !important;
     padding: 18px !important;
     min-height: 96px !important;
   }

   .profile-stat-number {
     font-size: 2.15rem !important;
     font-weight: 950 !important;
     color: #facc15 !important;
     line-height: 1 !important;
   }

   .profile-stat-label {
     color: #cbd5e1 !important;
     font-weight: 850 !important;
     margin-top: 8px !important;
   }

   .profile-section-title {
     color: #22f5a7 !important;
     text-transform: uppercase !important;
     letter-spacing: 0.12em !important;
     font-size: 0.92rem !important;
     font-weight: 950 !important;
     margin: 16px 0 12px !important;
   }

   .profile-top-albums {
     display: grid !important;
     gap: 10px !important;
   }

   .profile-album-row {
     display: grid !important;
     grid-template-columns: 38px 66px minmax(0, 1fr) 86px !important;
     align-items: center !important;
     gap: 14px !important;
     border-radius: 18px !important;
     padding: 11px 12px !important;
     background: rgba(255,255,255,0.065) !important;
     border: 1px solid rgba(255,255,255,0.11) !important;
     cursor: pointer !important;
     min-height: 88px !important;
     transition: transform 0.15s ease, border-color 0.15s ease, background 0.15s ease !important;
   }

   .profile-album-row:hover {
     border-color: rgba(34, 245, 167, 0.58) !important;
     transform: translateY(-1px) !important;
     background: rgba(255,255,255,0.09) !important;
   }

   .profile-album-rank {
     font-weight: 950 !important;
     color: #93c5fd !important;
     text-align: center !important;
     font-size: 1.05rem !important;
   }

   .profile-album-cover-wrap {
     width: 66px !important;
     height: 66px !important;
     overflow: hidden !important;
     border-radius: 14px !important;
     background: #0b1020 !important;
   }

   .profile-album-cover-wrap .media-cover,
   .profile-album-cover-wrap .media-cover-placeholder {
     width: 66px !important;
     height: 66px !important;
     max-width: 66px !important;
     min-height: 66px !important;
     border-radius: 14px !important;
     object-fit: cover !important;
     display: grid !important;
     place-items: center !important;
     font-size: 0.76rem !important;
     line-height: 1.1 !important;
     text-align: center !important;
     overflow: hidden !important;
   }

   .profile-album-main {
     min-width: 0 !important;
   }

   .profile-album-title {
     font-weight: 950 !important;
     font-size: 1rem !important;
     white-space: nowrap !important;
     overflow: hidden !important;
     text-overflow: ellipsis !important;
   }

   .profile-album-artist {
     color: #cbd5e1 !important;
     margin-top: 3px !important;
     font-size: 0.92rem !important;
     white-space: nowrap !important;
     overflow: hidden !important;
     text-overflow: ellipsis !important;
   }

   .profile-album-rating {
     color: #facc15 !important;
     font-weight: 950 !important;
     white-space: nowrap !important;
     font-size: 1rem !important;
     text-align: right !important;
   }

   .profile-help-note {
     color: #94a3b8 !important;
     font-size: 0.9rem !important;
     margin-top: 18px !important;
   }

   body.profile-open {
     overflow: hidden !important;
   }

   @media (max-width: 720px) {
     .profile-card-panel {
       padding: 20px !important;
     }

     .profile-stats-grid {
       grid-template-columns: 1fr !important;
     }

     .profile-album-row {
       grid-template-columns: 30px 54px minmax(0, 1fr) !important;
       gap: 10px !important;
     }

     .profile-album-rating {
       grid-column: 3 !important;
       text-align: left !important;
     }

     .profile-album-cover-wrap,
     .profile-album-cover-wrap .media-cover,
     .profile-album-cover-wrap .media-cover-placeholder {
       width: 54px !important;
       height: 54px !important;
       max-width: 54px !important;
       min-height: 54px !important;
     }
   }

 `;



 document.head.appendChild(style);

}



function cleanHandle(value) {
  return String(value || "")
    .trim()
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, "")
    .slice(0, 20);
}

function isValidHandle(handle) {
  return /^[a-z0-9_]{3,20}$/.test(handle);
}

async function updateCurrentUserHandle() {
  if (!currentUser) return;
  const sessionSnapshot = capturePrivateSession();

  const rawHandle = prompt("Choose your handle:", currentProfile?.handle || "");
  if (rawHandle === null) return;

  const newHandle = cleanHandle(rawHandle);

  if (!newHandle || newHandle.length < 3) {
    setMessage(globalSearchMessage, "Handle must be at least 3 characters.");
    return;
  }

  const { data: existing } = await supabaseClient
    .from("public_member_profiles")
    .select("id")
    .eq("handle", newHandle)
    .maybeSingle();

  if (!isPrivateSessionCurrent(sessionSnapshot)) return;

  if (existing && existing.id !== sessionSnapshot.userId) {
    setMessage(globalSearchMessage, "That handle is already taken.");
    return;
  }

  const { data, error } = await supabaseClient
    .from("profiles")
    .update({ handle: newHandle })
    .eq("id", sessionSnapshot.userId)
    .select("*")
    .single();

  if (error) {
    setMessage(globalSearchMessage, error.message);
    return;
  }

  if (!isPrivateSessionCurrent(sessionSnapshot)) return;

  currentProfile = data;
  updateSessionUI();
  renderProfileModalContent();
  setMessage(globalSearchMessage, "Handle updated.");
}



function getFallbackHandle() {
  const stableId = String(currentUser?.id || "").replace(/[^a-f0-9]/gi, "").slice(0, 16).toLowerCase();
  return `bom_${stableId || "member"}`;

}


function fixChartSectionHeadings() {
  document
    .querySelectorAll("h1, h2, h3, h4, .section-title")
    .forEach((heading) => {
      const text =
        normaliseText(
          heading.textContent || ""
        )
          .replace(/\s+/g, " ")
          .trim()
          .toLowerCase();

      if (
        text ===
        "your age range top albums"
      ) {
        heading.textContent =
          "Global Top Songs";
      }
    });
}

document.addEventListener(
  "DOMContentLoaded",
  () => {
    fixChartSectionHeadings();

    const chartHeadingObserver =
      new MutationObserver(() => {
        fixChartSectionHeadings();
      });

    chartHeadingObserver.observe(
      document.body,
      {
        childList: true,
        subtree: true
      }
    );
  }
);

async function loadChartSongContext(songRows, sessionSnapshot = capturePrivateSession()) {
  if (fullCatalogueReady) return;

  const songIds = [...new Set((songRows || [])
    .map((row) => Number(row.item_id))
    .filter((id) => Number.isSafeInteger(id) && id > 0))];
  if (!songIds.length) return;

  const songColumns = "id,title,artist,album_id,external_source,external_id,canonical_song_id,track_position,is_deleted";
  const seedSongs = await fetchRowsInChunks("songs", "id", songIds, songColumns);
  const canonicalIds = seedSongs.map(getCanonicalSongId).filter(Boolean);
  const recordingIds = seedSongs
    .filter((song) => !getCanonicalSongId(song))
    .map(getConfirmedMusicBrainzRecordingId)
    .filter(Boolean);
  const [canonicalOccurrences, recordingOccurrences] = await Promise.all([
    fetchRowsInChunks("songs", "canonical_song_id", canonicalIds, songColumns),
    fetchRowsInChunks("songs", "external_id", recordingIds, songColumns)
  ]);
  const chartSongs = mergeRowsById(seedSongs, [...canonicalOccurrences, ...recordingOccurrences])
    .filter((song) => !song.is_deleted);
  const albumIds = [...new Set(chartSongs
    .map((song) => Number(song.album_id))
    .filter((id) => Number.isSafeInteger(id) && id > 0))];
  const knownAlbumIds = new Set(allAlbums.map((album) => Number(album.id)));
  const missingAlbumIds = albumIds.filter((id) => !knownAlbumIds.has(id));
  const [albums] = await Promise.all([
    fetchRowsInChunks(
      "albums",
      "id",
      missingAlbumIds,
      "id,title,artist,external_source,external_id,cover_art_url,release_date,original_release_date,custom_cover,is_deleted"
    )
  ]);

  assertPrivateSessionCurrent(sessionSnapshot);
  allAlbums = mergeRowsById(allAlbums, albums.filter((album) => !album.is_deleted));
  allSongs = mergeRowsById(allSongs, chartSongs);
  mergeCommunitySongRatingSummaries((songRows || []).map((row) => {
    const song = chartSongs.find((candidate) => Number(candidate.id) === Number(row.item_id));
    return {
      rating_key: getCommunitySongRatingKey(song || { id: row.item_id }),
      canonical_song_id: getCanonicalSongId(song) || null,
      song_id: song?.id || row.item_id,
      rounded_average: row.rounded_average,
      rating_count_band: row.rating_count_band
    };
  }));
}

function rankCommunityChartRows(rows) {
  return [...(rows || [])].sort((left, right) =>
    Number(right.rounded_average) - Number(left.rounded_average) ||
    getCommunityRatingBandRank(right.rating_count_band) - getCommunityRatingBandRank(left.rating_count_band)
  );
}

async function loadCharts() {
  const sessionSnapshot = capturePrivateSession();
  const chartRoot = document.getElementById("chartsSection");
  if (isStageOnePresentation() && window.BOMChartsUI) {
    chartRoot.innerHTML = window.BOMChartsUI.renderLoading();
  } else {
  globalAlbumCharts.innerHTML = "<p class='small'>Loading albums...</p>";
  ageAlbumCharts.innerHTML = "<p class='small'>Loading songs...</p>";
  }

  fixChartSectionHeadings();

  const [albumResult, songResult] = await Promise.all([
    supabaseClient
      .from("album_rating_charts")
      .select("item_id,item_type,title,artist,cover_art_url,rounded_average,rating_count_band")
      .order("rounded_average", { ascending: false })
      .limit(20),
    supabaseClient
      .from("song_rating_charts")
      .select("item_id,item_type,title,artist,album_id,rounded_average,rating_count_band")
      .order("rounded_average", { ascending: false })
      .limit(20)
  ]);
  if (!isPrivateSessionCurrent(sessionSnapshot)) return;
  const { data: albums, error: albumError } = albumResult;
  const { data: songs, error: songError } = songResult;

  if (albumError) {
    if (isStageOnePresentation() && window.BOMChartsUI) {
      chartRoot.innerHTML = window.BOMChartsUI.renderError();
      return;
    }
    globalAlbumCharts.innerHTML = `<p class="small">${escapeHtml(albumError.message)}</p>`;
    return;
  }

  if (songError) {
    if (isStageOnePresentation() && window.BOMChartsUI) {
      chartRoot.innerHTML = window.BOMChartsUI.renderError();
      return;
    }
    ageAlbumCharts.innerHTML = `<p class="small">${escapeHtml(songError.message)}</p>`;
    return;
  }

  const rankedAlbums = rankCommunityChartRows(albums);
  const rankedSongs = rankCommunityChartRows(songs);

  if (isStageOnePresentation() && window.BOMChartsUI) {
    try {
      await loadChartSongContext(rankedSongs, sessionSnapshot);
    } catch (error) {
      if (!isPrivateSessionCurrent(sessionSnapshot)) return;
      console.error("Chart context load failed", getBoundedCatalogueDiagnostic(error));
      chartRoot.innerHTML = window.BOMChartsUI.renderError();
      return;
    }
    if (!isPrivateSessionCurrent(sessionSnapshot)) return;
    chartRoot.innerHTML = window.BOMChartsUI.render(buildStageOneChartsModel(rankedAlbums, rankedSongs));
    return;
  }

  globalAlbumCharts.innerHTML = `
    <h3>🔥 Top 10 Albums</h3>
    ${renderChartRows(rankedAlbums)}
  `;

  ageAlbumCharts.innerHTML = `
    <h3>🎵 Top 10 Songs</h3>
    ${renderChartRows(rankedSongs)}
  `;

  fixChartSectionHeadings();
}

function buildStageOneChartsModel(albumRows, songRows) {
  const albums = dedupeChartRows(albumRows).map((row) => {
    const album = allAlbums.find((item) => Number(item.id) === Number(row.item_id));
    return {
      id: row.item_id,
      title: row.title || "Untitled album",
      artist: row.artist || album?.artist || "Unknown artist",
      year: String(album?.original_release_date || album?.release_date || "").match(/\b\d{4}\b/)?.[0] || "",
      artworkUrl: row.cover_art_url || row.cover_url || row.image_url || (album ? getAlbumArtworkUrl(album) : ""),
      averageRating: row.rounded_average,
      ratingCountBand: normaliseCommunityRatingCountBand(row.rating_count_band)
    };
  }).sort((a, b) => b.averageRating - a.averageRating || getCommunityRatingBandRank(b.ratingCountBand) - getCommunityRatingBandRank(a.ratingCountBand));
  const rowsByIdentity = new Map();
  (songRows || []).forEach((row) => {
    const song = allSongs.find((item) => Number(item.id) === Number(row.item_id)) || {
      id: row.item_id,
      title: row.title,
      artist: row.artist,
      album_id: row.album_id
    };
    const identity = getSongRatingIdentity(song);
    if (!rowsByIdentity.has(identity)) rowsByIdentity.set(identity, { row, song });
  });
  const tracks = [...rowsByIdentity.values()].map(({ row, song }) => {
    const occurrences = allSongs.filter(item => getSongRatingIdentity(item) === getSongRatingIdentity(song));
    song = getPreferredSongOccurrence(occurrences) || song;
    const album = allAlbums.find((item) => Number(item.id) === Number(song.album_id));
    return {
      id: song.id,
      title: song.title || row.title || "Untitled track",
      artist: song.artist || row.artist || album?.artist || "Unknown artist",
      albumTitle: album?.title || "",
      year: String(album?.original_release_date || album?.release_date || "").match(/\b\d{4}\b/)?.[0] || "",
      artworkUrl: album ? getAlbumArtworkUrl(album) : "",
      averageRating: row.rounded_average,
      ratingCountBand: normaliseCommunityRatingCountBand(row.rating_count_band)
    };
  }).sort((a, b) => b.averageRating - a.averageRating || getCommunityRatingBandRank(b.ratingCountBand) - getCommunityRatingBandRank(a.ratingCountBand));
  return { albums, tracks };
}

function renderAlbumCharts(albums) {
  globalAlbumCharts.innerHTML = `
    <h2>🔥 Top 10 Albums</h2>
    <div class="chart-grid">
      ${albums.map((a, i) => `
        <div class="chart-card" data-id="${a.item_id}" data-type="album">
          <div class="chart-rank">#${i + 1}</div>
          <div class="chart-title">${a.title}</div>
          <div class="chart-artist">${a.artist}</div>
          <div class="chart-rating">⭐ ${Number(a.rounded_average).toFixed(1)} · ${escapeHtml(formatCommunityRatingBand(a.rating_count_band))}</div>
        </div>
      `).join("")}
    </div>
  `;
}

function renderSongCharts(songs) {
  ageAlbumCharts.innerHTML = `
    <h2>🎵 Top 10 Songs</h2>
    <div class="chart-grid">
      ${songs.map((s, i) => `
        <div class="chart-card" data-id="${s.item_id}" data-type="song">
          <div class="chart-rank">#${i + 1}</div>
          <div class="chart-title">${s.title}</div>
          <div class="chart-artist">${s.artist}</div>
          <div class="chart-rating">⭐ ${Number(s.rounded_average).toFixed(1)} · ${escapeHtml(formatCommunityRatingBand(s.rating_count_band))}</div>
        </div>
      `).join("")}
    </div>
  `;
}

function dedupeChartRows(rows) {
  const seen = new Set();

  return (rows || []).filter((row) => {
    if (row.item_type !== "album") return true;

    const a = normaliseCompare(row.title || "");
    const b = normaliseCompare(row.artist || "");

    const key = [a, b].sort().join("|");

    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function renderChartRows(rows) {
  if (!rows.length) return `<p class="small">No chart data yet.</p>`;

  return `
    <div class="chart-list">
	${dedupeChartRows(rows).slice(0, 10).map((row, index) => {
  const cover =
    row.cover_art_url ||
    row.cover_url ||
    row.image_url ||
    "";

  return `
    <div class="chart-row"
  data-chart-type="${row.item_type}"
  data-chart-id="${row.item_id}"
  data-chart-title="${escapeHtml(row.title || "")}"
  data-chart-artist="${escapeHtml(row.artist || "")}"
>
      
      <div class="chart-rank">#${index + 1}</div>

      <div class="chart-art">
        ${cover
          ? `<img src="${cover}" alt="${escapeHtml(row.title)}">`
          : `<div class="chart-art-placeholder">🎵</div>`}
      </div>

      <div class="chart-info">
        <div class="chart-title">${escapeHtml(row.title)}</div>
        <div class="chart-artist">${escapeHtml(row.artist || "Unknown artist")}</div>
      </div>

      <div class="chart-meta">
        ⭐ ${Number(row.rounded_average).toFixed(1)} · ${escapeHtml(formatCommunityRatingBand(row.rating_count_band))}
      </div>

    </div>
  `;
}).join("")}
    </div>
  `;
}

async function getChartPosition(itemType, itemId) {
  const viewName = itemType === "song" ? "song_rating_charts" : "album_rating_charts";

  const { data, error } = await supabaseClient
    .from(viewName)
    .select("item_id, rounded_average, rating_count_band")
    .order("rounded_average", { ascending: false });

  if (error || !data) return null;

  const ranked = [...data].sort((left, right) =>
    Number(right.rounded_average) - Number(left.rounded_average) ||
    getCommunityRatingBandRank(right.rating_count_band) - getCommunityRatingBandRank(left.rating_count_band)
  );
  const index = ranked.findIndex((row) => Number(row.item_id) === Number(itemId));

  return index >= 0 ? index + 1 : null;
}

async function ensureUserProfile() {
  if (!currentUser) {
    currentProfile = null;
    return null;
  }

  const sessionSnapshot = capturePrivateSession();
  const sessionUser = currentUser;
  const meta = sessionUser.user_metadata || {};
  const fallbackHandle = getFallbackHandle();

  const metadataHandle = cleanHandle(meta.handle || "");
  const preferredHandle = metadataHandle || fallbackHandle;
  const metadataBirthYear = Number(meta.birth_year || 0) || null;

  try {
    const { data: existing, error: selectError } = await supabaseClient
      .from("profiles")
      .select("id, handle, member_number, created_at, is_admin, birth_year, is_founding_member, public_top_albums_enabled")
      .eq("id", sessionSnapshot.userId)
      .maybeSingle();

    assertPrivateSessionCurrent(sessionSnapshot);

    if (selectError && selectError.code !== "PGRST116") {
      console.error("Profile lookup failed", selectError);
      return null;
    }

    if (existing) {
  if (!existing.birth_year && metadataBirthYear) {
    const { data: updatedProfile, error: updateError } = await supabaseClient
      .from("profiles")
      .update({
        birth_year: metadataBirthYear
      })
      .eq("id", sessionSnapshot.userId)
      .select("id, handle, member_number, created_at, is_admin, birth_year, is_founding_member, public_top_albums_enabled")
      .single();

    assertPrivateSessionCurrent(sessionSnapshot);

    if (updateError) {
      console.error("Birth year update failed", updateError);
      currentProfile = existing;
      return currentProfile;
    }

    currentProfile = updatedProfile;
    return currentProfile;
  }

  currentProfile = existing;
  return currentProfile;
}

    let insertedProfile = null;

    const firstAttempt = await supabaseClient
      .from("profiles")
      .insert({
        id: sessionSnapshot.userId,
        handle: preferredHandle,
        birth_year: metadataBirthYear
      })
      .select("id, handle, member_number, created_at, is_admin, birth_year, is_founding_member, public_top_albums_enabled")
      .single();

    assertPrivateSessionCurrent(sessionSnapshot);

    if (firstAttempt.error) {
      const suffix = String(sessionSnapshot.userId || "")
        .replace(/-/g, "")
        .slice(0, 5);

      const backupHandle = cleanHandle(`${preferredHandle}_${suffix}`);

      const secondAttempt = await supabaseClient
        .from("profiles")
        .insert({
          id: sessionSnapshot.userId,
          handle: backupHandle,
          birth_year: metadataBirthYear
        })
        .select("id, handle, member_number, created_at, is_admin, birth_year, is_founding_member, public_top_albums_enabled")
        .single();

      assertPrivateSessionCurrent(sessionSnapshot);

      if (!secondAttempt.error) {
        insertedProfile = secondAttempt.data;
      } else {
        console.error("Profile insert failed", secondAttempt.error);
      }
    } else {
      insertedProfile = firstAttempt.data;
    }

    currentProfile = insertedProfile;
    return currentProfile;
  } catch (err) {
    if (isStalePrivateSessionError(err)) return null;
    console.error("ensureUserProfile failed", err);
    if (isPrivateSessionCurrent(sessionSnapshot)) currentProfile = null;
    return null;
  }
}

function syncPublicTopAlbumsSharingControls(message = "") {
  const toggle = document.getElementById("publicTopAlbumsToggle");
  const status = document.getElementById("publicTopAlbumsMessage");
  if (!toggle) return;

  const ready = Boolean(currentUser?.id && currentProfile?.id === currentUser.id);
  const enabled = ready && currentProfile?.public_top_albums_enabled === true;
  toggle.checked = enabled;
  toggle.disabled = !ready;

  if (status) {
    status.textContent = message || (
      !currentUser
        ? "Sign in to choose your public profile sharing preference."
        : !ready
          ? "Loading your sharing preference…"
          : enabled
            ? "Sharing is on. Your public profile shows up to ten top-rated albums and their scores."
            : "Sharing is off. Your top-rated albums are visible only to you."
    );
  }
}

async function updatePublicTopAlbumsSharing(enabled) {
  const toggle = document.getElementById("publicTopAlbumsToggle");
  if (!currentUser?.id || !currentProfile) {
    syncPublicTopAlbumsSharingControls("Sign in to change this preference.");
    return false;
  }

  const sessionSnapshot = capturePrivateSession();
  if (toggle) toggle.disabled = true;
  setMessage(document.getElementById("publicTopAlbumsMessage"), "Saving your privacy preference…");

  try {
    const { data, error } = await supabaseClient.rpc("set_public_top_albums_sharing", {
      p_enabled: enabled === true
    });

    if (error) throw error;
    if (!isPrivateSessionCurrent(sessionSnapshot)) return false;
    if (typeof data !== "boolean") throw new Error("The sharing preference response was invalid.");

    currentProfile = {
      ...currentProfile,
      public_top_albums_enabled: data
    };
    syncPublicTopAlbumsSharingControls(
      data === true
        ? "Sharing is on. Your public profile now shows up to ten top-rated albums and their scores."
        : "Sharing is off. Your top-rated albums are now private."
    );
    if (profileModal && !profileModal.classList.contains("hidden")) renderProfileModalContent();
    return true;
  } catch (error) {
    console.error("Profile sharing preference update failed", error);
    if (isPrivateSessionCurrent(sessionSnapshot)) {
      syncPublicTopAlbumsSharingControls("We could not save that preference. Your previous setting is unchanged.");
    }
    return false;
  }
}

document.getElementById("publicTopAlbumsToggle")?.addEventListener("change", (event) => {
  void updatePublicTopAlbumsSharing(event.currentTarget.checked);
});


function getUserDisplayName() {

 if (!currentUser) return "Not logged in";

 if (currentProfile?.handle) return `@${currentProfile.handle}`;

 return currentUser.email || "Logged in";

}



function getAlbumsRatedCountForCurrentUser() {

 if (!currentUser) return 0;

 return new Set(

   allAlbumRatings

     .filter((row) => row.user_id === currentUser.id)

     .map((row) => Number(row.album_id))

 ).size;

}



function getSongsRatedCountForCurrentUser() {

 if (!currentUser) return 0;

 return new Set(

   allSongRatings

     .filter((row) => row.user_id === currentUser.id)

     .map((row) => Number(row.song_id))

 ).size;

}



function getTopRatedAlbumsForCurrentUser(limit = 10) {

 if (!currentUser) return [];



 return allAlbumRatings

   .filter((row) => row.user_id === currentUser.id)

   .map((ratingRow) => {

     const album = allAlbums.find((item) => Number(item.id) === Number(ratingRow.album_id));

     return album

       ? {

           album,

           rating: Number(ratingRow.rating)

         }

       : null;

   })

   .filter(Boolean)

   .sort((a, b) => {

     if (b.rating !== a.rating) return b.rating - a.rating;

     return normaliseCompare(a.album.title).localeCompare(normaliseCompare(b.album.title));

   })

   .slice(0, limit);

}



function renderProfileModalContent() {

 if (!profileModal || !currentUser) return;



 const displayHandle = currentProfile?.handle ? `@${currentProfile.handle}` : currentUser.email;

 const memberNumber = currentProfile?.member_number ? `#${currentProfile.member_number}` : "Pending";

 const albumsRated = getAlbumsRatedCountForCurrentUser();

 const songsRated = getSongsRatedCountForCurrentUser();

 const artistsFollowed = followedArtists.length;

 const topAlbums = getTopRatedAlbumsForCurrentUser(10);



 profileModal.innerHTML = `

   <div class="profile-modal-backdrop" data-profile-close="true"></div>

   <div class="profile-card-panel" role="dialog" aria-modal="true" aria-label="Profile statistics">

     <div class="profile-card-header">

       <div>

         <div class="profile-kicker">Bank of Music profile</div>

         <h2>${escapeHtml(displayHandle)}${window.BOMEarlyAccess?.badge(currentProfile?.is_founding_member) || ""}</h2>

         <p>Member ${escapeHtml(memberNumber)}</p>
<button type="button" id="editHandleBtn" class="secondary-btn">Edit handle</button>
<button type="button" id="logoutProfileBtn" class="secondary-btn">Logout</button>

       </div>

       <button type="button" class="profile-close-btn" data-profile-close="true">×</button>

     </div>



     <div class="profile-stats-grid">

       <div class="profile-stat-card">

         <div class="profile-stat-number">${albumsRated}</div>

         <div class="profile-stat-label">Albums rated</div>

       </div>

       <div class="profile-stat-card">

         <div class="profile-stat-number">${songsRated}</div>

         <div class="profile-stat-label">Tracks rated</div>

       </div>

       <div class="profile-stat-card">

         <div class="profile-stat-number">${artistsFollowed}</div>

         <div class="profile-stat-label">Artists followed</div>

       </div>

     </div>



     <div class="profile-section-title">Your top 10 rated albums</div>

     <div class="profile-top-albums">

       ${topAlbums.length

         ? topAlbums.map((item, index) => `

             <div class="profile-album-row" data-profile-album-id="${item.album.id}">

               <div class="profile-album-rank">${index + 1}</div>

               <div class="profile-album-cover-wrap">

                 ${getAlbumCoverMarkup(getAlbumArtworkUrl(item.album), `${item.album.title} cover`)}

               </div>

               <div class="profile-album-main">

                 <div class="profile-album-title">${escapeHtml(item.album.title)}</div>

                 <div class="profile-album-artist">${escapeHtml(item.album.artist || "")}</div>

               </div>

               <div class="profile-album-rating">${isStageOnePresentation() ? "" : "⭐ "}${item.rating}/10</div>

             </div>

           `).join("")

         : `<p class="small">No rated albums yet.</p>`}

     </div>



     <div class="profile-help-note">

       Your email is never shown. ${currentProfile?.public_top_albums_enabled === true
         ? "You have chosen to share up to 10 top-rated albums and their scores on your public profile. Your other ratings stay private."
         : "These ratings are visible only to you. Top-ten album sharing is private by default and can be enabled in Account settings."}

     </div>

   </div>

 `;

}



async function showUserProfile() {

 if (!currentUser || !profileModal) return;



 await ensureUserProfile();

 await loadLibrary();

 renderProfileModalContent();



 profileModal.classList.remove("hidden");

 profileModal.setAttribute("aria-hidden", "false");

 document.body.classList.add("profile-open");

}



function hideUserProfile() { 

 if (!profileModal) return;
 window.BOMAchievements?.clearShowcase?.();

 profileModal.classList.add("hidden");

 profileModal.setAttribute("aria-hidden", "true");

 document.body.classList.remove("profile-open");

}

function showUserAccountMenu() {
  if (!currentUser) return;

  const existingMenu = document.getElementById("accountDropdown");

  if (existingMenu) {
    existingMenu.remove();
    return;
  }

  const handle = currentProfile?.handle
    ? `@${currentProfile.handle}`
    : "My account";

  const email = currentUser.email || "";

  const menu = document.createElement("div");
  menu.id = "accountDropdown";
  menu.className = "account-dropdown";

  menu.innerHTML = `
    <div class="account-dropdown-header">
      <strong>${escapeHtml(handle)}</strong>
      <span>${escapeHtml(email)}</span>
    </div>

    <button type="button" id="accountProfileBtn">
      👤 My profile
    </button>

    <button type="button" id="accountSettingsBtn">
      ⚙️ Account settings
    </button>

    <button type="button" id="accountLogoutBtn" class="account-logout-btn">
      ↪ Logout
    </button>
  `;

  document.body.appendChild(menu);

  const handleButton = sessionStatus?.querySelector(".session-profile-btn");

  if (handleButton) {
    const rect = handleButton.getBoundingClientRect();

    menu.style.top = `${rect.bottom + window.scrollY + 10}px`;
    menu.style.left = `${Math.max(
      12,
      rect.right + window.scrollX - menu.offsetWidth
    )}px`;
  }

  document
    .getElementById("accountProfileBtn")
    ?.addEventListener("click", async () => {
      menu.remove();
      await showUserProfile();
    });

  document
    .getElementById("accountSettingsBtn")
    ?.addEventListener("click", () => {
      menu.remove();
      showOnlySection("settingsSection");
      syncPublicTopAlbumsSharingControls();
    });

  document
    .getElementById("accountLogoutBtn")
    ?.addEventListener("click", async () => {
      menu.remove();
      await logOut();
    });
}

document.addEventListener("click", (event) => {
  const menu = document.getElementById("accountDropdown");

  if (!menu) return;

  const clickedMenu = event.target.closest("#accountDropdown");
  const clickedHandle = event.target.closest(".session-profile-btn");

  if (!clickedMenu && !clickedHandle) {
    menu.remove();
  }
});

function updateSessionUI() {
  if (!sessionStatus || !authCard || passwordRecovery?.isActive()) return;
  globalThis.window?.BOMAchievements?.sync(currentUser?.is_anonymous ? "" : currentUser?.id || "");

  if (currentUser) {
    const displayName = getUserDisplayName();

    sessionStatus.innerHTML = `
      <button type="button" class="session-profile-btn" title="Open account menu">
        ${escapeHtml(displayName)} ▼
      </button>
    `;

    sessionStatus.classList.add("session-clickable");
    authCard.classList.add("hidden");
  } else {
    currentProfile = null;

    sessionStatus.textContent = "Not logged in";
    sessionStatus.classList.remove("session-clickable");
    authCard.classList.remove("hidden");
  }

  updateAdminAccessUI();
  syncPublicTopAlbumsSharingControls();
  if (currentUser && isAdmin && window.BOM_DISABLE_OPTIONAL_EDGE_ADMIN_TOOLS !== true) {
    window.BOMEmailAnnouncements?.loadAdmin(supabaseClient);
  }
}

function updateAdminAccessUI() {

 isAdmin = Boolean(currentProfile?.is_admin);

 document.querySelectorAll("[data-admin-only='true']").forEach((element) => {

   element.classList.toggle("hidden", !isAdmin);

 });

 if (!isAdmin && adminSection) {

   adminSection.classList.add("hidden");

 }

 if (currentUser) void refreshFeatureStates(true);

}



function handleScrollState() {

  const header = document.getElementById("mainHeader");

  if (!header) return;



  if (window.scrollY > 50) {

    header.classList.add("header-small");

    document.body.classList.add("header-shrunk");

  } else {

    header.classList.remove("header-small");

    document.body.classList.remove("header-shrunk");

  }

}



function buildFallbackMarkup(text, className) {

  return `<div class="${className}">${escapeHtml(text)}</div>`;

}



function buildSafeImageMarkup(url, altText, imageClass, fallbackClass, fallbackText) {

  if (!url) {

    return buildFallbackMarkup(fallbackText, fallbackClass);

  }



  return `

    <img

      class="${imageClass}"

      src="${escapeHtml(url)}"

      alt="" aria-label="${escapeHtml(altText)}"

      loading="lazy"

      decoding="async"

      referrerpolicy="no-referrer"

      onerror="this.onerror=null; this.style.display='none'; this.insertAdjacentHTML('afterend', '<div class=&quot;${fallbackClass}&quot;>${escapeHtml(fallbackText)}</div>');">

  `;

}



function getPosterCoverMarkup(url, altText) {

  return buildSafeImageMarkup(url, altText, "poster-image", "poster-placeholder", "No cover");

}



function getAlbumCoverMarkup(url, altText) {

  return buildSafeImageMarkup(url, altText, "media-cover", "media-cover-placeholder", "No cover");

}



function getLargeCoverMarkup(url, alt = "") {
  const initial = (alt || "?").trim().charAt(0).toUpperCase();

  if (!url) {
    return `<div class="artist-initial-large">${escapeHtml(initial)}</div>`;
  }

  return `
    <div class="artist-image-wrap">
      <img
        src="${url}"
        alt="${escapeHtml(alt)}"
        class="large-cover-image"
        loading="eager"
        onerror="this.style.display='none'; this.nextElementSibling.style.display='flex';"
      >
      <div class="artist-initial-large" style="display:none;">${escapeHtml(initial)}</div>
    </div>
  `;
}



function getAlbumArtworkUrl(item) {

  if (!item) return "";



  const directUrl =

    item.custom_cover ||

    item.cover_art_url ||

    item.coverUrl ||

    item.cover_url ||

    item.artwork_url ||

    "";



  if (directUrl) return directUrl;



  const externalId = item.external_id || item.externalId || "";



  if (externalId) {

    return `https://coverartarchive.org/release/${encodeURIComponent(externalId)}/front-250`;

  }



  return "";

}





function renderSelectedAdminControls(options = {}) {

  if (!isAdmin) return "";

  const albumId = options.albumId || "";
  const songId = options.songId || "";
  const buttons = [];

  if (albumId) {
    buttons.push(`<button class="admin-selected-edit-title-btn" data-album-id="${albumId}">Edit title</button>`);
    buttons.push(`<button class="admin-selected-edit-cover-btn" data-album-id="${albumId}">🖼 Edit cover</button>`);
    buttons.push(`<button class="admin-selected-delete-album-btn danger-btn" data-album-id="${albumId}">🗑 Hide album</button>`);
  }

  if (songId) {
    buttons.push(`<button class="admin-selected-delete-song-btn danger-btn" data-song-id="${songId}">🗑 Hide song</button>`);
  }

  if (!buttons.length) return "";

  return `
    <div class="selected-admin-controls">
      <div class="selected-admin-title">Admin controls</div>
      <div class="selected-admin-buttons">
        ${buttons.join("")}
      </div>
    </div>
  `;
}

function isArtistFollowed(artistName) {

  const target = normaliseCompare(artistName);

  return followedArtists.some((row) => normaliseCompare(row.artist_name) === target);

}



function renderFollowControls(artistName) {

  if (isArtistFollowed(artistName)) {

    return `

      <div class="following-row">

        <div class="following-badge">Following artist</div>

        <button id="unfollowSelectedArtistBtn" class="unfollow-btn">Unfollow</button>

      </div>

    `;

  }



  return `

    <div class="detail-actions">

      <button id="followSelectedArtistBtn" class="secondary-btn">Follow artist</button>

    </div>

  `;

}



function getSavedAlbumByExternalId(externalId) {

  if (!externalId) return null;

  const matches = allAlbums.filter((album) =>
    (album.external_source === "musicbrainz" && album.external_id === externalId) ||
    album.musicbrainz_release_id === externalId
  );
  return matches.length === 1 ? matches[0] : null;

}



function getSavedSongByExternalId(externalId, { songId = null, albumId = null, releaseTitle = "" } = {}) {

  if (!externalId) return null;

  const matches = allSongs.filter(

    (song) => song.external_source === "musicbrainz" && song.external_id === externalId

  );

  if (songId) {
    return matches.find((song) => Number(song.id) === Number(songId)) || null;
  }

  if (albumId) {
    return matches.find((song) => Number(song.album_id) === Number(albumId)) || null;
  }

  if (releaseTitle) {
    const byRelease = matches.filter((song) => {
      const album = allAlbums.find((candidate) => Number(candidate.id) === Number(song.album_id));
      return album && normaliseAlbumTitleKey(album.title) === normaliseAlbumTitleKey(releaseTitle);
    });
    return byRelease.length === 1 ? byRelease[0] : null;
  }

  return matches.length === 1 ? matches[0] : null;

}

function getSavedSongByTitleArtist(title, artist, { albumId = null } = {}) {
  const matches = allSongs.filter((song) =>
    normaliseCompare(song.title) === normaliseCompare(title) &&
    normaliseCompare(song.artist) === normaliseCompare(artist)
  );
  if (albumId) {
    return matches.find((song) => Number(song.album_id) === Number(albumId)) || null;
  }
  return matches.length === 1 ? matches[0] : null;
}



function getSavedAlbumsByArtist(artistName) {

  return allAlbums.filter((album) => normaliseCompare(album.artist) === normaliseCompare(artistName));

}



function getSavedSongsByArtist(artistName) {

  return allSongs.filter((song) => normaliseCompare(song.artist) === normaliseCompare(artistName));

}



function getAlbumNameById(albumId) {

  const album = allAlbums.find((row) => Number(row.id) === Number(albumId));

  return album ? album.title : "";

}

const COMMUNITY_RATING_COUNT_BANDS = new Set(["2–5", "3–5", "6–10", "11+"]);

function normaliseCommunityRatingCountBand(value) {
  const band = String(value || "").trim();
  return COMMUNITY_RATING_COUNT_BANDS.has(band) ? band : "";
}

function getCommunityRatingBandRank(value) {
  const band = normaliseCommunityRatingCountBand(value);
  return band === "11+" ? 3 : band === "6–10" ? 2 : band ? 1 : 0;
}

function formatCommunityRatingBand(value, noun = "community ratings") {
  const band = normaliseCommunityRatingCountBand(value);
  return band ? `${band} ${noun}` : "Insufficient community ratings";
}



function getAlbumAverage(albumId) {

  return communityAlbumRatingSummariesById.get(Number(albumId)) || null;

}



function getSongAverage(songId) {
  const selectedSong = allSongs.find(song => Number(song.id) === Number(songId));
  const key = getCommunitySongRatingKey(selectedSong || { id: songId });
  return communitySongRatingSummariesByKey.get(key) || null;

}

function getYourAlbumRating(albumId) {

  if (!currentUser) return null;

  const row = allAlbumRatings.find(

    (rating) => rating.user_id === currentUser.id && Number(rating.album_id) === Number(albumId)

  );

  return row ? Number(row.rating) : null;

}



function getYourSongRating(songId) {

  if (!currentUser) return null;

  const selectedSong = allSongs.find(song => Number(song.id) === Number(songId));
  const canonicalId = getCanonicalSongId(selectedSong);
  const canonicalRow = canonicalId ? allSongRatings.find(
    rating => rating.user_id === currentUser.id && rating.canonical_song_id === canonicalId
  ) : null;
  if (canonicalRow) return Number(canonicalRow.rating);
  const occurrenceIds = new Set(getSongRatingOccurrenceIds(songId));
  const row = allSongRatings.find(

    (rating) => rating.user_id === currentUser.id && occurrenceIds.has(Number(rating.song_id))

  );

  return row ? Number(row.rating) : null;

}

function getConfirmedMusicBrainzRecordingId(song) {
  const recordingId = String(song?.external_id || "").trim().toLowerCase();
  return song?.external_source === "musicbrainz" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(recordingId)
    ? recordingId
    : "";
}

function getCanonicalSongId(song) {
  const value = String(song?.canonical_song_id || "").trim().toLowerCase();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
    ? value
    : "";
}

function getYourCanonicalRecordingRating(canonicalSongId) {
  if (!currentUser || !canonicalSongId) return null;
  const row = allSongRatings.find(rating =>
    rating.user_id === currentUser.id && rating.canonical_song_id === canonicalSongId
  );
  return row ? Number(row.rating) : null;
}

function getSongRatingIdentity(song) {
  const canonicalId = getCanonicalSongId(song);
  if (canonicalId) return `canonical:${canonicalId}`;
  const recordingId = getConfirmedMusicBrainzRecordingId(song);
  return recordingId ? `musicbrainz:${recordingId}` : `song:${Number(song?.id)}`;
}

function getCommunitySongRatingKey(song) {
  const canonicalId = getCanonicalSongId(song);
  return canonicalId ? `canonical:${canonicalId}` : `song:${Number(song?.id)}`;
}

function getSongRatingOccurrenceIds(songId) {
  const selectedSong = allSongs.find(song => Number(song.id) === Number(songId));
  if (!selectedSong) return [];
  const canonicalId = getCanonicalSongId(selectedSong);
  if (canonicalId) return allSongs
    .filter(song => getCanonicalSongId(song) === canonicalId)
    .map(song => Number(song.id));
  const recordingId = getConfirmedMusicBrainzRecordingId(selectedSong);
  if (!recordingId) return [Number(selectedSong.id)];
  return allSongs
    .filter(song => getConfirmedMusicBrainzRecordingId(song) === recordingId)
    .map(song => Number(song.id));
}

function getPreferredSongOccurrence(songs) {
  return [...songs].sort((left, right) => {
    const leftAlbum = allAlbums.find(album => Number(album.id) === Number(left.album_id) && !album.is_deleted);
    const rightAlbum = allAlbums.find(album => Number(album.id) === Number(right.album_id) && !album.is_deleted);
    const leftStudio = leftAlbum && isLikelyStudioAlbum(leftAlbum) ? 0 : 1;
    const rightStudio = rightAlbum && isLikelyStudioAlbum(rightAlbum) ? 0 : 1;
    if (leftStudio !== rightStudio) return leftStudio - rightStudio;
    if (Boolean(leftAlbum) !== Boolean(rightAlbum)) return leftAlbum ? -1 : 1;
    const leftDate = String(leftAlbum?.original_release_date || leftAlbum?.release_date || "9999-99-99");
    const rightDate = String(rightAlbum?.original_release_date || rightAlbum?.release_date || "9999-99-99");
    return leftDate.localeCompare(rightDate) || Number(left.id) - Number(right.id);
  })[0] || null;
}

function renderStarSelector(targetId, currentValue = null) {
  const safeValue = currentValue !== null ? Number(currentValue) : 0;

  return `
    <div class="star-rating-block">
  <div class="album-rating-box">
    <div class="star-rating" data-target-input="${targetId}">
        ${Array.from({ length: 10 }, (_, i) => {
          const score = i + 1;
          const activeClass = score <= safeValue ? "active-star" : "";

          return `
            <button
              type="button"
              class="star-option ${activeClass}"
              data-target-input="${targetId}"
              data-rating="${score}"
              onclick="handleStarOptionClick(event, this); return false;"
            >★</button>
          `;
        }).join("")}

        <span class="star-score-text" id="${targetId}-text">
          ${safeValue > 0 ? `${safeValue}/10` : "Not rated"}
        </span>
    </div>
  </div>
</div>
<input type="hidden" id="${targetId}" value="${safeValue > 0 ? safeValue : ""}">
  `;
}



function updateStarSelector(targetId, value) {

  const hiddenInput = document.getElementById(targetId);

  if (hiddenInput) hiddenInput.value = value;



  const text = document.getElementById(`${targetId}-text`);

  if (text) text.textContent = value > 0 ? `${value}/10` : "Not rated";



  const buttons = document.querySelectorAll(`.star-option[data-target-input="${targetId}"]`);

  buttons.forEach((button) => {

    const buttonValue = Number(button.dataset.rating);

    button.classList.toggle("active-star", buttonValue <= value);

  });

}



function upsertLocalAlbumRating(albumId, rating) {

  if (!currentUser) return;



  const existingIndex = allAlbumRatings.findIndex(

    (row) => row.user_id === currentUser.id && Number(row.album_id) === Number(albumId)

  );



  const payload = {

    user_id: currentUser.id,

    album_id: Number(albumId),

    rating: Number(rating)

  };



  if (existingIndex >= 0) {

    allAlbumRatings[existingIndex] = payload;

  } else {

    allAlbumRatings.push(payload);

  }

}

function removeLocalAlbumRating(albumId) {
  if (!currentUser) return;
  allAlbumRatings = allAlbumRatings.filter(
    (row) => !(row.user_id === currentUser.id && Number(row.album_id) === Number(albumId))
  );
}

function updateStageOneAlbumRatingUi(albumId) {
  if (!isStageOnePresentation()) return;
  const target = selectedItemDetail?.querySelector(".bom-v1-album-personal");
  if (target) target.innerHTML = buildCompactAlbumRatingControl(albumId, getYourAlbumRating(albumId));
}



function upsertLocalSongRating(songId, rating, canonicalSongId = "") {

  if (!currentUser) return;



  const existingIndex = allSongRatings.findIndex((row) => row.user_id === currentUser.id && (
    canonicalSongId
      ? row.canonical_song_id === canonicalSongId
      : Number(row.song_id) === Number(songId)
  ));



  const payload = {

    user_id: currentUser.id,

    song_id: canonicalSongId ? null : Number(songId),

    canonical_song_id: canonicalSongId || null,

    rating: Number(rating)

  };



  if (existingIndex >= 0) {

    allSongRatings[existingIndex] = payload;

  } else {

    allSongRatings.push(payload);

  }

  if (typeof invalidateQuickRateYearDataCache === "function") invalidateQuickRateYearDataCache();

}



function removeLocalSongRating(songId) {

  if (!currentUser) return;



  allSongRatings = allSongRatings.filter(

    (row) => !(row.user_id === currentUser.id && Number(row.song_id) === Number(songId))

  );

  if (typeof invalidateQuickRateYearDataCache === "function") invalidateQuickRateYearDataCache();

}

function removeLocalCanonicalRating(canonicalSongId) {
  if (!currentUser || !canonicalSongId) return;
  const occurrenceIds = new Set(allSongs
    .filter(song => getCanonicalSongId(song) === canonicalSongId)
    .map(song => Number(song.id)));
  allSongRatings = allSongRatings.filter(row => !(
    row.user_id === currentUser.id && (
      row.canonical_song_id === canonicalSongId || occurrenceIds.has(Number(row.song_id))
    )
  ));
  if (typeof invalidateQuickRateYearDataCache === "function") invalidateQuickRateYearDataCache();
}



function updateTrackRowUi(songId) {

  const row = selectedItemDetail.querySelector(`.track-row-table[data-song-id="${songId}"]`);

  if (!row) return;



  const avgData = getSongAverage(songId);

const yourRatingRow = allSongRatings.find((rating) =>
  Number(rating.song_id) === Number(songId) &&
  rating.user_id === currentUser?.id
);

const yourRating = yourRatingRow ? Number(yourRatingRow.rating) : null;



  const averageEl = row.querySelector(".track-col-average");

  const yourRatingEl = row.querySelector(".track-col-your-rating");



  if (averageEl) {

    if (isStageOnePresentation()) {
      if (avgData) {
        averageEl.innerHTML = `<strong>${avgData.avg.toFixed(1)}</strong><span> / 10</span>`;
        averageEl.title = formatCommunityRatingBand(avgData.band);
        averageEl.setAttribute("aria-label", `${avgData.avg.toFixed(1)} out of 10 from ${formatCommunityRatingBand(avgData.band)}`);
      } else {
        averageEl.textContent = "Awaiting more ratings";
        averageEl.removeAttribute("title");
        averageEl.setAttribute("aria-label", "Awaiting more community ratings");
      }
    } else {
      averageEl.textContent = avgData ? `⭐ ${avgData.avg.toFixed(1)} / 10` : "Awaiting more community ratings";
    }

  }



  if (yourRatingEl) {
    const compactSlot = yourRatingEl.querySelector(".bom-v1-track-rating-slot");
    if (compactSlot) {
      compactSlot.innerHTML = buildCompactTrackRatingControl(songId, yourRating);
    } else {
      yourRatingEl.textContent = yourRating !== null ? `${yourRating}/10` : "—";
    }

    yourRatingEl.classList.toggle("has-rating", yourRating !== null);

  }



  updateStarSelector(`track-rating-${songId}`, yourRating || 0);

}



function getBoundedCatalogueDiagnostic(error) {
  return {
    name: String(error?.name || "Error").slice(0, 80),
    code: String(error?.code || "").slice(0, 80),
    status: Number.isFinite(Number(error?.status)) ? Number(error.status) : null
  };
}

function handleCatalogueLoadFailure(error) {
  if (isStalePrivateSessionError(error)) return false;
  console.error("Catalogue load failed", getBoundedCatalogueDiagnostic(error));
  renderStageOneDiscoverError();
  return false;
}

async function refreshCatalogueUI() {
  renderStageOneDiscoverLoading();
  try {
    await loadLibrary();
    renderLibrary();
    renderRecommendations();
    renderAdminDashboard();
    await renderSelectedItem();
    handleScrollState();
    return true;
  } catch (error) {
    return handleCatalogueLoadFailure(error);
  }
}

let discoverLoadPromise = null;

async function loadDiscoverData() {
  if (fullCatalogueReady) return;
  if (discoverLoadPromise) return discoverLoadPromise;
  const sessionSnapshot = capturePrivateSession();

  const load = (async () => {
    const albums = await fetchAllRows("discover_album_catalogue", "title");
    let personalRatings = [];

    if (sessionSnapshot.userId && isPrivateSessionCurrent(sessionSnapshot)) {
      const { data, error } = await supabaseClient
        .from("ratings")
        .select("user_id, album_id, rating")
        .eq("user_id", sessionSnapshot.userId)
        .order("id", { ascending: true });
      if (error) throw error;
      personalRatings = data || [];
    }

    if (fullCatalogueReady || !isPrivateSessionCurrent(sessionSnapshot)) return;
    allAlbums = (albums || []).map(({ discover_rounded_average, discover_rating_count_band, ...album }) => album);
    allAlbumRatings = personalRatings;
    discoverAlbumStatsById = new Map((albums || []).map((album) => [Number(album.id), {
      trackCount: Number(album.discover_track_count || 0)
    }]));
    communityAlbumRatingSummariesById.clear();
    mergeCommunityAlbumRatingSummaries((albums || []).map((album) => ({
      album_id: album.id,
      rounded_average: album.discover_rounded_average,
      rating_count_band: album.discover_rating_count_band
    })));
  })();

  discoverLoadPromise = load;
  try {
    return await load;
  } finally {
    if (discoverLoadPromise === load) discoverLoadPromise = null;
  }
}

async function refreshDiscoverUI() {
  const sessionSnapshot = capturePrivateSession();
  renderStageOneDiscoverLoading();
  try {
    await loadDiscoverData();
    if (!isPrivateSessionCurrent(sessionSnapshot)) return false;
    renderRecommendations();
    handleScrollState();
    return true;
  } catch (error) {
    return handleCatalogueLoadFailure(error);
  }
}

async function refreshSessionUI() {
  let session;
  try {
    const result = await supabaseClient.auth.getSession();
    if (result.error) throw result.error;
    session = result.data.session;
  } catch (error) {
    const previousUserId = setCurrentUser(null);
    await reconcilePrivateRatingSession(previousUserId);
    updateSessionUI();
    setMessage(authMessage, "Session error. Please try signing in again.");
    renderStageOneDiscoverError();
    return false;
  }

  const previousUserId = setCurrentUser(session ? session.user : null);
  const sessionSnapshot = capturePrivateSession();
  await reconcilePrivateRatingSession(previousUserId);
  if (!isPrivateSessionCurrent(sessionSnapshot)) return false;
  if (passwordRecovery?.reconcileSession(session)) return true;

  await ensureUserProfile();
  if (!isPrivateSessionCurrent(sessionSnapshot)) return false;
  updateSessionUI();
  return refreshDiscoverUI();
}



async function signUp() {
  setMessage(authMessage, "Trying to sign up...");

  const email = emailInput?.value.trim() || "";
  const password = passwordInput?.value.trim() || "";
  const birthYear = Number(birthYearInput?.value || 0);
  const handle = cleanHandle(handleInput?.value || "");
  const currentYear = new Date().getFullYear();

  if (!email || !password) {
    setMessage(authMessage, "Please enter email and password.");
    return;
  }

  if (!birthYear || birthYear < 1900 || birthYear > currentYear) {
    setMessage(authMessage, "Please enter a valid year of birth.");
    return;
  }

  if (!isValidHandle(handle)) {
    setMessage(authMessage, "Handle must be 3-20 characters and only use letters, numbers and underscores.");
    return;
  }

  const { data: existingHandle, error: handleCheckError } = await supabaseClient
    .from("public_member_profiles")
    .select("id")
    .eq("handle", handle)
    .maybeSingle();

  if (handleCheckError) {
    setMessage(authMessage, handleCheckError.message);
    return;
  }

  if (existingHandle) {
    setMessage(authMessage, "That handle is already taken.");
    return;
  }

  try {
    const captchaToken = await authCaptcha?.getToken();
    const { data, error } = await supabaseClient.auth.signUp({
      email,
      password,
      options: {
        ...(captchaToken ? { captchaToken } : {}),
        emailRedirectTo: window.location.origin + window.location.pathname,
        data: {
          handle,
          birth_year: birthYear,
          marketing_email_consent: marketingEmailConsentInput?.checked === true,
          ...(window.BOMEarlyAccess?.state.invitationToken
            ? { invitation_token: window.BOMEarlyAccess.state.invitationToken }
            : {})
        }
      }
    });

    if (error) {
      setMessage(authMessage, error.message);
      return;
    }

    

setMessage(
    authMessage,
    "Account created. Please check your email and click the confirmation link before logging in."
);
    if (window.BOMEarlyAccess?.state.invitationToken) {
      const cleanUrl = new URL(window.location.href);
      cleanUrl.searchParams.delete("invitation");
      window.history.replaceState({}, document.title, cleanUrl.pathname + cleanUrl.search + cleanUrl.hash);
      window.BOMEarlyAccess.state.invitationToken = "";
    }
  } catch (err) {
    setMessage(authMessage, "Error: " + err.message);
  } finally {
    authCaptcha?.reset();
  }
}



async function logIn() {

  setMessage(authMessage, "Trying to log in...");



  const email = emailInput?.value.trim() || "";

  const password = passwordInput?.value.trim() || "";



  if (!email || !password) {

    setMessage(authMessage, "Please enter email and password.");

    return;

  }



  try {

    passwordRecovery?.clear({ notify: false });

    const captchaToken = await authCaptcha?.getToken();
    const { data, error } = await supabaseClient.auth.signInWithPassword({
      email,
      password,
      ...(captchaToken ? { options: { captchaToken } } : {})
    });



    if (error) {

      const invalidCredentials = error.code === "invalid_credentials" || /invalid login credentials/i.test(error.message || "");
      setMessage(authMessage, invalidCredentials ? "Invalid email or password." : error.message);
      authMessage?.classList.toggle("auth-error", invalidCredentials);

      return;

    }



    const previousUserId = setCurrentUser(data.user || null);
    const sessionSnapshot = capturePrivateSession();

    await reconcilePrivateRatingSession(previousUserId);
    if (!isPrivateSessionCurrent(sessionSnapshot)) return;

    await ensureUserProfile();

    if (!isPrivateSessionCurrent(sessionSnapshot)) return;

    updateSessionUI();

    await loadLibrary();

    renderLibrary();

    renderRecommendations();

    await renderSelectedItem();

    setMessage(authMessage, "Logged in successfully.");

  } catch (err) {

    setMessage(authMessage, "Error: " + err.message);

  } finally {

    authCaptcha?.reset();

  }

}



async function logOut() {

  try {

    const logoutSnapshot = capturePrivateSession();

    passwordRecovery?.clear({ notify: false });

    const { error } = await supabaseClient.auth.signOut();



    if (error) {

      setMessage(authMessage, error.message);

      return;

    }



    if (!isPrivateSessionCurrent(logoutSnapshot)) return;
    const previousUserId = setCurrentUser(null);

    await reconcilePrivateRatingSession(previousUserId);

    updateSessionUI();

    setMessage(authMessage, "Logged out.");

    await loadLibrary();

    renderLibrary();

    renderRecommendations();

    await renderSelectedItem();

  } catch (err) {

    setMessage(authMessage, "Error: " + err.message);

  }

}

async function resetPassword() {
  const email = emailInput?.value.trim() || "";

  if (!email) {
    setMessage(authMessage, "Enter your email address first, then tap Forgot password.");
    return;
  }

  try {
    const captchaToken = await authCaptcha?.getToken();
    const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + window.location.pathname,
      ...(captchaToken ? { captchaToken } : {})
    });

    if (error) {
      setMessage(authMessage, error.message);
      return;
    }

    setMessage(authMessage, "Password reset email sent. Please check your inbox.");
  } catch (err) {
    setMessage(authMessage, "Error: " + err.message);
  } finally {
    authCaptcha?.reset();
  }
}

authCaptcha = window.BOMTurnstile?.create({
  siteKey: window.TURNSTILE_SITE_KEY,
  document,
  window
}) || null;

authCard?.addEventListener("focusin", () => {
  void authCaptcha?.initialize();
});

if (new URLSearchParams(window.location.search).has("invitation")) {
  void authCaptcha?.initialize();
}

passwordRecovery = window.BOMPasswordRecovery?.create({
  auth: supabaseClient.auth,
  document,
  window,
  onExit: () => refreshSessionUI()
}) || null;

async function fetchAllRows(tableName, orderColumn = "id", columns = "*", tieBreakerColumn = "id") {
  let allRows = [];
  let from = 0;
  const size = 1000;

  while (true) {
    let query = supabaseClient
      .from(tableName)
      .select(columns)
      .order(orderColumn, { ascending: true });

    if (orderColumn !== "id" && tieBreakerColumn) {
      query = query.order(tieBreakerColumn, { ascending: true });
    }

    const { data, error } = await query.range(from, from + size - 1);

    if (error) {
      console.error(`${tableName} load error`, getBoundedCatalogueDiagnostic(error));
      throw error;
    }

    allRows = allRows.concat(data || []);

    if (!data || data.length < size) break;

    from += size;
  }

  return allRows;
}


let libraryLoadPromise = null;

const albumDetailLoadPromises = new Map();
const loadedAlbumDetailIds = new Set();
const songDetailLoadPromises = new Map();
const loadedSongDetailIds = new Set();
const artistDetailLoadPromises = new Map();
const artistDetailDataCache = new Map();

function mergeRowsById(existingRows, incomingRows) {
  const merged = new Map((existingRows || []).map((row) => [String(row.id), row]));
  (incomingRows || []).forEach((row) => {
    const key = String(row?.id || "");
    if (!key) return;
    merged.set(key, { ...(merged.get(key) || {}), ...row });
  });
  return [...merged.values()];
}

function mergeRatingRows(existingRows, incomingRows, keyForRow) {
  const merged = new Map();
  (existingRows || []).forEach((row) => merged.set(keyForRow(row), row));
  (incomingRows || []).forEach((row) => merged.set(keyForRow(row), row));
  return [...merged.values()];
}

function mergeCommunityAlbumRatingSummaries(rows) {
  (rows || []).forEach((row) => {
    const albumId = Number(row?.album_id);
    const band = normaliseCommunityRatingCountBand(row?.rating_count_band);
    const avg = Number(row?.rounded_average);
    if (!Number.isSafeInteger(albumId) || albumId <= 0 || !band || !Number.isFinite(avg)) return;
    communityAlbumRatingSummariesById.set(albumId, { avg, band });
  });
}

function mergeCommunitySongRatingSummaries(rows) {
  (rows || []).forEach((row) => {
    const key = String(row?.rating_key || (
      row?.canonical_song_id
        ? `canonical:${String(row.canonical_song_id).toLowerCase()}`
        : `song:${Number(row?.song_id)}`
    ));
    const band = normaliseCommunityRatingCountBand(row?.rating_count_band);
    const avg = Number(row?.rounded_average);
    if (!/^(canonical:[0-9a-f-]{36}|song:\d+)$/.test(key) || !band || !Number.isFinite(avg)) return;
    communitySongRatingSummariesByKey.set(key, { avg, band });
  });
}

async function loadSongDetailOccurrence(songId) {
  const id = Number(songId);
  if (!Number.isSafeInteger(id) || id <= 0 || loadedSongDetailIds.has(id)) return null;
  if (songDetailLoadPromises.has(id)) return songDetailLoadPromises.get(id);
  const load = (async () => {
    const { data, error } = await supabaseClient.from("songs").select("*").eq("id", id).limit(1).maybeSingle();
    if (error) throw error;
    loadedSongDetailIds.add(id);
    if (data && !data.is_deleted) allSongs = mergeRowsById(allSongs, [data]);
    return data || null;
  })();
  songDetailLoadPromises.set(id, load);
  try {
    return await load;
  } finally {
    if (songDetailLoadPromises.get(id) === load) songDetailLoadPromises.delete(id);
  }
}

async function fetchRowsInChunks(tableName, columnName, values, columns = "*", excludedAlbumId = null) {
  const uniqueValues = [...new Set((values || []).filter((value) => value !== null && value !== undefined && value !== ""))];
  if (!uniqueValues.length) return [];
  const rows = [];
  for (let offset = 0; offset < uniqueValues.length; offset += 100) {
    let query = supabaseClient
      .from(tableName)
      .select(columns)
      .in(columnName, uniqueValues.slice(offset, offset + 100));
    if (excludedAlbumId !== null) query = query.neq("album_id", Number(excludedAlbumId));
    const { data, error } = await query;
    if (error) throw error;
    rows.push(...(data || []));
  }
  return rows;
}

async function fetchOwnerRowsInChunks(
  tableName,
  columnName,
  values,
  columns = "*",
  userId = currentUser?.id,
  sessionSnapshot = capturePrivateSession(userId)
) {
  if (!userId) return [];
  assertPrivateSessionCurrent(sessionSnapshot);
  const uniqueValues = [...new Set((values || []).filter((value) => value !== null && value !== undefined && value !== ""))];
  if (!uniqueValues.length) return [];
  const rows = [];
  for (let offset = 0; offset < uniqueValues.length; offset += 100) {
    const { data, error } = await supabaseClient
      .from(tableName)
      .select(columns)
      .eq("user_id", userId)
      .in(columnName, uniqueValues.slice(offset, offset + 100));
    if (error) throw error;
    assertPrivateSessionCurrent(sessionSnapshot);
    rows.push(...(data || []));
  }
  return rows;
}

async function fetchAllOwnerRows(
  tableName,
  columns,
  userId = currentUser?.id,
  sessionSnapshot = capturePrivateSession(userId)
) {
  if (!userId) return [];
  assertPrivateSessionCurrent(sessionSnapshot);
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseClient
      .from(tableName)
      .select(columns)
      .eq("user_id", userId)
      .order("id", { ascending: true })
      .range(from, from + 999);
    if (error) throw error;
    assertPrivateSessionCurrent(sessionSnapshot);
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

async function fetchAllSessionRows(tableName, orderColumn, columns, sessionSnapshot) {
  assertPrivateSessionCurrent(sessionSnapshot);
  const rows = await fetchAllRows(tableName, orderColumn, columns);
  assertPrivateSessionCurrent(sessionSnapshot);
  return rows;
}

function closeAndRemovePrivateDialog(id) {
  const dialog = document.getElementById(id);
  if (!dialog) return;
  try {
    if (dialog.open && typeof dialog.close === "function") dialog.close();
  } finally {
    dialog.remove();
  }
}

function purgePrivateSessionUI() {
  [
    "bomQuickRate",
    "bomBondSpecial",
    "bomChristmasSpecial",
    "bomChristmasNumberOne"
  ].forEach(closeAndRemovePrivateDialog);
  document.getElementById("accountDropdown")?.remove();

  if (profileModal) {
    profileModal.classList.add("hidden");
    profileModal.setAttribute("aria-hidden", "true");
    profileModal.replaceChildren();
    document.body.classList.remove("profile-open");
  }

  // Game modules retain their root in a closure. Replacing the root keeps any
  // delayed account-A completion detached from the account-B Discover screen.
  if (recommendationsList?.isConnected) {
    const replacement = recommendationsList.cloneNode(false);
    recommendationsList.replaceWith(replacement);
    recommendationsList = replacement;
    bindCardClicks(recommendationsList);
  }
  window.BOMDiscoverUI?.resetRatingContext?.();

  if (isStageOnePresentation() && window.BOMChartsUI) {
    const chartsSection = document.getElementById("chartsSection");
    if (chartsSection) chartsSection.innerHTML = window.BOMChartsUI.renderLoading();
  } else {
    globalAlbumCharts?.replaceChildren();
    ageAlbumCharts?.replaceChildren();
  }

  // The admin Christmas preview binds stateful listeners to its container.
  // Replace it so a later administrator cannot inherit the prior session's
  // selected candidate, preview payload, listeners, or countdown timer.
  if (christmasNumberOneAdminPreview?.isConnected) {
    window.BOMChristmasNumberOneUI?.unmountAdmin?.(christmasNumberOneAdminPreview);
    const replacement = christmasNumberOneAdminPreview.cloneNode(false);
    replacement.removeAttribute("data-cno-mounted");
    christmasNumberOneAdminPreview.replaceWith(replacement);
    christmasNumberOneAdminPreview = replacement;
  }
  const competitionTools = document.getElementById("bomChristmasCompetitionTools");
  if (competitionTools) competitionTools.open = false;
  document.getElementById("bomFeatureSettings")?.replaceChildren();
  window.BOMFeatures?.replace({}, "", false);
  featureStatesRequest = null;
  featureStatesLoadedAt = 0;

  renderLibrary();
  renderRecommendations();
  if (selectedItem && selectedItemDetail) {
    selectedItemDetail.innerHTML = '<p class="small" aria-busy="true">Refreshing this page for the signed-in account…</p>';
    void renderSelectedItem().catch((error) => {
      if (!isStalePrivateSessionError(error)) handleCatalogueLoadFailure(error);
    });
  }
}

function invalidatePrivateSessionState() {
  window.BOMBehindTheMusic?.reset();
  window.BOMAchievements?.reset();
  if (currentSectionId === "bomTrophyRoom") showOnlySection("recommendationsSection");
  artistRenderGeneration += 1;
  renderSelectedItem.generation = (renderSelectedItem.generation || 0) + 1;
  allAlbumRatings = [];
  allSongRatings = [];
  communityAlbumRatingSummariesById.clear();
  communitySongRatingSummariesByKey.clear();
  discoverAlbumStatsById.clear();
  localCatalogueSearchCache.clear();
  globalSearchGeneration += 1;
  globalSearchAbortController?.abort();
  if (globalSearchResults) {
    globalSearchResults.replaceChildren();
    delete globalSearchResults.dataset.results;
  }
  followedArtists = [];
  currentProfile = null;
  isAdmin = false;
  adminAlbumRatingCountsById = new Map();
  adminSongRatingCountsById = new Map();
  libraryLoadPromise = null;
  discoverLoadPromise = null;
  albumDetailLoadPromises.clear();
  artistDetailLoadPromises.clear();
  artistDetailDataCache.clear();
  albumRecommendationLoads.clear();
  quickRateCoreCache = null;
  quickRateCorePromise = null;
  quickRateHistoryRestore = null;
  invalidateQuickRateYearDataCache();
  historicalChartRatingViewer = null;
  historicalChartRatingSummaries.clear();
  resetSpotifyExportDisplay();
  setSpotifySyncButtonsDisabled(false);
  resetAppleMusicExportDisplay();
  setAppleMusicPlaylistButtonsDisabled(false);
  resetAmazonMusicExportDisplay();
  setAmazonMusicPlaylistButtonsDisabled(false);
  document.getElementById("latestMembers")?.replaceChildren();
  purgePrivateSessionUI();
  updateAdminAccessUI();
}

async function reconcilePrivateRatingSession(previousUserId = "") {
  const nextUserId = currentUser?.id || "";
  if (previousUserId === nextUserId) return;

  const sessionSnapshot = capturePrivateSession(nextUserId);
  if (fullCatalogueReady) {
    const [albumRatings, songRatings, albumSummaries, songSummaries] = await Promise.all([
      fetchAllOwnerRows("ratings", "user_id,album_id,rating", nextUserId, sessionSnapshot),
      fetchAllOwnerRows("song_ratings", "user_id,song_id,canonical_song_id,rating", nextUserId, sessionSnapshot),
      fetchAllRows("community_album_rating_summaries", "album_id", "album_id,rounded_average,rating_count_band", null),
      fetchAllRows("community_song_rating_summaries", "rating_key", "rating_key,canonical_song_id,song_id,rounded_average,rating_count_band", null)
    ]);
    assertPrivateSessionCurrent(sessionSnapshot);
    allAlbumRatings = albumRatings;
    allSongRatings = songRatings;
    mergeCommunityAlbumRatingSummaries(albumSummaries);
    mergeCommunitySongRatingSummaries(songSummaries);
    renderLibrary();
    if (selectedItem && currentSectionId === "detailSection") await renderSelectedItem();
  }

  if (isPrivateSessionCurrent(sessionSnapshot) && currentSectionId === "chartsSection") await loadCharts();
}

async function loadCommunityRatingContext({ albumIds = [], songs = [], songRatingKeys = [] } = {}) {
  const sessionSnapshot = capturePrivateSession();
  const uniqueAlbumIds = [...new Set(albumIds.map(Number).filter((id) => Number.isSafeInteger(id) && id > 0))];
  const uniqueSongKeys = [...new Set([
    ...songRatingKeys.map((key) => String(key || "")),
    ...songs.map(getCommunitySongRatingKey)
  ].filter((key) => /^(canonical:[0-9a-f-]{36}|song:\d+)$/.test(key)))];
  const [albumSummaries, songSummaries] = await Promise.all([
    fetchRowsInChunks(
      "community_album_rating_summaries",
      "album_id",
      uniqueAlbumIds,
      "album_id,rounded_average,rating_count_band"
    ),
    fetchRowsInChunks(
      "community_song_rating_summaries",
      "rating_key",
      uniqueSongKeys,
      "rating_key,canonical_song_id,song_id,rounded_average,rating_count_band"
    )
  ]);
  assertPrivateSessionCurrent(sessionSnapshot);
  uniqueAlbumIds.forEach((id) => communityAlbumRatingSummariesById.delete(id));
  uniqueSongKeys.forEach((key) => communitySongRatingSummariesByKey.delete(key));
  mergeCommunityAlbumRatingSummaries(albumSummaries);
  mergeCommunitySongRatingSummaries(songSummaries);
  return { albumSummaries, songSummaries };
}

async function fetchSelectedAlbumRow(selection) {
  const albumId = Number(selection?.savedAlbumId || selection?.albumId || selection?.album_id || selection?.id || 0);
  if (Number.isSafeInteger(albumId) && albumId > 0) {
    const { data, error } = await supabaseClient.from("albums").select("*").eq("id", albumId).maybeSingle();
    if (error) throw error;
    return data || null;
  }
  if (selection?.externalId || selection?.releaseGroupId) {
    const filters = [];
    if (selection.externalId) filters.push(`external_id.eq.${selection.externalId}`, `musicbrainz_release_id.eq.${selection.externalId}`);
    if (selection.releaseGroupId) filters.push(`musicbrainz_release_group_id.eq.${selection.releaseGroupId}`);
    const { data, error } = await supabaseClient.from("albums").select("*").or(filters.join(",")).limit(2);
    if (error) throw error;
    const matches = (data || []).filter((album) => albumIdentityMatches(album, selection));
    return matches.length === 1 ? matches[0] : null;
  }
  if (!selection?.title || !selection?.artist) return null;
  const { data, error } = await supabaseClient.from("albums").select("*")
    .eq("title", selection.title).eq("artist", selection.artist).limit(2);
  if (error) throw error;
  return data?.length === 1 ? data[0] : null;
}

async function loadAlbumDetailData(selection, { force = false } = {}) {
  if ((!force && fullCatalogueReady) || selection?.type !== "album") return null;
  const sessionSnapshot = capturePrivateSession();
  const key = String(selection.savedAlbumId || selection.albumId || selection.album_id || selection.id || selection.externalId || `${selection.title || ""}\n${selection.artist || ""}`);
  if (albumDetailLoadPromises.has(key)) return albumDetailLoadPromises.get(key);

  const load = (async () => {
    const album = await fetchSelectedAlbumRow(selection);
    if (!album) return null;

    const [{ data: albumSongs, error: songsError }, albumRatingResult] = await Promise.all([
      supabaseClient.from("songs").select("*").eq("album_id", Number(album.id)).order("track_position", { ascending: true }),
      sessionSnapshot.userId && isPrivateSessionCurrent(sessionSnapshot)
        ? supabaseClient.from("ratings").select("user_id,album_id,rating").eq("user_id", sessionSnapshot.userId).eq("album_id", Number(album.id))
        : Promise.resolve({ data: [], error: null })
    ]);
    if (songsError) throw songsError;
    if (albumRatingResult.error) throw albumRatingResult.error;
    const albumRatings = albumRatingResult.data || [];

    const visibleAlbumSongs = (albumSongs || []).filter((song) => !song.is_deleted);
    const canonicalIds = visibleAlbumSongs.map((song) => getCanonicalSongId(song)).filter(Boolean);
    const recordingIds = visibleAlbumSongs
      .filter((song) => !getCanonicalSongId(song))
      .map((song) => getConfirmedMusicBrainzRecordingId(song))
      .filter(Boolean);
    const [canonicalOccurrences, recordingOccurrences] = await Promise.all([
      fetchRowsInChunks("songs", "canonical_song_id", canonicalIds, "*", album.id),
      fetchRowsInChunks("songs", "external_id", recordingIds, "*", album.id)
    ]);
    const relatedSongs = mergeRowsById(visibleAlbumSongs, [...canonicalOccurrences, ...recordingOccurrences])
      .filter((song) => !song.is_deleted);
    allAlbums = mergeRowsById(allAlbums, [album]);
    allSongs = mergeRowsById(allSongs, relatedSongs);
    loadedAlbumDetailIds.add(Number(album.id));
    const relatedSongIds = relatedSongs.map((song) => Number(song.id)).filter(Number.isSafeInteger);
    const [occurrenceRatings, canonicalRatings] = await Promise.all([
      fetchOwnerRowsInChunks("song_ratings", "song_id", relatedSongIds, "user_id,song_id,canonical_song_id,rating", sessionSnapshot.userId, sessionSnapshot),
      fetchOwnerRowsInChunks("song_ratings", "canonical_song_id", canonicalIds, "user_id,song_id,canonical_song_id,rating", sessionSnapshot.userId, sessionSnapshot),
      loadCommunityRatingContext({ albumIds: [album.id], songs: relatedSongs })
    ]);

    assertPrivateSessionCurrent(sessionSnapshot);
    allAlbumRatings = mergeRatingRows(allAlbumRatings, albumRatings, (row) => `${row.user_id}:${row.album_id}`);
    allSongRatings = mergeRatingRows(allSongRatings, [...occurrenceRatings, ...canonicalRatings], (row) => `${row.user_id}:${row.canonical_song_id || `song:${row.song_id}`}`);
    return { album, songs: visibleAlbumSongs };
  })();

  albumDetailLoadPromises.set(key, load);
  try {
    return await load;
  } finally {
    if (albumDetailLoadPromises.get(key) === load) albumDetailLoadPromises.delete(key);
  }
}

function getArtistDetailDataKey(selection = {}) {
  const artistId = String(selection.externalId || selection.artistId || "").trim().toLowerCase();
  const artistName = normaliseCompare(selection.name || selection.artist || selection.title || "");
  return artistId ? `id:${artistId}` : `name:${artistName}`;
}

async function loadArtistDetailData(selection) {
  if (fullCatalogueReady || selection?.type !== "artist") return null;
  const sessionSnapshot = capturePrivateSession();
  const artistName = normaliseText(selection.name || selection.artist || selection.title || "");
  if (!artistName) return null;
  const key = getArtistDetailDataKey(selection);
  if (artistDetailDataCache.has(key)) return artistDetailDataCache.get(key);
  if (artistDetailLoadPromises.has(key)) return artistDetailLoadPromises.get(key);

  const load = (async () => {
    const artistId = String(selection.externalId || selection.artistId || "").trim();
    const [albumsResult, songsResult, catalogResult, followedResult, exclusionsResult] = await Promise.all([
      supabaseClient.from("albums").select("*").ilike("artist", artistName).eq("is_deleted", false).order("release_date", { ascending: true }),
      supabaseClient.from("songs").select("*").ilike("artist", artistName).eq("is_deleted", false).order("id", { ascending: true }),
      artistId
        ? supabaseClient.from("artist_catalog").select("artist_name,musicbrainz_artist_id").eq("musicbrainz_artist_id", artistId).limit(1).maybeSingle()
        : supabaseClient.from("artist_catalog").select("artist_name,musicbrainz_artist_id").ilike("artist_name", artistName).limit(1).maybeSingle(),
      sessionSnapshot.userId
        ? supabaseClient.from("followed_artists").select("artist_name").ilike("artist_name", artistName)
        : Promise.resolve({ data: [], error: null }),
      supabaseClient.from("catalogue_release_group_exclusions").select("musicbrainz_release_group_id").ilike("artist", artistName)
    ]);
    const firstError = [albumsResult, songsResult, catalogResult, followedResult, exclusionsResult].find((result) => result?.error)?.error;
    if (firstError) throw firstError;
    assertPrivateSessionCurrent(sessionSnapshot);

    const albums = (albumsResult.data || []).filter((album) => !album.is_deleted);
    const artistSongs = (songsResult.data || []).filter((song) => !song.is_deleted);
    const albumIds = albums.map((album) => Number(album.id)).filter(Number.isSafeInteger);
    const canonicalIds = artistSongs.map((song) => getCanonicalSongId(song)).filter(Boolean);
    const recordingIds = artistSongs
      .filter((song) => !getCanonicalSongId(song))
      .map((song) => getConfirmedMusicBrainzRecordingId(song))
      .filter(Boolean);
    const [albumRatings, recordingOccurrences] = await Promise.all([
      fetchOwnerRowsInChunks("ratings", "album_id", albumIds, "user_id,album_id,rating", sessionSnapshot.userId, sessionSnapshot),
      fetchRowsInChunks("songs", "external_id", recordingIds, "*")
    ]);
    const relatedSongs = mergeRowsById(artistSongs, recordingOccurrences)
      .filter((song) => !song.is_deleted);
    const relatedSongIds = relatedSongs.map((song) => Number(song.id)).filter(Number.isSafeInteger);
    const [occurrenceRatings, canonicalRatings] = await Promise.all([
      fetchOwnerRowsInChunks("song_ratings", "song_id", relatedSongIds, "user_id,song_id,canonical_song_id,rating", sessionSnapshot.userId, sessionSnapshot),
      fetchOwnerRowsInChunks("song_ratings", "canonical_song_id", canonicalIds, "user_id,song_id,canonical_song_id,rating", sessionSnapshot.userId, sessionSnapshot),
      loadCommunityRatingContext({ albumIds, songs: relatedSongs })
    ]);
    assertPrivateSessionCurrent(sessionSnapshot);
    const songRatings = mergeRatingRows([], [...occurrenceRatings, ...canonicalRatings], (row) => `${row.user_id}:${row.canonical_song_id || `song:${row.song_id}`}`);
    const resolvedArtistId = artistId || catalogResult.data?.musicbrainz_artist_id || "";
    const data = {
      artistName,
      artistId: resolvedArtistId,
      albums,
      artistSongs,
      relatedSongs,
      albumRatings,
      songRatings,
      followed: Boolean(followedResult.data?.length),
      excludedReleaseGroupIds: new Set((exclusionsResult.data || []).map((row) => String(row.musicbrainz_release_group_id || "").toLowerCase()).filter(Boolean))
    };
    artistDetailDataCache.set(key, data);
    artistDetailDataCache.set(`name:${normaliseCompare(artistName)}`, data);
    if (resolvedArtistId) artistDetailDataCache.set(`id:${resolvedArtistId.toLowerCase()}`, data);
    return data;
  })();

  artistDetailLoadPromises.set(key, load);
  try {
    return await load;
  } finally {
    if (artistDetailLoadPromises.get(key) === load) artistDetailLoadPromises.delete(key);
  }
}

async function ensureFullCatalogue() {
  if (!fullCatalogueReady) await loadLibrary();
}

async function loadAdminRatingCounts() {
  if (!isAdmin) {
    adminAlbumRatingCountsById = new Map();
    adminSongRatingCountsById = new Map();
    return;
  }
  const sessionSnapshot = capturePrivateSession();
  const [albumRows, songRows] = await Promise.all([
    fetchAllRows("ratings", "id", "album_id"),
    fetchAllRows("song_ratings", "id", "song_id")
  ]);
  if (!isPrivateSessionCurrent(sessionSnapshot) || !isAdmin) return;
  adminAlbumRatingCountsById = new Map();
  adminSongRatingCountsById = new Map();
  albumRows.forEach((row) => {
    const id = Number(row.album_id);
    adminAlbumRatingCountsById.set(id, (adminAlbumRatingCountsById.get(id) || 0) + 1);
  });
  songRows.forEach((row) => {
    const id = Number(row.song_id);
    adminSongRatingCountsById.set(id, (adminSongRatingCountsById.get(id) || 0) + 1);
  });
}

async function loadLibrary() {
  if (libraryLoadPromise) return libraryLoadPromise;
  const sessionSnapshot = capturePrivateSession();

  const load = (async () => {
    const publicCataloguePromise = Promise.all([
      fetchAllRows("albums", "title"),
      fetchAllRows("songs", "id"),
      fetchAllRows("community_album_rating_summaries", "album_id", "album_id,rounded_average,rating_count_band", null),
      fetchAllRows("community_song_rating_summaries", "rating_key", "rating_key,canonical_song_id,song_id,rounded_average,rating_count_band", null),
      fetchAllRows("canonical_recordings", "created_at"),
      fetchAllRows("catalogue_release_group_exclusions", "musicbrainz_release_group_id", "musicbrainz_release_group_id", null)
    ]);
    const privateRowsPromise = Promise.all([
      fetchAllOwnerRows("ratings", "user_id,album_id,rating", sessionSnapshot.userId, sessionSnapshot),
      fetchAllOwnerRows("song_ratings", "user_id,song_id,canonical_song_id,rating", sessionSnapshot.userId, sessionSnapshot),
      fetchAllSessionRows("followed_artists", "artist_name", "artist_name", sessionSnapshot)
    ]);
    const [publicResult, privateResult] = await Promise.allSettled([
      publicCataloguePromise,
      privateRowsPromise
    ]);
    assertPrivateSessionCurrent(sessionSnapshot);
    if (publicResult.status === "rejected") throw publicResult.reason;
    const [albums, songs, albumSummaries, songSummaries, canonicalRecordings, exclusions] = publicResult.value;

    allAlbums = albums || [];
    allSongs = songs || [];
    communityAlbumRatingSummariesById = new Map();
    communitySongRatingSummariesByKey = new Map();
    mergeCommunityAlbumRatingSummaries(albumSummaries);
    mergeCommunitySongRatingSummaries(songSummaries);
    allCanonicalRecordings = canonicalRecordings || [];
    excludedReleaseGroupIds = new Set((exclusions || []).map((row) => String(row.musicbrainz_release_group_id || "").toLowerCase()).filter(Boolean));
    if (privateResult.status === "rejected") throw privateResult.reason;
    assertPrivateSessionCurrent(sessionSnapshot);
    const [albumRatings, songRatings, followed] = privateResult.value;
    allAlbumRatings = albumRatings || [];
    allSongRatings = songRatings || [];
    followedArtists = followed || [];
    await loadAdminRatingCounts();
    assertPrivateSessionCurrent(sessionSnapshot);
    fullCatalogueReady = true;

  })();

  libraryLoadPromise = load;
  try {
    return await load;
  } finally {
    if (libraryLoadPromise === load) libraryLoadPromise = null;
  }

}



async function followArtistByName(artistName) {
  if (!currentUser) return false;
  const sessionSnapshot = capturePrivateSession();

  const cleanName = normaliseText(artistName);



  if (!cleanName) {

    setMessage(followArtistMessage, "Please enter an artist name.");

    return false;

  }



  const { error } = await supabaseClient

    .from("followed_artists")

    .upsert([{ artist_name: cleanName }], { onConflict: "artist_name" });



  if (error) {

    setMessage(followArtistMessage, error.message);

    return false;

  }

  if (!isPrivateSessionCurrent(sessionSnapshot)) return false;



  if (!followedArtists.some((row) => normaliseCompare(row.artist_name) === normaliseCompare(cleanName))) {
    followedArtists = [...followedArtists, { artist_name: cleanName }];
  }
  artistDetailDataCache.forEach((data) => {
    if (normaliseCompare(data.artistName) === normaliseCompare(cleanName)) data.followed = true;
  });

  setMessage(followArtistMessage, `"${cleanName}" followed.`);

  return true;

}



async function unfollowArtistByName(artistName) {
  if (!currentUser) return false;
  const sessionSnapshot = capturePrivateSession();

  const cleanName = normaliseText(artistName);

  if (!cleanName) return false;



  const { error } = await supabaseClient

    .from("followed_artists")

    .delete()

    .eq("artist_name", cleanName);



  if (error) {

    setMessage(followArtistMessage, error.message);

    return false;

  }

  if (!isPrivateSessionCurrent(sessionSnapshot)) return false;



  followedArtists = followedArtists.filter((row) => normaliseCompare(row.artist_name) !== normaliseCompare(cleanName));
  artistDetailDataCache.forEach((data) => {
    if (normaliseCompare(data.artistName) === normaliseCompare(cleanName)) data.followed = false;
  });

  setMessage(followArtistMessage, `"${cleanName}" unfollowed.`);

  return true;

}

async function saveManualArtistHero(file, attribution = {}) {
  if (!currentUser || !isAdmin || selectedItem?.type !== "artist") return { ok: false, message: "Admin access is required." };
  const validationMessage = validateArtistHeroFile(file);
  if (validationMessage) return { ok: false, message: validationMessage };
  if (attribution.required) {
    if (![attribution.credit, attribution.sourceUrl, attribution.licenseName, attribution.licenseUrl].every(value => normaliseText(value))) return { ok: false, message: "Complete the required image attribution." };
    try {
      if (![attribution.sourceUrl, attribution.licenseUrl].every(value => ["http:", "https:"].includes(new URL(value).protocol))) throw new Error();
    } catch { return { ok: false, message: "Use valid web URLs for the image source and licence." }; }
  }
  const artistName = selectedItem.name || selectedItem.artist || selectedItem.title || "";
  const artistKey = getArtistHeroKey(artistName);
  if (!artistKey) return { ok: false, message: "The artist could not be identified." };
  let dimensions;
  try {
    dimensions = await readArtistHeroDimensions(file);
  } catch (error) {
    return { ok: false, message: error?.message || "The selected image could not be read." };
  }
  if (dimensions.width < 800 || dimensions.height < 300) {
    return { ok: false, message: "Choose an image at least 800 × 300 pixels." };
  }
  const existing = await loadManualArtistHero(artistName);
  const extension = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" }[file.type];
  const safeArtist = normaliseCompare(artistName).slice(0, 80) || "artist";
  const uniqueId = globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const storagePath = `${safeArtist}/${Date.now()}-${uniqueId}.${extension}`;
  const { error: uploadError } = await supabaseClient.storage
    .from(ARTIST_HERO_BUCKET)
    .upload(storagePath, file, { cacheControl: "31536000", contentType: file.type, upsert: false });
  if (uploadError) return { ok: false, message: uploadError.message || "The image could not be uploaded." };
  const payload = {
    artist_key: artistKey,
    artist_name: artistName,
    musicbrainz_artist_id: selectedItem.externalId || selectedItem.artistId || null,
    storage_path: storagePath,
    mime_type: file.type,
    width: dimensions.width,
    height: dimensions.height,
    image_credit: attribution.required ? normaliseText(attribution.credit) : null,
    image_source_url: attribution.required ? normaliseText(attribution.sourceUrl) : null,
    image_license_name: attribution.required ? normaliseText(attribution.licenseName) : null,
    image_license_url: attribution.required ? normaliseText(attribution.licenseUrl) : null,
    image_modification_note: attribution.required ? normaliseText(attribution.modificationNote) || null : null,
    uploaded_by: currentUser.id,
    updated_at: new Date().toISOString()
  };
  const { error: saveError } = await supabaseClient
    .from("artist_hero_overrides")
    .upsert(payload, { onConflict: "artist_key" });
  if (saveError) {
    await supabaseClient.storage.from(ARTIST_HERO_BUCKET).remove([storagePath]);
    return { ok: false, message: saveError.message || "The artist hero could not be saved." };
  }
  if (existing?.storage_path && existing.storage_path !== storagePath) {
    const { error: cleanupError } = await supabaseClient.storage.from(ARTIST_HERO_BUCKET).remove([existing.storage_path]);
    if (cleanupError) console.warn("Previous artist hero could not be removed", cleanupError);
  }
  clearAutomaticArtistImageCache(artistName, payload.musicbrainz_artist_id || "");
  if (missingArtistArtworkRows) await loadMissingArtistArtwork();
  await renderSelectedItem();
  return { ok: true, message: "Artist hero saved." };
}

async function removeManualArtistHero() {
  if (!currentUser || !isAdmin || selectedItem?.type !== "artist") return { ok: false, message: "Admin access is required." };
  const artistName = selectedItem.name || selectedItem.artist || selectedItem.title || "";
  const existing = await loadManualArtistHero(artistName);
  if (!existing) return { ok: true, message: "Automatic artist image restored." };
  const { error } = await supabaseClient.from("artist_hero_overrides").delete().eq("artist_key", existing.artist_key);
  if (error) return { ok: false, message: error.message || "The artist hero could not be removed." };
  const { error: storageError } = await supabaseClient.storage.from(ARTIST_HERO_BUCKET).remove([existing.storage_path]);
  if (storageError) console.warn("Removed artist hero object could not be cleaned up", storageError);
  clearAutomaticArtistImageCache(artistName, existing.musicbrainz_artist_id || selectedItem.externalId || "");
  await renderSelectedItem();
  return { ok: true, message: "Automatic artist image restored." };
}

async function excludeRemoteArtistAlbum(album) {
  if (!currentUser || !isAdmin || selectedItem?.type !== "artist" || album?.albumId || album?.savedAlbumId) {
    return { ok: false, message: "Admin access to an uncatalogued album is required." };
  }
  const releaseGroupId = String(album?.releaseGroupId || "").trim().toLowerCase();
  const artist = String(album?.artist || selectedItem.name || selectedItem.artist || "").trim();
  const title = String(album?.title || "").trim();
  if (!releaseGroupId || !artist || !title) return { ok: false, message: "The MusicBrainz release group could not be confirmed." };
  const { data, error } = await supabaseClient.functions.invoke("admin-catalogue", {
    body: { action: "exclude_release_group", musicbrainz_release_group_id: releaseGroupId, artist, title }
  });
  if (error || !data?.ok) return { ok: false, message: error?.message || data?.error || "The album could not be excluded." };
  await loadLibrary();
  await window.BOMAdminCatalogue?.loadExclusions?.();
  if (selectedItem?.type === "artist") await renderSelectedItem();
  return { ok: true, message: `${artist} — ${title} was excluded from BOM.` };
}

window.BOMArtistBridge = Object.freeze({
  async setFollowing(shouldFollow) {
    if (selectedItem?.type !== "artist") return false;
    const artistName = selectedItem.name || selectedItem.artist || selectedItem.title || "";
    const changed = shouldFollow
      ? await followArtistByName(artistName)
      : await unfollowArtistByName(artistName);
    if (changed && selectedItem?.type === "artist") await renderSelectedItem();
    return changed;
  },
  saveHero: (file, attribution) => saveManualArtistHero(file, attribution),
  removeHero: () => removeManualArtistHero(),
  excludeRemoteAlbum: (album) => excludeRemoteArtistAlbum(album)
});



async function followArtistFromInput() {

  const artistName = normaliseText(followArtistInput?.value);



  if (!artistName) {

    setMessage(followArtistMessage, "Enter an artist name.");

    return;

  }



  const existing = followedArtists.find(

    (row) => normaliseCompare(row.artist_name || row.name) === normaliseCompare(artistName)

  );



  if (existing) {

    setMessage(followArtistMessage, "Already following.");

    return;

  }



  followedArtists.push({ artist_name: artistName });

  setMessage(followArtistMessage, `Following ${artistName}.`);



  if (followArtistInput) {

    followArtistInput.value = "";

  }

}





function renderLoadingSkeleton(targetEl, type = "list") {

  if (!targetEl) return;



  if (type === "detail") {
    targetEl.innerHTML = `

      <div class="detail-panel">

        ${buildSelectedBackButton()}

        <div class="detail-hero">

          <div class="skeleton skeleton-large"></div>

          <div>

            <div class="skeleton skeleton-line" style="width:60%;height:24px;"></div>

            <div class="skeleton skeleton-line" style="width:40%;"></div>

            <div class="skeleton skeleton-line" style="width:80%;"></div>

            <div class="skeleton skeleton-line" style="width:72%;"></div>

          </div>

        </div>

      </div>

    `;

    return;

  }



  targetEl.innerHTML = `

    <div class="result-item">

      <div class="media-row">

        <div class="skeleton skeleton-cover"></div>

        <div>

          <div class="skeleton skeleton-line" style="width:180px;"></div>

          <div class="skeleton skeleton-line" style="width:120px;"></div>

        </div>

      </div>

    </div>

    <div class="result-item">

      <div class="media-row">

        <div class="skeleton skeleton-cover"></div>

        <div>

          <div class="skeleton skeleton-line" style="width:200px;"></div>

          <div class="skeleton skeleton-line" style="width:140px;"></div>

        </div>

      </div>

    </div>

  `;

}



function renderPosterCard(item, options = {}) {

  const type = options.type || "album";

  const idAttr =

    type === "song"

      ? `data-library-type="song" data-song-id="${item.id}"`

      : `data-library-type="album" data-album-id="${item.id}"`;



  const coverUrl =

    type === "song"

      ? options.coverUrl || ""

      : getAlbumArtworkUrl(item);



  return `

    <div class="poster-card" ${options.wrapperAttrs || idAttr}>

      ${getPosterCoverMarkup(coverUrl, `${item.title} cover`)}

      <div class="poster-body">

        <div class="poster-title">${escapeHtml(item.title)}</div>

        <div class="poster-subtitle">${escapeHtml(item.artist || "")}</div>

        ${options.meta ? `<div class="poster-meta">${options.meta}</div>` : ""}

        ${options.extra || ""}

        ${options.showInlineAlbumRating ? `

          <div class="poster-inline-rating">

            ${renderStarSelector(`album-rating-${item.id}`, getYourAlbumRating(item.id))}

          </div>

        ` : ""}

      </div>

    </div>

  `;

}



function getAlbumTrackCount(albumId) {

  const discoverStats = discoverAlbumStatsById.get(Number(albumId));
  if (discoverStats) return discoverStats.trackCount;

  return allSongs.filter((song) => Number(song.album_id) === Number(albumId)).length;

}



function isLikelyStudioAlbum(album) {

  if (!album || album.is_deleted) return false;

  const title = normaliseCompare(album.title);

  const badTitleBits = [
    " single", " ep", "remix", "karaoke", "instrumental", "acoustic",
    "live", "demo", "edit", "radio edit", "session", "sessions",
    "best of", "greatest hits", "singles", "collection", "compilation", "anthology",
    "now that's what", "now thats what", "soundtrack", "tribute"
  ];

  const hasBadTitle = badTitleBits.some((bit) => title.includes(bit) || title.endsWith(bit.trim()));

  if (hasBadTitle) return false;

  const trackCount = getAlbumTrackCount(album.id);

  if (trackCount >= 7) return true;

  // v26: do not treat zero-track items as studio albums. This stops singles,
  // EPs and loose MusicBrainz releases appearing as album recommendations.
  return false;

}



function buildHorizontalCarousel(itemsHtml, extraClass = "") {

  const carouselId = `carousel-${Math.random().toString(36).slice(2)}`;

  return `
    <div class="bom-carousel-shell ${extraClass}-shell">
      <button class="carousel-arrow carousel-arrow-left" type="button" data-carousel-target="${carouselId}" data-carousel-dir="left" aria-label="Scroll left">‹</button>
      <div id="${carouselId}" class="bom-carousel ${extraClass}" tabindex="0">
        ${itemsHtml}
      </div>
      <button class="carousel-arrow carousel-arrow-right" type="button" data-carousel-target="${carouselId}" data-carousel-dir="right" aria-label="Scroll right">›</button>
    </div>
  `;

}

function getTopRatedSongsByArtist(artistName, limit = 6) {

  const target = normaliseCompare(artistName);

  return allSongs
    .filter((song) => normaliseCompare(song.artist) === target)
    .map((song) => {
      const avg = getSongAverage(song.id);
      const linkedAlbum = song.album_id ? allAlbums.find((album) => Number(album.id) === Number(song.album_id)) : null;
      return { ...song, avgScore: avg ? avg.avg : 0, ratingCountBand: avg?.band || "", linkedAlbum };
    })
    .filter((song) => song.avgScore > 0)
    .sort((a, b) => {
      if (b.avgScore !== a.avgScore) return b.avgScore - a.avgScore;
      return getCommunityRatingBandRank(b.ratingCountBand) - getCommunityRatingBandRank(a.ratingCountBand);
    })
    .slice(0, limit);

}

async function fetchSimilarArtistsRemote(artistName, limit = 8) {

  if (!LASTFM_API_KEY || !artistName) return [];

  try {

    const url = `https://ws.audioscrobbler.com/2.0/?method=artist.getsimilar&artist=${encodeURIComponent(artistName)}&api_key=${encodeURIComponent(LASTFM_API_KEY)}&format=json&limit=${limit}`;

    const response = await fetch(url);

    if (!response.ok) return [];

    const data = await response.json();

    return (data?.similarartists?.artist || [])
      .map((artist) => ({
        name: artist.name || "",
        image: ([...(artist.image || [])].reverse().find((img) => img["#text"]) || {})["#text"] || ""
      }))
      .filter((artist) => artist.name);

  } catch {

    return [];

  }

}



function getSimilarArtistsLocal(artistName, limit = 8) {

  const target = normaliseCompare(artistName);

  const ratedArtistScores = new Map();

  const ratingSignals = currentUser
    ? allAlbumRatings
        .filter((row) => row.user_id === currentUser.id)
        .map((row) => ({ album_id: row.album_id, score: Number(row.rating || 0), weight: 1 }))
    : allAlbums.flatMap((album) => {
        const summary = getAlbumAverage(album.id);
        return summary ? [{ album_id: album.id, score: Number(summary.avg), weight: getCommunityRatingBandRank(summary.band) }] : [];
      });

  ratingSignals.forEach((row) => {
      const album = allAlbums.find((item) => Number(item.id) === Number(row.album_id));
      if (!album || normaliseCompare(album.artist) === target) return;
      const artistKey = normaliseText(album.artist);
      const previous = ratedArtistScores.get(artistKey) || { name: artistKey, score: 0, count: 0, cover: "" };
      previous.score += Number(row.score || 0) * Number(row.weight || 0);
      previous.count += Number(row.weight || 0);
      previous.cover = previous.cover || getAlbumArtworkUrl(album);
      ratedArtistScores.set(artistKey, previous);
    });

  return [...ratedArtistScores.values()]
    .map((artist) => ({ ...artist, avg: artist.count ? artist.score / artist.count : 0 }))
    .filter((artist) => artist.avg >= 7)
    .sort((a, b) => b.avg - a.avg || b.count - a.count)
    .slice(0, limit)
    .map((artist) => ({ name: artist.name, image: artist.cover }));

}



async function buildSimilarArtistsSection(artistName) {

  const cleanArtist = normaliseText(artistName);

  if (!cleanArtist) return "";

  let similarArtists = await fetchSimilarArtistsRemote(cleanArtist, 8);

  if (!similarArtists.length) similarArtists = getSimilarArtistsLocal(cleanArtist, 8);

  similarArtists = similarArtists
    .filter((artist) => normaliseCompare(artist.name) !== normaliseCompare(cleanArtist))
    .slice(0, 8);

  if (!similarArtists.length) return "";

  const cards = similarArtists.map((artist, index) => `
    <div class="similar-artist-card" data-similar-artist-index="${index}">
      ${artist.image ? `<img src="${escapeHtml(artist.image)}" alt="" aria-label="${escapeHtml(artist.name)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : `<div class="similar-artist-avatar">${escapeHtml(artist.name.slice(0, 1).toUpperCase())}</div>`}
      <div class="similar-artist-name">${escapeHtml(artist.name)}</div>
    </div>
  `).join("");

  selectedItemDetail.dataset.similarArtists = JSON.stringify(similarArtists);

  return `
    <div class="section-divider">Similar artists</div>
    ${buildHorizontalCarousel(cards, "similar-artists-carousel")}
  `;

}





function getSelectedArtistIdFallback(artistName = "") {
  if (selectedItem?.artistId) return selectedItem.artistId;
  if (selectedItem?.type === "artist" && selectedItem?.externalId) return selectedItem.externalId;
  const cleanArtist = normaliseCompare(artistName || selectedItem?.artist || selectedItem?.name || "");
  if (!cleanArtist) return "";
  const matchedAlbum = allAlbums.find((album) => normaliseCompare(album.artist) === cleanArtist && album.artist_id);
  if (matchedAlbum?.artist_id) return matchedAlbum.artist_id;
  return "";
}

function buildSelectedBackButton() {
  const navigationState = window.history?.state || {};
  const quickRateCollection = navigationState.bomQuickRateCollection;
  const label = navigationState.bomNumberOneTrack
    ? navigationState.bomNumberOneOrigin === "feature"
      ? "Back to Discover"
      : navigationState.bomNumberOneOrigin === "quick-rate"
        ? "Back to All UK No. 1s"
        : "Back to UK No. 1s This Week"
    : quickRateCollection === "uk-number-ones"
    ? "Back to All UK No. 1s"
    : quickRateCollection === "bom-tracks"
      ? "Back to BOM Tracks by Year"
      : previousSectionId === "librarySection"
        ? "Back to ratings"
        : previousSectionId === "adminSection"
          ? "Back to admin"
          : "Back to search";
  return `
    <button type="button" class="selected-back-btn" data-back-to-previous="true">
      ← ${escapeHtml(label)}
    </button>
  `;
}

async function buildMoreFromArtistSection(artistName, currentAlbumId = null) {

  const cleanArtist = normaliseText(artistName);
  if (!cleanArtist) return "";

  const selectedArtistId = getSelectedArtistIdFallback(cleanArtist) || await resolveArtistIdByName(cleanArtist);

  let remoteStudioAlbums = [];
  if (selectedArtistId) {
    remoteStudioAlbums = await fetchStudioAlbumsForArtist(selectedArtistId, cleanArtist);
  }

  const savedStudioAlbums = allAlbums
    .filter((album) =>
      normaliseCompare(album.artist) === normaliseCompare(cleanArtist) &&
      Number(album.id) !== Number(currentAlbumId) &&
      isLikelyStudioAlbum(album)
    )
    .map((album) => ({
      type: "album",
      title: album.title,
      artist: album.artist,
      externalId: album.external_id || "",
      releaseGroupId: album.release_group_id || album.releaseGroupId || "",
      artistId: selectedArtistId || album.artist_id || "",
      releaseDate: album.original_release_date || album.release_date || "",
      coverUrl: getAlbumArtworkUrl(album),
      savedAlbumId: album.id,
      localAlbumId: album.id
    }));

  const seenAlbums = new Set();
  const studioAlbums = [...savedStudioAlbums, ...remoteStudioAlbums]
    .filter((album) => {
      const key = normaliseCompare(`${album.artist} ${album.title}`);
      if (!key || seenAlbums.has(key)) return false;
      seenAlbums.add(key);
      if (currentAlbumId && album.localAlbumId && Number(album.localAlbumId) === Number(currentAlbumId)) return false;
      if (selectedItem?.title && normaliseCompare(album.title) === normaliseCompare(selectedItem.title)) return false;
      return true;
    })
    .sort((a, b) => String(a.releaseDate || "9999").localeCompare(String(b.releaseDate || "9999")))
    .slice(0, 18);

  selectedItemDetail.dataset.artistAlbums = JSON.stringify(studioAlbums);

  const topSongs = getTopRatedSongsByArtist(cleanArtist, 10);

  const albumsHtml = studioAlbums.length
    ? buildHorizontalCarousel(studioAlbums.map((album, index) => renderPosterCard(album, {
        type: "album",
        meta: album.releaseDate ? escapeHtml(album.releaseDate) : "Studio album",
        wrapperAttrs: `data-artist-album-index="${index}" data-remote-studio-album="true"`
      })).join(""), "studio-albums-carousel")
    : `<p class="small">No studio albums found for this artist yet.</p>`;

  const topSongsHtml = topSongs.length
    ? buildHorizontalCarousel(topSongs.map((song) => renderPosterCard(song, { type: "song", coverUrl: song.linkedAlbum ? getAlbumArtworkUrl(song.linkedAlbum) : "", meta: `⭐ ${song.avgScore.toFixed(1)} / 10 (${formatCommunityRatingBand(song.ratingCountBand)})`, wrapperAttrs: `data-library-type="song" data-song-id="${song.id}"` })).join(""), "top-songs-carousel")
    : `<p class="small">Awaiting more community ratings for this artist's songs.</p>`;

  const similarHtml = await buildSimilarArtistsSection(cleanArtist);

  return `
    <div class="related-music-panel">
      <div class="section-divider">More studio albums from ${escapeHtml(cleanArtist)}</div>
      ${albumsHtml}
      <div class="section-divider">Top rated songs by ${escapeHtml(cleanArtist)}</div>
      ${topSongsHtml}
      ${similarHtml}
    </div>
  `;

}




function getSelectedCoverUrl(item = selectedItem) {

  if (!item) return "";

  if (item.type === "album") {
    const saved = item.savedAlbumId
      ? allAlbums.find((album) => Number(album.id) === Number(item.savedAlbumId))
      : getSavedAlbumByExternalId(item.externalId);
    return getAlbumArtworkUrl(saved) || item.coverUrl || "";
  }

  if (item.type === "song") {
    const saved = item.savedSongId
      ? allSongs.find((song) => Number(song.id) === Number(item.savedSongId))
      : getSavedSongByExternalId(item.externalId, {
          songId: item.songId || item.id,
          albumId: item.albumId || item.album_id
        });
    const album = saved?.album_id ? allAlbums.find((row) => Number(row.id) === Number(saved.album_id)) : null;
    return getAlbumArtworkUrl(album) || item.coverUrl || "";
  }

  return item.coverUrl || "";

}

function updateStickyPlayer(item = selectedItem) {

  const player = document.getElementById("stickyPlayer");
  if (!player) return;

  if (!item) {
    player.classList.add("hidden");
    return;
  }

  const titleEl = document.getElementById("stickyPlayerTitle");
  const artistEl = document.getElementById("stickyPlayerArtist");
  const coverEl = document.getElementById("stickyPlayerCover");

  const title = item.title || item.name || "Selected item";
  const artist = item.artist || item.name || "Bank of Music";
  const cover = getSelectedCoverUrl(item);

  if (titleEl) titleEl.textContent = title;
  if (artistEl) artistEl.textContent = artist;
  if (coverEl) {
    coverEl.innerHTML = cover
      ? `<img src="${escapeHtml(cover)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer">`
      : `<span>${escapeHtml((title || "B").slice(0, 1).toUpperCase())}</span>`;
  }

  player.classList.remove("hidden");

}

function buildShareUrl(item = selectedItem) {

  if (!item) return window.location.href;

  const url = new URL(window.location.href);
  url.searchParams.set("share", item.type || "item");
  if (item.externalId) url.searchParams.set("id", item.externalId);
  if (item.releaseGroupId) url.searchParams.set("releaseGroup", item.releaseGroupId);
  if (item.savedAlbumId) url.searchParams.set("albumId", item.savedAlbumId);
  if (item.savedSongId) url.searchParams.set("songId", item.savedSongId);
  url.searchParams.set("title", item.title || item.name || "");
  url.searchParams.set("artist", item.artist || item.name || "");
  if (item.releaseDate) url.searchParams.set("date", item.releaseDate);
  if (item.coverUrl) url.searchParams.set("cover", item.coverUrl);
  return url.toString();

}

async function shareSelectedItem() {

  if (!selectedItem) {
    setMessage(globalSearchMessage, "Select an album or song first.");
    return;
  }

  const title = selectedItem.title || selectedItem.name || "this music";
  const artist = selectedItem.artist || selectedItem.name || "Bank of Music";
  const shareUrl = getItemDeepLinkUrl(selectedItem);
  const shareTitle = `Rate ${title} on Bank of Music`;
  const shareText = `I think you should rate ${title} by ${artist} on Bank of Music.`;

  const showShareFeedback = (message, isError = false) => {
    const status = document.querySelector("[data-share-status]");
    if (status) {
      status.textContent = message;
      status.classList.toggle("is-error", isError);
    }
    setMessage(globalSearchMessage, message);
  };

  const copyShareLink = async () => {
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(shareUrl);
        showShareFeedback("Share link copied.");
        return true;
      } catch (error) {
        // Clipboard access can be denied even when the API exists. Fall through
        // to the manual copy dialog so sharing never becomes a dead end.
      }
    }
    prompt("Copy this link to send to a friend:", shareUrl);
    showShareFeedback("Copy the share link from the dialog.");
    return false;
  };

  if (navigator.share) {
    try {
      await navigator.share({ title: shareTitle, text: shareText, url: shareUrl });
      return;
    } catch (error) {
      if (error?.name === "AbortError") return;
      await copyShareLink();
      return;
    }
  }

  await copyShareLink();

}

async function handleIncomingShareLink() {

  const params = new URLSearchParams(window.location.search);
  const shareType = params.get("share");
  if (!shareType) return;

  const title = params.get("title") || "Shared item";
  const artist = params.get("artist") || "Unknown artist";
  const externalId = params.get("id") || "";

  if (shareType === "album") {
    selectedItem = {
      type: "album",
      title,
      artist,
      externalId,
      releaseGroupId: params.get("releaseGroup") || "",
      releaseDate: params.get("date") || "",
      coverUrl: params.get("cover") || "",
      savedAlbumId: params.get("albumId") || ""
    };
  } else if (shareType === "song") {
    await openSongDetail({
      type: "song",
      title,
      artist,
      externalId,
      releaseTitle: params.get("release") || "",
      coverUrl: params.get("cover") || "",
      savedSongId: params.get("songId") || ""
    });
    showContextualMusicSettingsAfterItemLoad();
    return;
  } else if (shareType === "artist") {
    selectedItem = {
      type: "artist",
      title: artist,
      name: artist,
      artist,
      externalId,
      artistId: externalId
    };
  } else {
    return;
  }

  const hasContextualMusicSettings = Boolean(getContextualMusicSettingsItem());
  showOnlySection("detailSection");
  const renderPromise = renderSelectedItem();
  if (hasContextualMusicSettings) showContextualMusicSettingsAfterItemLoad();
  await renderPromise;
  if (hasContextualMusicSettings) showContextualMusicSettingsAfterItemLoad();

}

function activateCarousels(root = document) {

  const carousels = root.querySelectorAll?.(".bom-carousel") || [];

  carousels.forEach((carousel) => {
    if (carousel.dataset.swipeReady === "true") return;
    carousel.dataset.swipeReady = "true";

    let isDown = false;
    let startX = 0;
    let startScrollLeft = 0;

    carousel.addEventListener("pointerdown", (event) => {
      isDown = true;
      carousel.classList.add("is-dragging");
      startX = event.clientX;
      startScrollLeft = carousel.scrollLeft;
      carousel.setPointerCapture?.(event.pointerId);
    });

    carousel.addEventListener("pointermove", (event) => {
      if (!isDown) return;
      const walk = event.clientX - startX;
      carousel.scrollLeft = startScrollLeft - walk;
    });

    ["pointerup", "pointercancel", "pointerleave"].forEach((eventName) => {
      carousel.addEventListener(eventName, () => {
        isDown = false;
        carousel.classList.remove("is-dragging");
      });
    });
  });

}

function scrollCarouselByButton(button) {

  const targetId = button?.dataset?.carouselTarget;
  const dir = button?.dataset?.carouselDir === "left" ? -1 : 1;
  const carousel = targetId ? document.getElementById(targetId) : null;
  if (!carousel) return;
  const amount = Math.max(260, carousel.clientWidth * 0.82);
  carousel.scrollBy({ left: amount * dir, behavior: "smooth" });

}

function buildSmartRecommendationHtml() {

  if (!currentUser) return "";
  const ratedAlbumIds = new Set(allAlbumRatings.filter((row) => row.user_id === currentUser.id).map((row) => Number(row.album_id)));
  const highRatedAlbums = allAlbumRatings
    .filter((row) => row.user_id === currentUser.id && Number(row.rating) >= 8)
    .map((row) => { const album = allAlbums.find((item) => Number(item.id) === Number(row.album_id)); return album ? { album, rating: Number(row.rating) } : null; })
    .filter(Boolean)
    .sort((a, b) => b.rating - a.rating)
    .slice(0, 3);

  const sections = [];
  highRatedAlbums.forEach((ratedItem) => {
    const recommendations = allAlbums
      .filter((album) => normaliseCompare(album.artist) === normaliseCompare(ratedItem.album.artist) && !ratedAlbumIds.has(Number(album.id)) && Number(album.id) !== Number(ratedItem.album.id) && isLikelyStudioAlbum(album))
      .slice(0, 4);
    if (!recommendations.length) return;
    sections.push(`<div class="smart-recommendation-block"><div class="smart-recommendation-heading">Because you rated <strong>${escapeHtml(ratedItem.album.title)}</strong> ${ratedItem.rating}/10</div>${buildHorizontalCarousel(recommendations.map((album) => renderPosterCard(album, { type: "album", meta: `${getAlbumTrackCount(album.id)} tracks`, wrapperAttrs: `data-library-type="album" data-album-id="${album.id}"` })).join(""), "recommendation-carousel")}</div>`);
  });
  return sections.join("");

}

function getStageOneDiscoverYear(album) {
  const value = album?.original_release_date || album?.release_date || "";
  const precision = album?.original_release_date_precision || album?.release_date_precision || "stored";
  const label = window.BOMAlbumUI?.formatReleaseDate
    ? window.BOMAlbumUI.formatReleaseDate(value, precision)
    : String(value || "");
  return label.match(/\b\d{4}\b/)?.[0] || "";
}

function buildStageOneDiscoverAlbum(album) {
  const average = getAlbumAverage(album.id);
  return {
    id: album.id,
    title: album.title || "Untitled album",
    artist: album.artist || "",
    artworkUrl: getAlbumArtworkUrl(album),
    year: getStageOneDiscoverYear(album),
    community: average ? { average: Number(average.avg), countBand: average.band } : null
  };
}

function buildStageOneRatedRecommendationGroups(highRatedAlbums, ratedAlbumIds, albums = allAlbums, maxGroups = 3) {
  const displayedAlbumIds = new Set();
  const groups = [];
  for (const ratedItem of highRatedAlbums) {
    const recommendations = albums
      .filter((album) => normaliseCompare(album.artist) === normaliseCompare(ratedItem.album.artist) && !ratedAlbumIds.has(Number(album.id)) && Number(album.id) !== Number(ratedItem.album.id) && !displayedAlbumIds.has(Number(album.id)) && isLikelyStudioAlbum(album))
      .slice(0, 4);
    if (!recommendations.length) continue;
    recommendations.forEach((album) => displayedAlbumIds.add(Number(album.id)));
    groups.push({
      key: `${ratedItem.album.id}-${groups.length}`,
      reason: { title: ratedItem.album.title, rating: ratedItem.rating },
      albums: recommendations.map(buildStageOneDiscoverAlbum)
    });
    if (groups.length >= maxGroups) break;
  }
  return groups;
}

function buildStageOneNextListenAlbums(highRatedAlbums, ratedAlbumIds, albums = allAlbums, limit = 8) {
  const affinityByArtist = new Map();
  highRatedAlbums.forEach((ratedItem) => {
    const artistKey = normaliseCompare(ratedItem.album.artist);
    if (!artistKey) return;
    affinityByArtist.set(artistKey, Math.max(affinityByArtist.get(artistKey) || 0, Number(ratedItem.rating) || 0));
  });

  const candidates = albums
    .filter((album) => !ratedAlbumIds.has(Number(album.id)) && isLikelyStudioAlbum(album))
    .sort((a, b) => {
      const affinityDifference = (affinityByArtist.get(normaliseCompare(b.artist)) || 0) - (affinityByArtist.get(normaliseCompare(a.artist)) || 0);
      if (affinityDifference) return affinityDifference;
      return getAlbumTrackCount(Number(b.id)) - getAlbumTrackCount(Number(a.id));
    });

  const seenArtists = new Set();
  const recommendations = [];
  for (const album of candidates) {
    const artistKey = normaliseCompare(album.artist);
    if (!artistKey || seenArtists.has(artistKey)) continue;
    seenArtists.add(artistKey);
    recommendations.push(buildStageOneDiscoverAlbum(album));
    if (recommendations.length >= limit) break;
  }
  return recommendations;
}

function buildStageOneDiscoverModel() {
  const userRatings = currentUser
    ? allAlbumRatings.filter((row) => row.user_id === currentUser.id)
    : [];
  const ratedAlbumIds = new Set(userRatings.map((row) => Number(row.album_id)));
  const highRatedAlbums = userRatings
    .filter((row) => Number(row.rating) >= 8)
    .map((row) => {
      const album = allAlbums.find((item) => Number(item.id) === Number(row.album_id));
      return album ? { album, rating: Number(row.rating) } : null;
    })
    .filter(Boolean)
    .sort((a, b) => b.rating - a.rating);

  const groups = buildStageOneRatedRecommendationGroups(highRatedAlbums, ratedAlbumIds);

  const general = buildStageOneNextListenAlbums(highRatedAlbums, ratedAlbumIds);

  return { authenticated: Boolean(currentUser), groups, general };
}

function renderStageOneDiscoverLoading() {
  if (!isStageOnePresentation() || !window.BOMDiscoverUI || !recommendationsList) return;
  recommendationsList.innerHTML = window.BOMDiscoverUI.renderLoading();
}

function renderStageOneDiscoverError() {
  if (!isStageOnePresentation() || !window.BOMDiscoverUI || !recommendationsList) return;
  recommendationsList.innerHTML = window.BOMDiscoverUI.renderError();
}

function renderRecommendations() {

  if (!recommendationsList) return;
  if (isStageOnePresentation() && window.BOMDiscoverUI) {
    recommendationsList.innerHTML = window.BOMDiscoverUI.render(buildStageOneDiscoverModel());
    window.requestAnimationFrame(() => window.BOMDiscoverUI.updateRowControls(recommendationsList));
    void refreshFeatureStates();
    return;
  }
  if (!currentUser) {
    recommendationsList.innerHTML = `<p class="poster-empty">Log in to get recommendations.</p>`;
    return;
  }

  const ratedAlbumIds = new Set(allAlbumRatings.filter((row) => row.user_id === currentUser.id).map((row) => Number(row.album_id)));
  const smartHtml = buildSmartRecommendationHtml();
  const recommendedAlbums = allAlbums
    .filter((album) => {
      const albumId = Number(album.id);
      return !ratedAlbumIds.has(albumId) && isLikelyStudioAlbum(album);
    })
    .sort((a, b) => getAlbumTrackCount(Number(b.id)) - getAlbumTrackCount(Number(a.id)))
    .slice(0, 8);

  const generalHtml = recommendedAlbums.length
    ? `<div class="section-divider">Albums to rate next</div>${buildHorizontalCarousel(recommendedAlbums.map((album) => renderPosterCard(album, { type: "album", meta: `${getAlbumTrackCount(album.id)} tracks`, wrapperAttrs: `data-library-type="album" data-album-id="${album.id}"` })).join(""), "recommendation-carousel")}`
    : `<p class="poster-empty">No album recommendations yet.</p>`;

  recommendationsList.innerHTML = `${smartHtml}${generalHtml}`;
  requestAnimationFrame(() => activateCarousels(recommendationsList));

}

function renderLibrary() {

  if (isStageOnePresentation() && window.BOMRatingsUI) {
    const root = document.getElementById("librarySection");
    if (root) root.innerHTML = window.BOMRatingsUI.render(buildStageOneRatingsModel());
    return;
  }

  const ratedAlbumIds = currentUser

    ? allAlbumRatings.filter((row) => row.user_id === currentUser.id).map((row) => Number(row.album_id))

    : [];

  const ratedSongIds = currentUser

    ? allSongRatings.filter((row) => row.user_id === currentUser.id).map((row) => Number(row.song_id))

    : [];



  const ratedAlbums = allAlbums.filter((album) => ratedAlbumIds.includes(Number(album.id)));

  const ratedSongs = allSongs.filter((song) => ratedSongIds.includes(Number(song.id)));



  if (albumsList) {

    albumsList.innerHTML = ratedAlbums.length

      ? ratedAlbums.map((album) => {

          const avgData = getAlbumAverage(album.id);

          const yourRating = getYourAlbumRating(album.id);

          return renderPosterCard(album, {

            type: "album",

            meta: avgData

              ? `⭐ ${avgData.avg.toFixed(1)} / 10 (${formatCommunityRatingBand(avgData.band)})`

              : "Awaiting more community ratings",

            extra: yourRating !== null ? `<div class="poster-your-rating">Your rating: ${yourRating}/10</div>` : ""

          });

        }).join("")

      : `<p class="poster-empty">No rated albums yet.</p>`;

  }



  if (songsList) {

    songsList.innerHTML = ratedSongs.length

      ? ratedSongs.map((song) => {
          const avgData = getSongAverage(song.id);

const yourRating = getYourSongRating(song.id);

          const albumName = song.album_id ? getAlbumNameById(song.album_id) : "";

          const albumCover = song.album_id

            ? getAlbumArtworkUrl(allAlbums.find((album) => Number(album.id) === Number(song.album_id)))

            : "";



          return renderPosterCard(song, {

            type: "song",

            coverUrl: albumCover,

            meta: [

              albumName ? `Album: ${escapeHtml(albumName)}` : "",

              avgData ? `⭐ ${avgData.avg.toFixed(1)} / 10 (${formatCommunityRatingBand(avgData.band)})` : "Awaiting more community ratings"

            ].filter(Boolean).join("<br>"),

            extra: yourRating !== null ? `<div class="poster-your-rating">Your rating: ${yourRating}/10</div>` : ""

          });

        }).join("")

      : `<p class="poster-empty">No rated songs yet.</p>`;

  }

}

function buildStageOneRatingsModel() {
  const ownAlbumRatings = currentUser ? allAlbumRatings.filter((row) => row.user_id === currentUser.id) : [];
  const ownTrackRatings = currentUser ? allSongRatings.filter((row) => row.user_id === currentUser.id) : [];
  const albums = ownAlbumRatings.map((ratingRow) => {
    const album = allAlbums.find((item) => Number(item.id) === Number(ratingRow.album_id));
    if (!album) return null;
    const community = getAlbumAverage(album.id);
    return {
      id: album.id,
      title: album.title || "Untitled album",
      artist: album.artist || "Unknown artist",
      year: String(album.original_release_date || album.release_date || "").match(/\b\d{4}\b/)?.[0] || "",
      artworkUrl: getAlbumArtworkUrl(album),
      personal: Number(ratingRow.rating),
      community: community ? { average: community.average ?? community.avg, countBand: community.countBand ?? community.band } : null
    };
  }).filter(Boolean);
  const ratedTrackIdentities = new Map();
  ownTrackRatings.forEach((ratingRow) => {
    const track = allSongs.find((item) => Number(item.id) === Number(ratingRow.song_id));
    if (!track) return;
    const identity = getSongRatingIdentity(track);
    if (!ratedTrackIdentities.has(identity)) ratedTrackIdentities.set(identity, { track, rating: Number(ratingRow.rating) });
  });
  const tracks = [...ratedTrackIdentities.values()].map(({ track, rating }) => {
    const occurrences = allSongs.filter(item => getSongRatingIdentity(item) === getSongRatingIdentity(track));
    track = getPreferredSongOccurrence(occurrences) || track;
    if (!track) return null;
    const album = allAlbums.find((item) => Number(item.id) === Number(track.album_id));
    const community = getSongAverage(track.id);
    return {
      id: track.id,
      title: track.title || "Untitled track",
      artist: track.artist || album?.artist || "Unknown artist",
      albumId: album?.id || null,
      albumTitle: album?.title || "",
      year: String(album?.original_release_date || album?.release_date || "").match(/\b\d{4}\b/)?.[0] || "",
      artworkUrl: album ? getAlbumArtworkUrl(album) : "",
      personal: rating,
      community: community ? { average: community.average ?? community.avg, countBand: community.countBand ?? community.band } : null
    };
  }).filter(Boolean);
  return { authenticated: Boolean(currentUser), albums, tracks };
}

async function openStageOneRatingsAlbum(albumId) {
  const album = allAlbums.find((row) => Number(row.id) === Number(albumId));
  if (!album) return;
  selectedItem = { type: "album", title: album.title, artist: album.artist, externalId: album.external_id || "", releaseDate: album.original_release_date || album.release_date || "", coverUrl: getAlbumArtworkUrl(album), savedAlbumId: album.id, albumId: album.id };
  triggerSelectedArtistEasterEgg(selectedItem);
  showOnlySection("detailSection");
  await renderSelectedItem();
}



async function searchArtistsFromApi(term) {

  const url = `https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent(term)}&fmt=json&limit=8`;

  const response = await fetch(url, { headers: { Accept: "application/json" } });

  if (!response.ok) throw new Error(`Artist API request failed: ${response.status}`);

  const result = await response.json();

  return (result.artists || []).map((artist) => ({

    type: "artist",

    name: artist.name || "Unknown artist",

    title: artist.name || "Unknown artist",

    artist: artist.name || "Unknown artist",

    externalId: artist.id || "",

    country: artist.country || "",

    disambiguation: artist.disambiguation || "",

    sortName: artist["sort-name"] || ""

  }));

}



async function searchAlbumsFromApi(term) {

  const url = `https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(term)}&fmt=json&limit=12`;

  const response = await fetch(url, { headers: { Accept: "application/json" } });

  if (!response.ok) throw new Error(`Album API request failed: ${response.status}`);

  const result = await response.json();

  return (result.releases || []).map((release) => ({

    type: "album",

    title: release.title || "Untitled",

    artist: release["artist-credit"]?.map((credit) => credit.name).join(", ") || "Unknown artist",

    externalId: release.id || "",

    releaseDate: release.date || "",

    coverUrl: release.id ? `https://coverartarchive.org/release/${release.id}/front-250` : ""

  }));

}



async function searchSongsFromApi(term) {

  const url = `https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(term)}&fmt=json&limit=12`;

  const response = await fetch(url, { headers: { Accept: "application/json" } });

  if (!response.ok) throw new Error(`Song API request failed: ${response.status}`);

  const result = await response.json();

  return (result.recordings || []).map((recording) => ({

    type: "song",

    title: recording.title || "Untitled",

    artist: recording["artist-credit"]?.map((credit) => credit.name).join(", ") || "Unknown artist",

    externalId: recording.id || "",

    releaseTitle: recording.releases && recording.releases.length > 0 ? recording.releases[0].title || "" : ""

  }));

}



async function searchAll(term) {

  const [artists, albums, songs] = await Promise.all([

    searchArtistsFromApi(term),

    searchAlbumsFromApi(term),

    searchSongsFromApi(term)

  ]);

  return { artists, albums, songs };

}



function buildGroupedSearchHtml(results) {

  const { artists, albums, songs } = results;



  const artistHtml = artists.length

    ? `

      <div class="section-divider">Artists</div>

      ${artists.map((artist, index) => `

        <div class="result-item">

          <div class="media-row">

            <div class="media-cover-placeholder">Artist</div>

            <div class="media-content">

              <div class="result-title">${escapeHtml(artist.name)}</div>

              ${artist.country ? `<div class="result-meta">${escapeHtml(artist.country)}</div>` : ""}

              ${artist.disambiguation ? `<div class="result-meta">${escapeHtml(artist.disambiguation)}</div>` : ""}

              <div class="detail-actions">

                <button class="select-result-btn" data-group="artists" data-index="${index}">View details</button>

              </div>

            </div>

          </div>

        </div>

      `).join("")}

    `

    : "";



  const albumHtml = albums.length

    ? `

      <div class="section-divider">Albums</div>

      ${albums.map((album, index) => `

        <div class="result-item">

          <div class="media-row">

            ${getAlbumCoverMarkup(album.coverUrl, `${album.title} cover`)}

            <div class="media-content">

              <div class="result-title">${escapeHtml(album.title)}</div>

              <div class="result-meta">${escapeHtml(album.artist)}</div>

              ${album.releaseDate ? `<div class="result-meta">Release date: ${escapeHtml(album.releaseDate)}</div>` : ""}

              <div class="detail-actions">

                <button class="select-result-btn" data-group="albums" data-index="${index}">View details</button>

              </div>

            </div>

          </div>

        </div>

      `).join("")}

    `

    : "";



  const songHtml = songs.length

    ? `

      <div class="section-divider">Songs</div>

      ${songs.map((song, index) => `

        <div class="result-item">

          <div class="media-row">

            <div class="media-cover-placeholder">Song</div>

            <div class="media-content">

              <div class="result-title">${escapeHtml(song.title)}</div>

              <div class="result-meta">${escapeHtml(song.artist)}</div>

              ${song.releaseTitle ? `<div class="result-meta">Album: ${escapeHtml(song.releaseTitle)}</div>` : ""}

              <div class="detail-actions">

                <button class="select-result-btn" data-group="songs" data-index="${index}">View details</button>

              </div>

            </div>

          </div>

        </div>

      `).join("")}

    `

    : "";



  return artistHtml + albumHtml + songHtml;

}





function cleanSearchText(value) {

  return String(value || "")

    .toLowerCase()

    .replace(/\(.*?\)/g, "")

    .replace(/\[.*?\]/g, "")

    .replace(/deluxe|remaster|remastered|anniversary|expanded|edition|version|bonus|live|karaoke|instrumental/g, "")

    .replace(/[^a-z0-9\s]/g, " ")

    .replace(/\s+/g, " ")

    .trim();

}



function scoreSearchMatch(query, candidateTitle, candidateArtist = "") {

  const q = cleanSearchText(query);

  const t = cleanSearchText(candidateTitle);

  const a = cleanSearchText(candidateArtist);



  let score = 0;

  if (!q) return score;



  if (t === q) score += 100;

  else if (t.startsWith(q)) score += 60;

  else if (t.includes(q)) score += 35;



  if (a === q) score += 90;

  else if (a.startsWith(q)) score += 45;

  else if (a.includes(q)) score += 20;



  if (`${a} ${t}` === q) score += 120;

  if (`${t} ${a}` === q) score += 120;


  return score;

}



function sortBySearchScore(items, query) {

  return [...items].sort((a, b) => {

    const aScore = scoreSearchMatch(query, a.title || a.name, a.artist || a.name);

    const bScore = scoreSearchMatch(query, b.title || b.name, b.artist || b.name);

    return bScore - aScore;

  });

}



const localCatalogueSearchCache = new Map();
const LOCAL_CATALOGUE_SEARCH_LIMIT = 20;
const LOCAL_CATALOGUE_SEARCH_CACHE_LIMIT = 24;

function getSearchRowArtworkUrl(row) {
  return row.custom_cover || row.cover_art_url || "";
}

function mapLocalCatalogueSearchRows(rows) {
  const grouped = { artists: [], albums: [], songs: [] };
  (rows || []).forEach((row) => {
    const communityCountBand = normaliseCommunityRatingCountBand(row.community_rating_count_band);
    const communityAverage = Number(row.community_rounded_average);
    const community = communityCountBand && Number.isFinite(communityAverage)
      ? { average: communityAverage, countBand: communityCountBand }
      : null;
    const matchScore = Number(row.match_score || 0);

    if (row.result_type === "artist") {
      grouped.artists.push({
        type: "artist",
        name: row.title || row.artist || "Unknown artist",
        title: row.title || row.artist || "Unknown artist",
        artist: row.artist || row.title || "Unknown artist",
        externalId: row.external_id || "",
        artistId: row.external_id || "",
        country: "",
        disambiguation: "",
        isLocal: true,
        matchScore
      });
      return;
    }

    if (row.result_type === "album") {
      grouped.albums.push({
        type: "album",
        title: row.title || "Untitled album",
        artist: row.artist || "Unknown artist",
        externalId: row.external_id || "",
        releaseDate: row.release_date || "",
        coverUrl: getSearchRowArtworkUrl(row),
        savedAlbumId: Number(row.local_id),
        albumId: Number(row.album_id || row.local_id),
        community,
        isLocal: true,
        matchScore
      });
      return;
    }

    if (row.result_type === "song") {
      grouped.songs.push({
        type: "song",
        title: row.title || "Untitled track",
        artist: row.artist || "Unknown artist",
        externalId: row.external_id || "",
        releaseTitle: row.album_title || "",
        releaseDate: row.release_date || "",
        coverUrl: getSearchRowArtworkUrl(row),
        savedSongId: Number(row.local_id),
        songId: Number(row.local_id),
        albumId: row.album_id ? Number(row.album_id) : null,
        canonicalSongId: row.canonical_song_id || "",
        community,
        isLocal: true,
        matchScore
      });
    }
  });
  return grouped;
}

async function searchLocalCatalogue(query, { signal } = {}) {
  const normalisedQuery = window.BOMAutocomplete?.normalise(query) || String(query || "").trim().toLowerCase();
  if (normalisedQuery.length < 2) return { artists: [], albums: [], songs: [] };
  const cached = localCatalogueSearchCache.get(normalisedQuery);
  if (cached) return cached;
  const sessionSnapshot = capturePrivateSession();

  let request = supabaseClient.rpc("search_catalogue", {
    p_query: String(query || "").trim(),
    p_per_type_limit: LOCAL_CATALOGUE_SEARCH_LIMIT
  }, { get: true });
  if (signal && typeof request.abortSignal === "function") request = request.abortSignal(signal);
  const { data, error } = await request;
  if (error) throw error;
  assertPrivateSessionCurrent(sessionSnapshot);
  const grouped = mapLocalCatalogueSearchRows(data);
  localCatalogueSearchCache.set(normalisedQuery, grouped);
  if (localCatalogueSearchCache.size > LOCAL_CATALOGUE_SEARCH_CACHE_LIMIT) {
    localCatalogueSearchCache.delete(localCatalogueSearchCache.keys().next().value);
  }
  return grouped;
}

function searchCatalogueSuggestions(query, options = {}) {
  return searchLocalCatalogue(query, options).then((grouped) => {
    const items = [
      ...grouped.artists.map((item) => ({
        kind: "Artist", title: item.name, secondary: "", artist: item.name,
        artworkUrl: "", matchScore: item.matchScore, selection: item
      })),
      ...grouped.albums.map((item) => ({
        kind: "Album", title: item.title, secondary: item.artist, artist: item.artist,
        artworkUrl: item.coverUrl, matchScore: item.matchScore, selection: item
      })),
      ...grouped.songs.map((item) => ({
        kind: "Track", title: item.title,
        secondary: [item.artist, item.releaseTitle].filter(Boolean).join(" · "),
        artist: item.artist, artworkUrl: item.coverUrl, matchScore: item.matchScore, selection: item
      }))
    ].sort((left, right) => {
      const kindOrder = { Artist: 0, Album: 1, Track: 2 };
      return right.matchScore - left.matchScore || kindOrder[left.kind] - kindOrder[right.kind] ||
        left.title.length - right.title.length || left.title.localeCompare(right.title);
    });
    return { items: items.slice(0, 7), more: items.length > 7 };
  });
}

function mapMusicBrainzSearchAlbums(albumData, query) {
  const groups = new Map();
  const editionScore = album => (album.status === "Official" ? 5 : 0)
    + (album.coverUrl ? 3 : 0)
    + (album.country === "GB" || album.country === "US" ? 2 : 0)
    - (album.releaseDate ? Number(album.releaseDate.slice(0, 4)) : 3000);
  for (const release of albumData.releases || []) {
    const group = release["release-group"];
    if (!group?.id || group["primary-type"] !== "Album" ||
        group["secondary-types"]?.some(type => ["Live", "Compilation", "Soundtrack"].includes(type))) continue;
    const album = {
      type: "album",
      title: release.title || "Untitled",
      artist: release["artist-credit"]?.map(credit => credit.name).join(", ") || "Unknown artist",
      externalId: release.id || "",
      releaseGroupId: group.id,
      releaseDate: release.date || "",
      coverUrl: release.id ? `https://coverartarchive.org/release/${release.id}/front-250` : "",
      primaryType: group["primary-type"],
      secondaryTypes: group["secondary-types"] || [],
      status: release.status || "",
      country: release.country || ""
    };
    const previous = groups.get(group.id);
    if (!previous || editionScore(album) > editionScore(previous)) groups.set(group.id, album);
  }
  return sortBySearchScore([...groups.values()], query);
}

async function memberSearchCatalogueMatches(albums) {
  if (!albums.length) return allAlbums;
  const select = "id,title,artist,is_deleted,external_source,external_id,musicbrainz_release_id,musicbrainz_release_group_id,release_date,original_release_date,cover_art_url,custom_cover";
  const reads = await Promise.allSettled([
    fetchRowsInChunks("albums", "musicbrainz_release_group_id", albums.map(album => album.releaseGroupId), select),
    fetchRowsInChunks("albums", "musicbrainz_release_id", albums.map(album => album.externalId), select)
  ]);
  return [...allAlbums, ...reads.flatMap(read => read.status === "fulfilled" ? read.value : [])];
}

function mergeMemberSearchAlbums(previous, remote, catalogue) {
  const visibleCatalogue = catalogue.filter(album => !album.is_deleted);
  const byId = new Map(visibleCatalogue.map(album => [Number(album.id), album]));
  const byGroup = new Map(visibleCatalogue.filter(album => album.musicbrainz_release_group_id)
    .map(album => [album.musicbrainz_release_group_id, album]));
  const byRelease = new Map(visibleCatalogue.flatMap(album => {
    const id = album.musicbrainz_release_id || (album.external_source === "musicbrainz" ? album.external_id : "");
    return id ? [[id, album]] : [];
  }));
  const preferCatalogue = item => {
    const saved = byId.get(Number(item.savedAlbumId)) || byGroup.get(item.releaseGroupId) || byRelease.get(item.externalId);
    if (!saved) return item;
    return {
      ...item,
      isLocal: true,
      title: saved.title,
      artist: saved.artist,
      savedAlbumId: Number(saved.id),
      albumId: Number(saved.id),
      releaseGroupId: saved.musicbrainz_release_group_id || item.releaseGroupId,
      externalId: saved.musicbrainz_release_id || (saved.external_source === "musicbrainz" && saved.external_id) || item.externalId,
      coverUrl: getAlbumArtworkUrl(saved) || item.coverUrl,
      releaseDate: saved.original_release_date || saved.release_date || item.releaseDate
    };
  };
  const albums = [];
  const incoming = remote.map(preferCatalogue).sort((a, b) => Number(!!b.isLocal) - Number(!!a.isLocal));
  for (const album of [...previous.map(preferCatalogue), ...incoming]) {
    const index = albums.findIndex(item =>
      (item.releaseGroupId && item.releaseGroupId === album.releaseGroupId) ||
      (item.savedAlbumId && item.savedAlbumId === album.savedAlbumId) ||
      (item.externalId && item.externalId === album.externalId));
    if (index === -1) albums.push(album);
    else if (!albums[index].isLocal && album.isLocal) albums[index] = album;
    else if (!albums[index].releaseGroupId) albums[index] = { ...album, ...albums[index], releaseGroupId: album.releaseGroupId };
  }
  return albums;
}

function mergeSearchResultGroups(local, remote) {
  const mergeGroup = (localItems, remoteItems, type) => {
    const result = [...localItems];
    remoteItems.forEach((remoteItem) => {
      const duplicateIndex = result.findIndex((localItem) => {
        if (localItem.externalId && remoteItem.externalId) return localItem.externalId === remoteItem.externalId;
        if (type === "artist") return normaliseCompare(localItem.name) === normaliseCompare(remoteItem.name);
        const sameTitleArtist = normaliseCompare(localItem.title) === normaliseCompare(remoteItem.title) &&
          normaliseCompare(localItem.artist) === normaliseCompare(remoteItem.artist);
        if (!sameTitleArtist) return false;
        if (type === "song" && localItem.releaseTitle && remoteItem.releaseTitle) {
          return normaliseAlbumTitleKey(localItem.releaseTitle) === normaliseAlbumTitleKey(remoteItem.releaseTitle);
        }
        return true;
      });
      if (duplicateIndex < 0) {
        result.push(remoteItem);
        return;
      }
      const localItem = result[duplicateIndex];
      result[duplicateIndex] = {
        ...remoteItem,
        ...localItem,
        country: localItem.country || remoteItem.country || "",
        disambiguation: localItem.disambiguation || remoteItem.disambiguation || "",
        releaseDate: localItem.releaseDate || remoteItem.releaseDate || "",
        releaseTitle: localItem.releaseTitle || remoteItem.releaseTitle || "",
        coverUrl: localItem.coverUrl || remoteItem.coverUrl || ""
      };
    });
    return result;
  };
  return {
    artists: mergeGroup(local.artists, remote.artists, "artist").slice(0, 20),
    albums: mergeGroup(local.albums, remote.albums, "album").slice(0, 30),
    songs: mergeGroup(local.songs, remote.songs, "song").slice(0, 20)
  };
}

// One shared search index over the catalogue already loaded by loadLibrary().
let predictiveCataloguePromise = null;
let predictiveCatalogueAlbums = null;
let predictiveCatalogueSongs = null;
function invalidatePredictiveCatalogue() {
  localCatalogueSearchCache.clear();
  predictiveCataloguePromise = null;
  predictiveCatalogueAlbums = null;
  predictiveCatalogueSongs = null;
}
function getPredictiveCatalogue() {
  if (predictiveCatalogueAlbums !== allAlbums || predictiveCatalogueSongs !== allSongs) {
    predictiveCataloguePromise = null;
  }
  if (!predictiveCataloguePromise) {
    predictiveCatalogueAlbums = allAlbums;
    predictiveCatalogueSongs = allSongs;
    predictiveCataloguePromise = Promise.resolve().then(() => window.BOMAutocomplete.buildCatalogue(
      predictiveCatalogueAlbums,
      predictiveCatalogueSongs,
      getAlbumArtworkUrl,
      (name) => readArtistImageCache(name)?.url || ""
    ));
  }
  return predictiveCataloguePromise;
}

let searchDebounceTimer = null;
let globalSearchGeneration = 0;
let globalSearchAbortController = null;
let memberAlbumSearch = null;
const ALBUM_REVEAL_BATCH = 10;

function isCurrentMemberAlbumSearch(state) {
  return Boolean(state && state === memberAlbumSearch && state.generation === globalSearchGeneration &&
    isPrivateSessionCurrent(state.session));
}

function updateMemberAlbumResults(state, { focusIndex } = {}) {
  if (!isCurrentMemberAlbumSearch(state)) return;
  const target = globalSearchResults.querySelector("[data-member-album-results]");
  if (!target) return;
  const results = JSON.parse(globalSearchResults.dataset.results || "{}");
  const albums = state.albums.slice(0, state.visible);
  const page = {
    hasMore: state.visible < state.albums.length || state.nextOffset !== null,
    loading: Boolean(state.pageController),
    retry: state.nextOffset === 0 && state.visible >= state.albums.length,
    message: state.message || ""
  };
  const filter = globalSearchResults.querySelector(".active-search-tab")?.dataset.searchFilter || "all";
  const model = isStageOnePresentation() && window.BOMSearchUI
    ? buildStageOneSearchModel(state.query, { artists: [], albums, songs: [] }).albums
    : albums;
  globalSearchResults.dataset.results = JSON.stringify({ ...results, albums: model });
  target.innerHTML = state.renderAlbums(model, page);
  target.classList.toggle("hidden", filter !== "all" && filter !== "albums");
  if (focusIndex !== undefined && currentSectionId === "searchSection") {
    (target.querySelector(`.select-result-btn[data-index="${focusIndex}"]`) ||
      target.querySelector("[data-load-more-albums]:not(:disabled)") ||
      target.querySelector(`.select-result-btn[data-index="${state.visible - 1}"]`))?.focus({ preventScroll: true });
  }
}

async function loadMoreMemberAlbums(state = memberAlbumSearch) {
  if (!isCurrentMemberAlbumSearch(state) || state.pageController) return;
  const focusIndex = state.visible;
  if (state.visible < state.albums.length) {
    state.visible = Math.min(state.visible + ALBUM_REVEAL_BATCH, state.albums.length);
    state.message = "";
    updateMemberAlbumResults(state, { focusIndex });
    return;
  }
  if (state.nextOffset === null) return;
  const controller = new AbortController();
  state.pageController = controller;
  state.message = "";
  updateMemberAlbumResults(state);
  try {
    const result = await invokeMemberCatalogue({ action: "search_album_page", query: state.query, offset: state.nextOffset }, {
      signal: controller.signal, maxRetries: 1, isWanted: () => isCurrentMemberAlbumSearch(state)
    });
    if (!isCurrentMemberAlbumSearch(state)) return;
    if (!result.ok) throw new Error("Album page temporarily unavailable");
    const incoming = mapMusicBrainzSearchAlbums(result.results || {}, state.query);
    const catalogue = await memberSearchCatalogueMatches(incoming);
    if (!isCurrentMemberAlbumSearch(state)) return;
    const oldCount = state.albums.length;
    state.albums = mergeMemberSearchAlbums(state.albums, incoming, catalogue);
    state.nextOffset = Number.isSafeInteger(result.next_album_offset) && result.next_album_offset > state.nextOffset
      ? result.next_album_offset : null;
    state.visible = Math.min(state.visible + ALBUM_REVEAL_BATCH, state.albums.length);
    if (state.albums.length === oldCount && state.nextOffset !== null) {
      state.message = "This page had no new eligible albums. Load more to check the next page.";
    }
  } catch {
    state.message = "More albums are temporarily unavailable. Try again.";
  } finally {
    state.pageController = null;
    updateMemberAlbumResults(state, { focusIndex });
  }
}

function restoreMemberAlbumSearch(term) {
  const state = memberAlbumSearch;
  if (!isCurrentMemberAlbumSearch(state) || state.query !== term ||
      !globalSearchResults.querySelector("[data-member-album-results]")) return false;
  selectedItem = null;
  if (globalSearchInput) globalSearchInput.value = state.query;
  showOnlySection("searchSection", { preserveSearchFocus: true });
  window.requestAnimationFrame(() => {
    if (!isCurrentMemberAlbumSearch(state) || currentSectionId !== "searchSection") return;
    window.scrollTo({ top: state.scrollY || 0, behavior: "instant" });
    globalSearchResults.querySelector(`.select-result-btn[data-group="albums"][data-index="${state.openedIndex}"]`)
      ?.focus({ preventScroll: true });
  });
  return true;
}
const MUSICBRAINZ_REQUEST_TIMEOUT_MS = 8000;

async function fetchMusicBrainz(url, { signal, timeoutMs = MUSICBRAINZ_REQUEST_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  else signal?.addEventListener("abort", abort, { once: true });
  const timeout = window.setTimeout(abort, timeoutMs);
  try {
    return await fetch(url, { headers: { Accept: "application/json" }, signal: controller.signal });
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
  }
}



async function runGlobalSearch(forceOpenBest = false) {

  const query = globalSearchInput?.value.trim();

  const searchGeneration = ++globalSearchGeneration;
  memberAlbumSearch?.pageController?.abort();
  memberAlbumSearch = null;
  globalSearchAbortController?.abort();
  globalSearchAbortController = null;



  if (!query) {

    setMessage(globalSearchMessage, "Enter something to search.");

    globalSearchResults.innerHTML = "";

    return;

  }

  const searchController = new AbortController();
  globalSearchAbortController = searchController;

  setMessage(globalSearchMessage, "Searching...");
  if (isStageOnePresentation() && window.BOMSearchUI) {
    globalSearchResults.innerHTML = window.BOMSearchUI.renderLoading(query);
  } else {
    renderLoadingSkeleton(globalSearchResults, "list");
  }

  const memberSearch = Boolean(currentUser);
  const searchSession = capturePrivateSession();
  const guestMusicBrainzPromise = memberSearch ? null : Promise.all([
    fetchMusicBrainz(`https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent(query)}&fmt=json&limit=15`, { signal: searchController.signal }),
    fetchMusicBrainz(`https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(query)}&fmt=json&limit=60`, { signal: searchController.signal }),
    fetchMusicBrainz(`https://musicbrainz.org/ws/2/recording/?query=${encodeURIComponent(query)}&fmt=json&limit=25`, { signal: searchController.signal })
  ]).then(
    (responses) => ({ responses, error: null }),
    (error) => ({ responses: null, error })
  );



  function renderResultItem(item, group, index, hiddenClass = "") {

    if (group === "artists") {

      return `

        <div class="result-item ${hiddenClass}" data-result-group="${group}">

          <div class="media-row">

            <div class="media-cover-placeholder">Artist</div>

            <div class="media-content">

              <div class="result-title">${escapeHtml(item.name)}</div>

              ${item.country ? `<div class="result-meta">${escapeHtml(item.country)}</div>` : ""}

              ${item.disambiguation ? `<div class="result-meta">${escapeHtml(item.disambiguation)}</div>` : ""}

            </div>

            <button class="select-result-btn" data-group="artists" data-index="${index}">Select</button>

          </div>

        </div>

      `;

    }



    if (group === "albums") {

      return `

        <div class="result-item ${hiddenClass}" data-result-group="${group}">

          <div class="media-row">

            ${item.coverUrl

              ? `<img class="media-cover" src="${escapeHtml(item.coverUrl)}" alt="${escapeHtml(item.title)} cover">`

              : `<div class="media-cover-placeholder">Album</div>`}

            <div class="media-content">

              <div class="result-title">${escapeHtml(item.title)}</div>

              <div class="result-meta">${escapeHtml(item.artist)}</div>

              ${item.releaseDate ? `<div class="result-meta">${escapeHtml(item.releaseDate)}</div>` : ""}

              ${item.country ? `<div class="result-meta">Country: ${escapeHtml(item.country)}</div>` : ""}

            </div>

            <button class="select-result-btn" data-group="albums" data-index="${index}">Select</button>

          </div>

        </div>

      `;

    }



    return `

      <div class="result-item ${hiddenClass}" data-result-group="${group}">

        <div class="media-row">

          <div class="media-cover-placeholder">Song</div>

          <div class="media-content">

            <div class="result-title">${escapeHtml(item.title)}</div>

            <div class="result-meta">${escapeHtml(item.artist)}</div>

            ${item.releaseTitle ? `<div class="result-meta">${escapeHtml(item.releaseTitle)}</div>` : ""}
${item.versionCount > 1 ? `<div class="result-meta">+ ${item.versionCount - 1} other version${item.versionCount - 1 === 1 ? "" : "s"}</div>` : ""}

          </div>

          <button class="select-result-btn" data-group="songs" data-index="${index}">Select</button>

        </div>

      </div>

    `;

  }



  function renderExpandableSection(title, group, items, initialCount) {

    if (!items.length) return "";



    const hiddenCount = Math.max(0, items.length - initialCount);



    return `

      <div

        class="section-divider clickable-result-heading show-more-results-btn"

        data-group="${group}"

        role="button"

        tabindex="0">

        ${title}${hiddenCount ? ` <span class="result-heading-more">— tap for more</span>` : ""}

      </div>



      ${items.map((item, index) => {

        const hiddenClass = index >= initialCount ? "hidden extra-result" : "";

        return renderResultItem(item, group, index, hiddenClass);

      }).join("")}



      ${hiddenCount ? `

        <div class="show-more-row">

          <button

            type="button"

            class="secondary-btn show-more-results-btn"

            data-group="${group}">

            Show more ${title.toLowerCase()} (${hiddenCount} more)

          </button>

        </div>

      ` : ""}

    `;

  }

  function renderLegacyMemberAlbums(albums, { hasMore, loading, message, retry }) {
    return `${albums.length ? `<div class="section-divider" data-group="albums">Albums</div>` : ""}
      ${albums.map((album, index) => renderResultItem(album, "albums", index)).join("")}
      ${hasMore ? `<div class="show-more-row"><span class="small" role="status">${escapeHtml(message || "")}</span>
        <button class="secondary-btn" type="button" data-load-more-albums${loading ? " disabled" : ""}>${loading ? "Loading albums…" : retry ? "Retry album search" : "Load more albums"}</button></div>` : ""}`;
  }

  function renderAvailableResults(groupedResults, albumPage = null) {
    if (albumPage) {
      memberAlbumSearch = {
        session: capturePrivateSession(), generation: searchGeneration, query,
        albums: groupedResults.albums, visible: Math.min(5, groupedResults.albums.length),
        nextOffset: albumPage.nextOffset, message: albumPage.nextOffset === 0 ? "MusicBrainz album results are temporarily unavailable." : "",
        renderAlbums: isStageOnePresentation() && window.BOMSearchUI
          ? window.BOMSearchUI.renderAlbumSection : renderLegacyMemberAlbums
      };
      groupedResults = { ...groupedResults, albums: groupedResults.albums.slice(0, 5) };
    }
    const albumPaging = albumPage ? {
      hasMore: memberAlbumSearch.visible < memberAlbumSearch.albums.length || albumPage.nextOffset !== null,
      retry: albumPage.nextOffset === 0 && memberAlbumSearch.visible >= memberAlbumSearch.albums.length,
      message: memberAlbumSearch.message
    } : null;
    if (isStageOnePresentation() && window.BOMSearchUI) {
      const searchModel = { ...buildStageOneSearchModel(query, groupedResults), albumPaging };
      globalSearchResults.dataset.results = JSON.stringify({
        artists: searchModel.artists,
        albums: searchModel.albums,
        songs: searchModel.songs
      });
      globalSearchResults.innerHTML = window.BOMSearchUI.render(searchModel);
      return;
    }
    globalSearchResults.dataset.results = JSON.stringify(groupedResults);
    globalSearchResults.innerHTML = `
      <div class="search-tabs">
        <button class="search-tab active-search-tab" data-search-filter="all">All</button>
        <button class="search-tab" data-search-filter="artists">Artists</button>
        <button class="search-tab" data-search-filter="albums">Albums</button>
        <button class="search-tab" data-search-filter="songs">Tracks</button>
      </div>
      ${renderExpandableSection("Artists", "artists", groupedResults.artists, 5)}
      ${albumPage ? `<div data-member-album-results>${renderLegacyMemberAlbums(groupedResults.albums, albumPaging)}</div>`
        : renderExpandableSection("Albums", "albums", groupedResults.albums, 5)}
      ${renderExpandableSection("Songs", "songs", groupedResults.songs, 8)}
    `;
  }

  let localResults = { artists: [], albums: [], songs: [] };
  try {
    localResults = await searchLocalCatalogue(query, { signal: searchController.signal });
    if (searchGeneration !== globalSearchGeneration) return;
    if (localResults.artists.length || localResults.albums.length || localResults.songs.length) {
      renderAvailableResults(localResults);
      setMessage(globalSearchMessage, "");
    }
  } catch (error) {
    if (searchController.signal.aborted || searchGeneration !== globalSearchGeneration) return;
    console.error("Local catalogue search failed", error);
  }



  try {

    let artistData, albumData, songData, partialSearch, albumOffset = null;
    if (memberSearch) {
      if (searchController.signal.aborted || searchGeneration !== globalSearchGeneration) return;
      const remote = await invokeMemberCatalogue({ action: "search_metadata", query }, {
        signal: searchController.signal, maxRetries: 1
      });
      if (!remote.ok) throw new Error("MusicBrainz search temporarily unavailable");
      artistData = remote.results.artist || {};
      albumData = remote.results.release || {};
      songData = remote.results.recording || {};
      partialSearch = remote.unavailable?.length > 0;
      albumOffset = remote.unavailable?.includes("release") ? 0 : remote.next_album_offset ?? null;
    } else {
      const musicBrainzResult = await guestMusicBrainzPromise;
      if (musicBrainzResult.error) throw musicBrainzResult.error;
      const [artistRes, albumRes, songRes] = musicBrainzResult.responses;
      [artistData, albumData, songData] = await Promise.all([artistRes.json(), albumRes.json(), songRes.json()]);
    }

    if (searchGeneration !== globalSearchGeneration) return;

    const artists = sortBySearchScore(
  (artistData.artists || []).map((artist) => ({
    type: "artist",
    name: artist.name || "Unknown",
    title: artist.name || "Unknown",
    artist: artist.name || "Unknown",
    externalId: artist.id || "",
    country: artist.country || "",
    disambiguation: artist.disambiguation || "",
    score: artist.score || 0,
    releaseCount: artist["release-count"] || 0
  })),
  query
)
.sort((a, b) => {
  const cleanQuery = normaliseCompare(query);
  const aName = normaliseCompare(a.name);
  const bName = normaliseCompare(b.name);

  const aBad = /tribute|karaoke|string quartet|cover|experience/i.test(a.name + " " + a.disambiguation);
  const bBad = /tribute|karaoke|string quartet|cover|experience/i.test(b.name + " " + b.disambiguation);

  if (aBad !== bBad) return aBad ? 1 : -1;

  const aExact = aName === cleanQuery;
  const bExact = bName === cleanQuery;

  if (aExact !== bExact) return aExact ? -1 : 1;

  return Number(b.releaseCount || 0) - Number(a.releaseCount || 0);
})
.slice(0, 20);



    const releaseMatches = mapMusicBrainzSearchAlbums(albumData, query);
    const albums = memberSearch ? releaseMatches : releaseMatches.slice(0, 30);

    const queryWords = cleanSearchText(query).split(" ").filter(Boolean);

const artistsInResults = (songData.recordings || [])
  .map((rec) => rec["artist-credit"]?.map(a => a.name).join(", ") || "")
  .filter(Boolean);

const likelyArtist =
  artistsInResults.find((artist) =>
    queryWords.some((word) => normaliseCompare(artist).includes(normaliseCompare(word)))
  ) || "";

function isBadSongReleaseTitle(title) {
  const clean = normaliseCompare(title);

  return (
    clean.includes("unplugged") ||
    clean.includes("undrugged") ||
    clean.includes("acoustic") ||
    clean.includes("session") ||
    clean.includes("sessions") ||
    clean.includes("live") ||
    clean.includes("tribute") ||
    clean.includes("karaoke") ||
    clean.includes("greatesthits") ||
    clean.includes("bestof") ||
    clean.includes("collection") ||
    clean.includes("anthology") ||
    clean.includes("essential") ||
    clean.includes("soundtrack") ||
    clean.includes("hits")
  );
}

function bigArtistBoost(artistName) {
  const clean = normaliseCompare(artistName);

  const boosts = {
    oasis: 1000,
    thebeatles: 1000,
    beatles: 1000,
    therollingstones: 950,
    rollingstones: 950,
    davidbowie: 900,
    queen: 900,
    radiohead: 850,
    blur: 850,
    pinkfloyd: 850
  };

  return boosts[clean] || 0;
}

function releaseScore(release, artistName, songTitle = "") {
  const title = release.title || "";
  const cleanTitle = normaliseCompare(title);
  let score = bigArtistBoost(artistName);

  if (!isBadSongReleaseTitle(title)) score += 100;
  if (release.date) score += 20;
  if (release.status === "Official") score += 15;
  if (release.country === "GB") score += 10;
  if (
  normaliseCompare(artistName) === "oasis" &&
  normaliseCompare(songTitle) === "wonderwall" &&
  cleanTitle.includes("whatsthestorymorningglory")
) {
  score += 5000;
}

  return score;
}

const rawSongs = (songData.recordings || []).map((rec) => {
  const artist = rec["artist-credit"]?.map(a => a.name).join(", ") || "Unknown";
  const releases = rec.releases || [];

  const bestRelease = releases
    .slice()
    .sort((a, b) =>
  releaseScore(b, artist, rec.title) - releaseScore(a, artist, rec.title)
)[0] || {};

  return {
    type: "song",
    title: rec.title || "Untitled",
    artist,
    externalId: rec.id || "",
    releaseTitle: bestRelease.title || "",
    releaseDate: bestRelease.date || "",
    releaseId: bestRelease.id || "",
    versionCount: releases.length
  };
});

const groupedSongs = {};

rawSongs.forEach((song) => {
  const key = `${normaliseCompare(song.artist)}-${normaliseCompare(song.title)}`;

  if (!groupedSongs[key]) {
    groupedSongs[key] = song;
    return;
  }

  const currentScore = releaseScore(
    { title: groupedSongs[key].releaseTitle, date: groupedSongs[key].releaseDate },
    groupedSongs[key].artist
  );

  const nextScore = releaseScore(
    { title: song.releaseTitle, date: song.releaseDate },
    song.artist
  );

  groupedSongs[key].versionCount =
    Number(groupedSongs[key].versionCount || 1) + Number(song.versionCount || 1);

  if (nextScore > currentScore) {
    groupedSongs[key] = {
      ...song,
      versionCount: groupedSongs[key].versionCount
    };
  }
});

const songs = sortBySearchScore(
  Object.values(groupedSongs),
  query
)
.sort((a, b) => {
  const aArtistMatch = likelyArtist && normaliseCompare(a.artist) === normaliseCompare(likelyArtist);
  const bArtistMatch = likelyArtist && normaliseCompare(b.artist) === normaliseCompare(likelyArtist);

  if (aArtistMatch !== bArtistMatch) return aArtistMatch ? -1 : 1;

  const aBad = isBadSongReleaseTitle(a.releaseTitle);
  const bBad = isBadSongReleaseTitle(b.releaseTitle);

  if (aBad !== bBad) return aBad ? 1 : -1;

  return releaseScore(b, b.artist) - releaseScore(a, a.artist);
})
.slice(0, 20);



    const groupedResults = mergeSearchResultGroups(localResults, { artists, albums: memberSearch ? [] : albums, songs });
    if (memberSearch) {
      const catalogue = await memberSearchCatalogueMatches(albums);
      if (searchGeneration !== globalSearchGeneration || !isPrivateSessionCurrent(searchSession)) return;
      groupedResults.albums = mergeMemberSearchAlbums(localResults.albums, albums, catalogue);
    }

    globalSearchResults.dataset.results = JSON.stringify(groupedResults);



    const bestArtist = artists[0];

    const bestAlbum = memberSearch ? groupedResults.albums[0] : albums[0];

    const bestSong = songs[0];



    const bestCandidates = [bestArtist, bestAlbum, bestSong]

      .filter(Boolean)

      .map((item) => ({

        item,

        score: scoreSearchMatch(query, item.title || item.name, item.artist || item.name)

      }))

      .sort((a, b) => b.score - a.score);



    const best = bestCandidates[0];



    if (forceOpenBest && best && best.score >= 95) {

      selectedItem = best.item;
      triggerSelectedArtistEasterEgg(selectedItem);

      setMessage(globalSearchMessage, "");

      await renderSelectedItem();

      showOnlySection("detailSection");

      return;

    }



    if (albumOffset === null && !groupedResults.artists.length && !groupedResults.albums.length && !groupedResults.songs.length) {

      setMessage(globalSearchMessage, partialSearch ? "Some MusicBrainz results are temporarily unavailable. Search again to retry." : "No results found.");
      globalSearchResults.innerHTML = isStageOnePresentation() && window.BOMSearchUI
        ? window.BOMSearchUI.renderEmpty(query)
        : "";

      return;

    }

    renderAvailableResults(groupedResults, memberSearch ? { nextOffset: albumOffset } : null);



    setMessage(

      globalSearchMessage,

      partialSearch ? "Some MusicBrainz results are temporarily unavailable. Search again to retry." :
      memberSearch ? "" : best && best.score >= 95

        ? "Best match ready. Tap a green heading or Show more to reveal more options."

        : "Tap a green heading or Show more to reveal more options."

    );

  } catch (err) {

    if (searchGeneration !== globalSearchGeneration || (searchController.signal.aborted && err?.name === "AbortError")) return;

    console.error("MusicBrainz search failed", err);

    if (localResults.artists.length || localResults.albums.length || localResults.songs.length) {
      if (memberSearch && isPrivateSessionCurrent(searchSession)) renderAvailableResults(localResults, { nextOffset: 0 });
      setMessage(globalSearchMessage, "Showing Bank of Music results. External results are temporarily unavailable.");
    } else {
      setMessage(globalSearchMessage, memberSearch ? "MusicBrainz search is temporarily unavailable. Search again to retry." : "Search failed.");
      if (isStageOnePresentation() && window.BOMSearchUI) {
        globalSearchResults.innerHTML = window.BOMSearchUI.renderError(query);
      }
    }

  } finally {
    if (globalSearchAbortController === searchController) globalSearchAbortController = null;
  }

}

function buildStageOneSearchModel(query, groupedResults) {
  const findAlbum = (item) => {
    const explicitId = Number(item.savedAlbumId || item.albumId || item.album_id || 0);
    if (Number.isSafeInteger(explicitId) && explicitId > 0) {
      return allAlbums.find((album) => Number(album.id) === explicitId) || null;
    }
    const byExternalId = item.externalId ? getSavedAlbumByExternalId(item.externalId) : null;
    if (byExternalId) return byExternalId;
    const matches = allAlbums.filter((album) =>
      normaliseAlbumTitleKey(album.title) === normaliseAlbumTitleKey(item.title) &&
      normaliseCompare(album.artist) === normaliseCompare(item.artist)
    );
    return matches.length === 1 ? matches[0] : null;
  };
  const artists = groupedResults.artists.map((item, index) => ({ ...item, index, artworkUrl: "" }));
  const albums = groupedResults.albums.map((item, index) => {
    const saved = findAlbum(item);
    const community = item.community || (saved ? getAlbumAverage(saved.id) : null);
    return {
      ...item,
      index,
      savedAlbumId: saved?.id || item.savedAlbumId || "",
      albumId: saved?.id || item.albumId || "",
      communityEligible: Boolean(saved?.id || community),
      artworkUrl: item.coverUrl || (saved ? getAlbumArtworkUrl(saved) : ""),
      year: String(saved?.original_release_date || saved?.release_date || item.releaseDate || "").match(/\b\d{4}\b/)?.[0] || "",
      community: community ? { average: community.average ?? community.avg, countBand: community.countBand ?? community.band } : null
    };
  });
  const songs = groupedResults.songs.map((item, index) => {
    const explicitSongId = Number(item.savedSongId || item.songId || 0);
    const hasExplicitSongId = Number.isSafeInteger(explicitSongId) && explicitSongId > 0;
    const savedAlbum = findAlbum(hasExplicitSongId && item.albumId
      ? { savedAlbumId: item.albumId }
      : { title: item.releaseTitle, artist: item.artist });
    const saved = hasExplicitSongId
      ? allSongs.find((song) => Number(song.id) === explicitSongId) || null
      : getSavedSongByExternalId(item.externalId, { albumId: savedAlbum?.id }) ||
        getSavedSongByTitleArtist(item.title, item.artist, { albumId: savedAlbum?.id });
    const album = saved?.album_id
      ? allAlbums.find((row) => Number(row.id) === Number(saved.album_id))
      : savedAlbum;
    const community = item.community || (saved ? getSongAverage(saved.id) : null);
    return {
      ...item,
      index,
      savedSongId: item.savedSongId || saved?.id || "",
      songId: item.songId || saved?.id || "",
      communityEligible: Boolean(saved?.id || community),
      albumId: item.albumId || album?.id || "",
      canonicalSongId: item.canonicalSongId || saved?.canonical_song_id || "",
      albumTitle: album?.title || item.releaseTitle || "",
      artworkUrl: item.coverUrl || (album ? getAlbumArtworkUrl(album) : ""),
      year: String(album?.original_release_date || album?.release_date || item.releaseDate || "").match(/\b\d{4}\b/)?.[0] || "",
      community: community ? { average: community.average ?? community.avg, countBand: community.countBand ?? community.band } : null
    };
  });
  return { query, artists, albums, songs };
}



function isStudioReleaseGroup(releaseGroup) {

  if (!releaseGroup) return false;

  const primaryType = releaseGroup["primary-type"] || "";

  const secondaryTypes = releaseGroup["secondary-types"] || [];

  const title = normaliseCompare(releaseGroup.title || "");

  const blockedTitleBits = [
  "single",
  "ep",
  "remix",
  "karaoke",
  "instrumental",
  "acoustic",
  "live",
  "demo",
  "radioedit",
  "session",
  "sessions",
  "bestof",
  "greatesthits",
  "collection",
  "compilation",
  "anthology",
  "soundtrack",
  "tribute",
  "interview",
  "broadcast",
  "bootleg",
  "unauthorised",
  "spokenword",
  "unauthorized",
  "mixtape",
  "homedownshowdown"
];

  if (primaryType !== "Album") return false;

  const secondaryText = secondaryTypes
  .map((type) => normaliseCompare(type))
  .join(" ");

  if (
  secondaryText.includes("compilation") ||
  secondaryText.includes("live") ||
  secondaryText.includes("demo") ||
  secondaryText.includes("soundtrack") ||
  secondaryText.includes("interview") ||
  secondaryText.includes("mixtape") ||
  secondaryText.includes("remix") ||
  secondaryText.includes("spokenword") ||
  secondaryText.includes("djmix")
) return false;

  if (blockedTitleBits.some((bit) => title.includes(bit) || title.endsWith(bit.trim()))) return false;

  return true;

}



function sortReleaseGroupsByDate(releaseGroups) {

  return [...releaseGroups].sort((a, b) => {

    const aDate = String(a["first-release-date"] || "9999-99-99");

    const bDate = String(b["first-release-date"] || "9999-99-99");

    return aDate.localeCompare(bDate);

  });

}



async function resolveArtistIdByName(artistName) {

  const cleanName = normaliseText(artistName);

  if (!cleanName) return "";

  /*
    Prefer an artist ID already attached to one of BoM's saved
    albums. This is the same canonical ID used when the artist was
    originally found through search.
  */
  const localArtistId =
    getSelectedArtistIdFallback(cleanName);

  if (localArtistId) {
    return localArtistId;
  }

  try {

    /*
      Quote the MusicBrainz artist search so names containing "&",
      punctuation or common words are resolved as one exact phrase.
    */
    const query = `artist:"${cleanName.replace(/"/g, "")}"`;

    const url =
      `https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent(query)}` +
      `&fmt=json&limit=25`;

    const response = await fetch(url, {
      headers: { Accept: "application/json" }
    });

    if (!response.ok) return "";

    const data = await response.json();

    const artists = data.artists || [];

    const exactMatches = artists.filter(
      (artist) =>
        normaliseCompare(artist.name) ===
        normaliseCompare(cleanName)
    );

    const candidates =
      exactMatches.length
        ? exactMatches
        : artists;

    candidates.sort((a, b) => {
      const aBad =
        /tribute|cover|karaoke|impersonator/i.test(
          `${a.disambiguation || ""} ${a.type || ""}`
        );

      const bBad =
        /tribute|cover|karaoke|impersonator/i.test(
          `${b.disambiguation || ""} ${b.type || ""}`
        );

      if (aBad !== bBad) {
        return aBad ? 1 : -1;
      }

      const scoreDifference =
        Number(b.score || 0) -
        Number(a.score || 0);

      if (scoreDifference !== 0) {
        return scoreDifference;
      }

      return (
        Number(b["release-count"] || 0) -
        Number(a["release-count"] || 0)
      );
    });

    return candidates[0]?.id || "";

  } catch (error) {

    console.error(
      "MusicBrainz artist ID resolution failed:",
      cleanName,
      error
    );

    return "";

  }

}



const canonicalReleaseByGroupCache = new Map();

async function fetchCanonicalReleaseForReleaseGroup(releaseGroupId) {

  if (!releaseGroupId) return "";

  const forMember = Boolean(currentUser);
  const cacheKey = `${forMember}:${String(releaseGroupId).toLowerCase()}`;
  if (canonicalReleaseByGroupCache.has(cacheKey)) return canonicalReleaseByGroupCache.get(cacheKey);

  const request = (async () => {
  try {

    const data = await loadCanonicalReleaseMetadata(releaseGroupId);

    const releases = data.releases || [];

    if (!releases.length) return "";

    const scored = releases.map((release) => {

      let score = 0;

      if (release.status === "Official") score += 40;

      if (release.country === "GB" || release.country === "US") score += 12;

      if (release.date) score += 8;

      if (release["packaging"] && !String(release["packaging"]).toLowerCase().includes("none")) score += 2;

      return { release, score };

    }).sort((a, b) => {

      if (b.score !== a.score) return b.score - a.score;

      return String(a.release.date || "9999-99-99").localeCompare(String(b.release.date || "9999-99-99"));

    });

    return scored[0]?.release?.id || "";

  } catch (error) {
    if (forMember) throw error;
    return "";
  }
  })();

  canonicalReleaseByGroupCache.set(cacheKey, request);
  try {
    const releaseId = await request;
    if (releaseId) return releaseId;
    canonicalReleaseByGroupCache.delete(cacheKey);
    return "";
  } catch (error) {
    canonicalReleaseByGroupCache.delete(cacheKey);
    throw error;
  }
}

async function loadCanonicalReleaseMetadata(releaseGroupId) {
  if (currentUser) {
    const result = await invokeMemberCatalogue({ action: "release_group_metadata", id: releaseGroupId }, { maxRetries: 1 });
    if (result.status === "needs_correction") return {};
    if (!result.ok) throw new Error("MusicBrainz release group temporarily unavailable");
    return result.metadata;
  }

  const url = `https://musicbrainz.org/ws/2/release-group/${encodeURIComponent(releaseGroupId)}?inc=releases&fmt=json`;
  let response = await fetchMusicBrainz(url);
  if (response.status === 429 || response.status === 503) {
    await new Promise(resolve => window.setTimeout(resolve, 1100));
    response = await fetchMusicBrainz(url);
  }
  return response.ok ? response.json() : {};
}

async function resolveArtistIdFreshFromMusicBrainz(
  artistName,
  excludedIds = []
) {
  const cleanName = normaliseText(artistName);
  if (!cleanName) return "";

  try {
    const query =
      `artist:"${cleanName.replace(/"/g, "")}"`;

    const url =
      `https://musicbrainz.org/ws/2/artist/?query=${encodeURIComponent(query)}` +
      `&fmt=json&limit=25`;

    const response = await fetch(url, {
      headers: { Accept: "application/json" }
    });

    if (!response.ok) return "";

    const data = await response.json();
    const excluded = new Set(
      (excludedIds || [])
        .filter(Boolean)
        .map(String)
    );

    const exactMatches =
      (data.artists || [])
        .filter(
          (artist) =>
            normaliseCompare(artist.name) ===
            normaliseCompare(cleanName)
        )
        .filter(
          (artist) =>
            !excluded.has(String(artist.id || ""))
        )
        .filter(
          (artist) =>
            !/tribute|cover|karaoke|impersonator|string quartet/i.test(
              `${artist.disambiguation || ""} ${artist.type || ""}`
            )
        )
        .sort((a, b) => {
          const releaseDifference =
            Number(b["release-count"] || 0) -
            Number(a["release-count"] || 0);

          if (releaseDifference !== 0) {
            return releaseDifference;
          }

          return (
            Number(b.score || 0) -
            Number(a.score || 0)
          );
        });

    return exactMatches[0]?.id || "";
  } catch (error) {
    console.warn(
      "Fresh artist lookup failed:",
      cleanName,
      error
    );

    return "";
  }
}

async function fetchMostCompleteArtistDiscography({
  artistName,
  preferredArtistId = "",
  savedAlbumCount = 0,
  expectedReleaseCount = 0
}) {
  let bestArtistId = preferredArtistId || "";
  let bestAlbums = [];

  if (preferredArtistId) {
    bestAlbums =
      await fetchStudioAlbumsForArtist(
        preferredArtistId,
        artistName
      );
  }

  /*
    A common failure mode in BoM was an old/wrong MusicBrainz ID
    attached to a saved album. The artist page then showed only the
    few albums already stored locally. If the remote discography is
    empty or suspiciously small, perform a fresh exact-name lookup
    that ignores the local ID and compare the results.
  */
  const looksIncomplete =
    !bestAlbums.length ||
    bestAlbums.length <= savedAlbumCount ||
    (
      Number(expectedReleaseCount || 0) >= 8 &&
      bestAlbums.length < 5
    );

  if (looksIncomplete && !sharedArtistEnrichmentResolvedIds.has(preferredArtistId)) {
    const freshArtistId =
      await resolveArtistIdFreshFromMusicBrainz(
        artistName,
        [preferredArtistId]
      );

    if (freshArtistId) {
      const freshAlbums =
        await fetchStudioAlbumsForArtist(
          freshArtistId,
          artistName
        );

      if (freshAlbums.length > bestAlbums.length) {
        bestAlbums = freshAlbums;
        bestArtistId = freshArtistId;
      }
    }
  }

  return {
    artistId: bestArtistId,
    albums: bestAlbums,
    catalogueLoadFailed: !bestAlbums.length && artistDiscographyLoadFailures.has(bestArtistId || preferredArtistId)
  };
}

const sharedArtistEnrichmentCache = new Map();
const sharedArtistEnrichmentResolvedIds = new Set();

async function fetchSharedArtistEnrichment(artistId) {
  if (!artistId) return null;
  if (sharedArtistEnrichmentCache.has(artistId)) {
    return sharedArtistEnrichmentCache.get(artistId);
  }
  const request = supabaseClient.functions.invoke("artist-enrichment", {
    body: { artist_id: artistId }
  }).then(({ data, error }) => {
    const enrichment = data?.enrichment;
    const valid = !error && data?.ok === true && enrichment?.artist_detail &&
      Array.isArray(enrichment.release_groups);
    if (!valid) {
      sharedArtistEnrichmentCache.delete(artistId);
      return null;
    }
    sharedArtistEnrichmentResolvedIds.add(artistId);
    return enrichment;
  }).catch(() => {
    sharedArtistEnrichmentCache.delete(artistId);
    return null;
  });
  sharedArtistEnrichmentCache.set(artistId, request);
  return request;
}

function mapArtistReleaseGroups(releaseGroups, artistId, artistName) {
  return sortReleaseGroupsByDate(releaseGroups || [])
    .filter(isStudioReleaseGroup)
    .filter((releaseGroup) => !excludedReleaseGroupIds.has(String(releaseGroup.id || "").toLowerCase()))
    .map((releaseGroup) => ({
      type: "album",
      title: releaseGroup.title || "Untitled",
      artist: artistName || selectedItem?.artist || selectedItem?.name || "",
      artistId,
      externalId: "",
      releaseGroupId: releaseGroup.id || "",
      releaseDate: releaseGroup["first-release-date"] || "",
      coverUrl: releaseGroup.id ? `https://coverartarchive.org/release-group/${releaseGroup.id}/front-250` : ""
    }));
}

const artistDiscographyCache = new Map();
const artistDiscographyLoadFailures = new Set();

async function fetchStudioAlbumsForArtist(artistId, artistName = "") {

  const resolvedArtistId = artistId || await resolveArtistIdByName(artistName);

  if (!resolvedArtistId) return [];

  if (artistDiscographyCache.has(resolvedArtistId)) {
    return artistDiscographyCache.get(resolvedArtistId);
  }

  const request = (async () => {

  const shared = await fetchSharedArtistEnrichment(resolvedArtistId);
  if (shared) {
    artistDiscographyLoadFailures.delete(resolvedArtistId);
    return mapArtistReleaseGroups(shared.release_groups, resolvedArtistId, artistName);
  }

  const url = `https://musicbrainz.org/ws/2/release-group?artist=${encodeURIComponent(resolvedArtistId)}&type=album&fmt=json&limit=100`;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const response = await fetchMusicBrainz(url);
      if (response.ok) {
        const data = await response.json();
        if (!Array.isArray(data["release-groups"])) throw new Error("Invalid MusicBrainz discography response");
        artistDiscographyLoadFailures.delete(resolvedArtistId);
        return mapArtistReleaseGroups(data["release-groups"], resolvedArtistId, artistName);
      }
      if (attempt < 2 && (response.status === 429 || response.status === 503)) {
        await new Promise((resolve) => window.setTimeout(resolve, 1200));
        continue;
      }
    } catch {
      if (attempt < 2) {
        await new Promise((resolve) => window.setTimeout(resolve, 1200));
        continue;
      }
    }
    break;
  }
  artistDiscographyLoadFailures.add(resolvedArtistId);
  return [];

  })();

  artistDiscographyCache.set(resolvedArtistId, request);
  request.finally(() => {
    if (artistDiscographyLoadFailures.has(resolvedArtistId) && artistDiscographyCache.get(resolvedArtistId) === request) {
      artistDiscographyCache.delete(resolvedArtistId);
    }
  });
  return request;

}



async function fetchArtistAlbumsFromApi(artistName, artistId = "") {

  return await fetchStudioAlbumsForArtist(artistId, artistName);

}



const artistDetailCache = new Map();

async function fetchArtistDetail(externalId) {
  if (!externalId) return null;

  if (artistDetailCache.has(externalId)) return artistDetailCache.get(externalId);

  const request = (async () => {

  const shared = await fetchSharedArtistEnrichment(externalId);
  if (shared) return shared.artist_detail || null;

  const url = `https://musicbrainz.org/ws/2/artist/${encodeURIComponent(externalId)}?inc=tags+genres+aliases+url-rels&fmt=json`;

  for (let attempt = 0; attempt < 3; attempt += 1) {
    let response;
    try {
      response = await fetchMusicBrainz(url);
    } catch {
      return null;
    }
    if (response.ok) return await response.json();
    if (attempt < 2 && (response.status === 503 || response.status === 429)) {
      await new Promise((resolve) => window.setTimeout(resolve, 1200));
      continue;
    }
    return null;
  }
  return null;

  })();

  artistDetailCache.set(externalId, request);
  return request;

}

async function resolveArtistIdentityForImage(artistName, preferredArtistId = "", preferredDetail = null) {
  if (preferredArtistId && preferredDetail?.id === preferredArtistId) return { artistId: preferredArtistId, detail: preferredDetail };
  if (preferredArtistId) {
    const detail = preferredDetail || await fetchArtistDetail(preferredArtistId);
    if (detail) return { artistId: preferredArtistId, detail };
    if (sharedArtistEnrichmentResolvedIds.has(preferredArtistId)) {
      return { artistId: preferredArtistId, detail: null };
    }
  }

  const endpoint = new URL("https://musicbrainz.org/ws/2/artist");
  endpoint.search = new URLSearchParams({ query: `artist:\"${artistName.replace(/\"/g, "")}\"`, fmt: "json", limit: "10" }).toString();
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const response = await fetch(endpoint.toString(), { headers: { Accept: "application/json" } });
    if (response.ok) {
      const matches = ((await response.json())?.artists || [])
        .filter((artist) => normaliseCompare(artist.name) === normaliseCompare(artistName))
        .filter((artist) => artist.type && artist.id)
        .sort((a, b) => Number(b.score || 0) - Number(a.score || 0));
      const match = matches[0];
      if (!match) return { artistId: "", detail: null };
      await new Promise((resolve) => window.setTimeout(resolve, 1100));
      return { artistId: match.id, detail: await fetchArtistDetail(match.id) };
    }
    if (attempt < 2 && (response.status === 503 || response.status === 429)) {
      await new Promise((resolve) => window.setTimeout(resolve, 1200));
      continue;
    }
    break;
  }
  return { artistId: "", detail: null };
}



const ARTIST_IMAGE_CACHE_PREFIX = "bom_artist_image_v17:";
const ARTIST_IMAGE_CACHE_MAX_AGE_MS = 1000 * 60 * 60 * 24 * 14;
const artistImageMemoryCache = new Map();
const ARTIST_HERO_BUCKET = "artist-hero-images";

function getArtistHeroKey(artistName) {
  return String(artistName || "")
    .normalize("NFKC")
    .trim()
    .toLocaleLowerCase()
    .replace(/\s+/g, " ");
}

function getArtistHeroPublicUrl(storagePath, updatedAt = "") {
  if (!storagePath) return "";
  const { data } = supabaseClient.storage.from(ARTIST_HERO_BUCKET).getPublicUrl(storagePath);
  const url = data?.publicUrl || "";
  if (!url || !updatedAt) return url;
  const version = Date.parse(updatedAt);
  return Number.isFinite(version) ? `${url}?v=${version}` : url;
}

async function loadManualArtistHero(artistName) {
  const artistKey = getArtistHeroKey(artistName);
  if (!artistKey) return null;
  const { data, error } = await supabaseClient
    .from("artist_hero_overrides")
    .select("artist_key, artist_name, musicbrainz_artist_id, storage_path, mime_type, width, height, image_credit, image_source_url, image_license_name, image_license_url, image_modification_note, updated_at")
    .eq("artist_key", artistKey)
    .maybeSingle();
  if (error) {
    // Keep the staged UI usable while the accompanying migration is pending.
    // Unexpected read failures still surface for diagnosis.
    if (!["PGRST205", "42P01"].includes(error.code)) {
      console.warn("Artist hero override could not load", error);
    }
    return null;
  }
  if (!data?.storage_path) return null;
  const width = Number(data.width || 0);
  const height = Number(data.height || 0);
  const { heroFit, heroPosition } = window.BOMArtistHeroPolicy.fitForDimensions(width, height);
  return {
    ...data,
    url: getArtistHeroPublicUrl(data.storage_path, data.updated_at),
    provider: "BOM artist hero",
    identitySource: "Admin-selected artist photograph",
    imageIdentity: data.storage_path,
    width,
    height,
    originalWidth: width,
    originalHeight: height,
    heroFit,
    heroPosition,
    isManual: true
  };
}

function clearAutomaticArtistImageCache(artistName, artistId = "") {
  [getArtistImageCacheKey(artistName, artistId), getArtistImageCacheKey(artistName, "")].forEach((key) => {
    artistImageMemoryCache.delete(key);
    try { sessionStorage.removeItem(key); } catch (_error) {}
  });
}

async function readArtistHeroDimensions(file) {
  if (typeof createImageBitmap === "function") {
    const bitmap = await createImageBitmap(file);
    const dimensions = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return dimensions;
  }
  return await new Promise((resolve, reject) => {
    const image = new Image();
    const url = URL.createObjectURL(file);
    image.onload = () => { URL.revokeObjectURL(url); resolve({ width: image.naturalWidth, height: image.naturalHeight }); };
    image.onerror = () => { URL.revokeObjectURL(url); reject(new Error("The selected image could not be read.")); };
    image.src = url;
  });
}

function validateArtistHeroFile(file) {
  return window.BOMArtistHeroPolicy.validateFile(file);
}

function isMusicalArtistContext(value) {
  return /\b(singer|songwriter|musician|rapper|composer|record producer|musical artist|music group|rock band|pop band|band|duo|trio|quartet|vocalist|instrumentalist)\b/i.test(String(value || ""));
}

function isSuitableArtistImageFilename(value) {
  return !/(album|single|ep[._ -]?cover|record[._ -]?cover|sleeve|logo|wordmark|composite|collage|montage|poster|advert|ticket|prop|mini.?disc|ostinato|chord|sheet.?music|scenery|landscape|desert|satellite|building|meter|tree|microphones?|instruments?|statue|sculpture|mural|museum|memorabilia|waxwork|graffiti|costume|magazine|book|publication|newspaper)/i.test(String(value || ""));
}

function isSuitableArtistImageMetadata(value) {
  return !/(montage|composite|collage|album cover|record sleeve|logo|wordmark|museum exhibits|statues|sculptures|waxworks|memorabilia|magazines|books|publications|newspapers)/i.test(String(value || ""));
}

function isArtistGroupContext(value) {
  return /\b(group|band|duo|trio|quartet|ensemble|orchestra)\b/i.test(String(value || ""));
}

function buildCommonsArtistImage(filename, info, identity) {
  if (!filename || !info || !isSuitableArtistImageFilename(filename)) return null;
  const description = String(info?.extmetadata?.ImageDescription?.value || "").replace(/<[^>]*>/g, " ");
  const categories = String(info?.extmetadata?.Categories?.value || "");
  if (!isSuitableArtistImageMetadata(`${description} ${categories}`)) return null;
  const originalWidth = Number(info?.width || 0);
  const originalHeight = Number(info?.height || 0);
  const useThumbnail = originalWidth > 1200 && info?.thumburl;
  const imageUrl = (useThumbnail ? info.thumburl : info?.url) || "";
  if (!imageUrl || !/^https:\/\/(?:upload|thumb)\.wikimedia\.org\//i.test(imageUrl)) return null;
  const width = useThumbnail ? Number(info.thumbwidth || 1200) : originalWidth;
  const height = useThumbnail ? Number(info.thumbheight || 0) : originalHeight;
  return {
    url: imageUrl,
    provider: "Wikimedia Commons",
    identitySource: identity.source,
    identityUrl: identity.url,
    imageIdentity: filename,
    width,
    height,
    originalWidth,
    originalHeight,
    description,
    categories
  };
}

function scoreArtistHeroCandidate(image, artistName, isGroup, primary = false) {
  if (!image?.url || !image.width || !image.height) return -Infinity;
  const ratio = image.width / image.height;
  const text = `${image.imageIdentity || ""} ${image.description || ""} ${image.categories || ""}`;
  const artistKey = normaliseCompare(artistName);
  const filenameKey = normaliseCompare(String(image.imageIdentity || "").replace(/\.[a-z0-9]+$/i, ""));
  let score = primary ? 12 : 0;
  score += Math.min(28, Math.round(image.originalWidth / 180));
  if (ratio >= 1.45 && ratio <= 2.5) score += 38;
  else if (ratio >= 1.2 && ratio < 1.45) score += 18;
  else if (ratio > 3.2) score -= 35;
  if (filenameKey.includes(artistKey)) score += 28;

  const groupCue = /\b(group photo|group portrait|group shot|band photo|band portrait|band members|members of|the band|full band|musical group|left to right|performing together)\b|\bL-R\b/i.test(text);
  const peopleCue = /\b(portrait|performing|performance|musicians?|singers?|band|group|members?)\b/i.test(text);
  const soloCue = /\b(solo|lead singer|frontman|frontwoman|vocalist|guitarist|drummer|bassist)\b/i.test(text);
  const distantCue = /\b(crowd|audience|stadium|festival grounds?|wide shot|panorama|aerial|from a distance|distant|stage view)\b/i.test(text);
  if (isGroup) {
    if (groupCue) score += 70;
    else if (peopleCue) score += 20;
    if (soloCue && !groupCue) score -= 42;
    if (ratio < 1.05) score -= 40;
  } else {
    if (/\b(portrait|headshot|close-up)\b/i.test(text)) score += 55;
    else if (peopleCue) score += 25;
  }
  if (distantCue) score -= 65;
  return score;
}

function isStrongPrimaryArtistHero(image, isGroup) {
  if (!image?.width || !image?.height || image.width < 800) return false;
  const ratio = image.width / image.height;
  const text = `${image.imageIdentity || ""} ${image.description || ""} ${image.categories || ""}`;
  if (ratio < 1.3 || ratio > 2.6) return false;
  if (/\b(crowd|audience|stadium|festival grounds?|wide shot|panorama|aerial|from a distance|distant|stage view)\b/i.test(text)) return false;
  if (!isGroup) return /\b(portrait|performing|performance|singer|musician)\b/i.test(text);
  return /\b(group|band|members?|left to right|bow|lineup|performing together)\b|\bL-R\b/i.test(text);
}

function selectBestArtistHero(candidates, artistName, isGroup) {
  const ranked = candidates
    .filter(Boolean)
    .map((candidate) => ({
      ...candidate,
      selectionScore: scoreArtistHeroCandidate(candidate, artistName, isGroup, Boolean(candidate.isPrimary))
    }))
    .filter((candidate) => Number.isFinite(candidate.selectionScore))
    .sort((a, b) => b.selectionScore - a.selectionScore || b.originalWidth - a.originalWidth);
  const selected = ranked[0] || null;
  if (!selected) return null;
  const ratio = selected.width / Math.max(selected.height, 1);
  selected.heroFit = ratio >= 1.25 && ratio <= 2.6 && !/\b(close-up|headshot)\b/i.test(`${selected.imageIdentity} ${selected.description}`)
    ? "cover"
    : "contain";
  selected.heroPosition = selected.heroFit === "cover" ? "center 32%" : "center";
  return selected;
}

function getArtistImageCacheKey(artistName, artistId = "") {
  return `${ARTIST_IMAGE_CACHE_PREFIX}${artistId || normaliseCompare(artistName)}`;
}

function readArtistImageCache(artistName, artistId = "") {
  const key = getArtistImageCacheKey(artistName, artistId);
  if (artistImageMemoryCache.has(key)) return artistImageMemoryCache.get(key);
  try {
    const cached = JSON.parse(sessionStorage.getItem(key) || "null");
    if (cached && Date.now() - Number(cached.cachedAt || 0) < ARTIST_IMAGE_CACHE_MAX_AGE_MS) {
      artistImageMemoryCache.set(key, cached.value);
      return cached.value;
    }
  } catch (_error) {}
  return null;
}

function writeArtistImageCache(artistName, artistId, value) {
  const key = getArtistImageCacheKey(artistName, artistId);
  artistImageMemoryCache.set(key, value);
  try {
    sessionStorage.setItem(key, JSON.stringify({ cachedAt: Date.now(), value }));
  } catch (_error) {}
  return value;
}

function getMusicBrainzRelation(artistDetail, type) {
  return (artistDetail?.relations || []).find((relation) => relation.type === type && !relation.ended && relation.url?.resource) || null;
}

function getCommonsFilename(value) {
  const clean = decodeURIComponent(String(value || "").split("?")[0]);
  const match = clean.match(/(?:File:|\/wiki\/File:)(.+)$/i);
  return match ? match[1].replace(/_/g, " ") : "";
}

async function fetchArtistImageJson(url, options = {}, attempts = 3) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const response = await fetch(url, options);
    if (response.ok) return await response.json();
    if (attempt < attempts - 1 && (response.status === 429 || response.status === 503)) {
      await new Promise((resolve) => window.setTimeout(resolve, 1000 * (attempt + 1)));
      continue;
    }
    return null;
  }
  return null;
}

async function fetchCommonsArtistImage(filename, identity) {
  if (!filename || !isSuitableArtistImageFilename(filename)) return null;
  const endpoint = new URL("https://commons.wikimedia.org/w/api.php");
  endpoint.search = new URLSearchParams({ action: "query", format: "json", origin: "*", prop: "imageinfo", iiprop: "url|size|mime|extmetadata", iiurlwidth: "1200", titles: `File:${filename}` }).toString();
  const data = await fetchArtistImageJson(endpoint.toString());
  if (!data) return null;
  const pages = Object.values(data?.query?.pages || {});
  const info = pages[0]?.imageinfo?.[0];
  return buildCommonsArtistImage(filename, info, identity);
}

async function fetchCommonsCategoryArtistImages(category, artistName, identity, isGroup) {
  if (!category || !artistName) return [];
  const endpoint = new URL("https://commons.wikimedia.org/w/api.php");
  endpoint.search = new URLSearchParams({ action: "query", format: "json", origin: "*", generator: "categorymembers", gcmtitle: `Category:${category}`, gcmtype: "file", gcmlimit: "50", prop: "imageinfo", iiprop: "url|size|mime|extmetadata", iiurlwidth: "1200" }).toString();
  const data = await fetchArtistImageJson(endpoint.toString());
  if (!data) return [];
  const artistKey = normaliseCompare(artistName);
  const candidates = Object.values(data?.query?.pages || {})
    .map((page) => ({ filename: String(page.title || "").replace(/^File:/i, ""), info: page.imageinfo?.[0] }))
    .filter((item) => item.info?.mime === "image/jpeg" && item.info.width >= 800 && item.info.height >= 300)
    .filter((item) => isSuitableArtistImageFilename(item.filename))
    .filter((item) => isSuitableArtistImageMetadata(`${item.info.extmetadata?.ImageDescription?.value || ""} ${item.info.extmetadata?.Categories?.value || ""}`))
    .map((item) => {
      const fileKey = normaliseCompare(item.filename.replace(/\.[a-z0-9]+$/i, ""));
      const categories = String(item.info.extmetadata?.Categories?.value || "");
      let score = categories.toLowerCase().split("|").some((value) => normaliseCompare(value) === artistKey) ? 60 : 0;
      if (fileKey === artistKey) score += 200;
      else if (fileKey.includes(artistKey)) score += 100;
      const description = String(item.info.extmetadata?.ImageDescription?.value || "");
      const depictsPeople = /\b(live|concert|perform|band|group|members?|portrait|singer|musician|vocalist|guitarist|drummer|bassist)\b/i.test(`${item.filename} ${description}`);
      if (depictsPeople) score += 20;
      score += Math.min(20, Math.round(item.info.width / 500));
      const image = buildCommonsArtistImage(item.filename, item.info, identity);
      return { ...item, image, score, depictsPeople, namesArtist: fileKey.includes(artistKey) };
    })
    .filter((item) => item.image && item.score >= 60)
    .map((item) => ({
      ...item.image,
      shortlistScore: item.score,
      heroScore: scoreArtistHeroCandidate(item.image, artistName, isGroup)
    }))
    .sort((a, b) => b.heroScore - a.heroScore || b.shortlistScore - a.shortlistScore || b.originalWidth - a.originalWidth)
    .slice(0, 8);
  return candidates;
}

async function fetchCommonsSearchArtistImages(artistName, identity, isGroup) {
  if (!artistName) return [];
  const queries = isGroup
    ? [`\"${artistName}\" \"left to right\"`]
    : [`\"${artistName}\" portrait`];
  const responses = await Promise.all(queries.map(async (query) => {
    const endpoint = new URL("https://commons.wikimedia.org/w/api.php");
    endpoint.search = new URLSearchParams({
      action: "query",
      format: "json",
      origin: "*",
      generator: "search",
      gsrnamespace: "6",
      gsrlimit: "20",
      gsrsearch: query,
      prop: "imageinfo",
      iiprop: "url|size|mime|extmetadata",
      iiurlwidth: "1200"
    }).toString();
    return await fetchArtistImageJson(endpoint.toString());
  }));
  const artistKey = normaliseCompare(artistName);
  const pages = responses.flatMap((data) => Object.values(data?.query?.pages || {}));
  return pages
    .map((page) => ({ filename: String(page.title || "").replace(/^File:/i, ""), info: page.imageinfo?.[0] }))
    .filter((item) => item.info?.mime === "image/jpeg" && item.info.width >= 800 && item.info.height >= 300)
    .map((item) => {
      const image = buildCommonsArtistImage(item.filename, item.info, identity);
      if (!image) return null;
      const filenameKey = normaliseCompare(item.filename.replace(/\.[a-z0-9]+$/i, ""));
      const descriptionKey = normaliseCompare(image.description);
      const categoryKeys = String(image.categories || "").split("|").map(normaliseCompare);
      const identityConfirmed = categoryKeys.some((key) => key === artistKey || key.includes(artistKey))
        && (filenameKey.includes(artistKey) || descriptionKey.includes(artistKey));
      if (!identityConfirmed) return null;
      return { ...image, heroScore: scoreArtistHeroCandidate(image, artistName, isGroup) };
    })
    .filter(Boolean)
    .sort((a, b) => b.heroScore - a.heroScore || b.originalWidth - a.originalWidth)
    .slice(0, 8);
}

async function fetchVerifiedCommonsArtistCandidates(category, artistName, identity, isGroup) {
  const [categoryImages, searchImages] = await Promise.all([
    fetchCommonsCategoryArtistImages(category, artistName, identity, isGroup),
    fetchCommonsSearchArtistImages(artistName, identity, isGroup)
  ]);
  const unique = new Map();
  [...categoryImages, ...searchImages].forEach((image) => {
    if (image?.imageIdentity && !unique.has(image.imageIdentity)) unique.set(image.imageIdentity, image);
  });
  return [...unique.values()]
    .sort((a, b) => scoreArtistHeroCandidate(b, artistName, isGroup) - scoreArtistHeroCandidate(a, artistName, isGroup))
    .slice(0, 8);
}

async function fetchWikidataArtistImage(relation) {
  const entityId = relation?.url?.resource?.match(/\/(Q\d+)(?:$|[?#])/i)?.[1]?.toUpperCase();
  if (!entityId) return null;
  const data = await fetchArtistImageJson(`https://www.wikidata.org/wiki/Special:EntityData/${entityId}.json`);
  if (!data) return null;
  const entity = data?.entities?.[entityId];
  const description = entity?.descriptions?.en?.value || "";
  if (!isMusicalArtistContext(description)) return null;
  const isGroup = isArtistGroupContext(description);
  const filename = entity?.claims?.P18?.[0]?.mainsnak?.datavalue?.value || "";
  const identity = { source: "MusicBrainz-linked Wikidata", url: relation.url.resource };
  const primaryImage = filename ? await fetchCommonsArtistImage(filename, identity) : null;
  if (primaryImage) primaryImage.isPrimary = true;
  if (isStrongPrimaryArtistHero(primaryImage, isGroup)) return selectBestArtistHero([primaryImage], entity?.labels?.en?.value || "", isGroup);
  const category = entity?.claims?.P373?.[0]?.mainsnak?.datavalue?.value || "";
  const categoryImages = await fetchVerifiedCommonsArtistCandidates(category, entity?.labels?.en?.value || "", identity, isGroup);
  return selectBestArtistHero([primaryImage, ...categoryImages], entity?.labels?.en?.value || "", isGroup);
}

async function fetchWikidataArtistImageByMusicBrainzId(artistName, artistId) {
  if (!artistName || !artistId) return null;
  const search = new URL("https://www.wikidata.org/w/api.php");
  search.search = new URLSearchParams({ action: "wbsearchentities", format: "json", origin: "*", language: "en", type: "item", limit: "10", search: artistName }).toString();
  const searchData = await fetchArtistImageJson(search.toString());
  if (!searchData) return null;
  const entityIds = (searchData?.search || []).map((item) => item.id).filter(Boolean);
  if (!entityIds.length) return null;

  const entitiesUrl = new URL("https://www.wikidata.org/w/api.php");
  entitiesUrl.search = new URLSearchParams({ action: "wbgetentities", format: "json", origin: "*", languages: "en", props: "claims|descriptions|sitelinks", ids: entityIds.join("|") }).toString();
  const entitiesData = await fetchArtistImageJson(entitiesUrl.toString());
  if (!entitiesData) return null;
  const entities = Object.values(entitiesData?.entities || {});
  const entity = entities.find((item) =>
    (item?.claims?.P434 || []).some((claim) => String(claim?.mainsnak?.datavalue?.value || "") === String(artistId))
  );
  const description = entity?.descriptions?.en?.value || "";
  if (!entity?.id || !isMusicalArtistContext(description)) return null;
  const isGroup = isArtistGroupContext(description);
  const identity = { source: "Wikidata MusicBrainz ID match", url: `https://www.wikidata.org/wiki/${entity.id}` };
  const filename = entity?.claims?.P18?.[0]?.mainsnak?.datavalue?.value || "";
  const primaryImage = filename ? await fetchCommonsArtistImage(filename, identity) : null;
  if (primaryImage) primaryImage.isPrimary = true;
  if (isStrongPrimaryArtistHero(primaryImage, isGroup)) return selectBestArtistHero([primaryImage], artistName, isGroup);
  const category = entity?.claims?.P373?.[0]?.mainsnak?.datavalue?.value || "";
  const categoryImages = await fetchVerifiedCommonsArtistCandidates(category, artistName, identity, isGroup);
  return selectBestArtistHero([primaryImage, ...categoryImages], artistName, isGroup);
}

async function fetchValidatedWikipediaSearchImage(artistName) {
  const endpoint = new URL("https://en.wikipedia.org/w/api.php");
  endpoint.search = new URLSearchParams({ action: "query", format: "json", origin: "*", generator: "search", gsrsearch: `intitle:\"${artistName}\" (band OR musician OR singer)`, gsrlimit: "5", prop: "pageimages|description|pageprops", piprop: "name", redirects: "1" }).toString();
  const data = await fetchArtistImageJson(endpoint.toString());
  if (!data) return null;
  const candidates = Object.values(data?.query?.pages || {})
    .filter((page) => isMusicalArtistContext(page.description))
    .filter((page) => normaliseCompare(page.title).includes(normaliseCompare(artistName)))
    .sort((a, b) => Number(a.index || 99) - Number(b.index || 99));
  const page = candidates[0];
  const wikidataId = String(page?.pageprops?.wikibase_item || "");
  if (wikidataId) {
    const linkedImage = await fetchWikidataArtistImage({ url: { resource: `https://www.wikidata.org/wiki/${wikidataId}` } });
    if (linkedImage) return linkedImage;
  }
  if (!page?.pageimage) return null;
  return await fetchCommonsArtistImage(page.pageimage, { source: "Validated Wikipedia search", url: `https://en.wikipedia.org/?curid=${page.pageid}` });
}

async function fetchArtistImagePremium(artistName, artistId = "", artistDetail = null) {
  if (!artistName) return { url: "", provider: "BOM placeholder", identitySource: "No artist identity" };
  const cached = readArtistImageCache(artistName, artistId);
  if (cached) return cached;

  const directImageRelation = getMusicBrainzRelation(artistDetail, "image");
  const directFilename = getCommonsFilename(directImageRelation?.url?.resource);
  let lowResolutionDirectImage = null;
  if (directFilename) {
    try {
      const directImage = await fetchCommonsArtistImage(directFilename, { source: "MusicBrainz image relation", url: directImageRelation.url.resource });
      if (directImage) {
        directImage.isPrimary = true;
        lowResolutionDirectImage = directImage;
      }
    } catch (error) { console.warn("MusicBrainz artist image failed", error); }
  }

  const isGroup = isArtistGroupContext(`${artistDetail?.type || ""} ${artistDetail?.disambiguation || ""}`);

  const wikidataRelation = getMusicBrainzRelation(artistDetail, "wikidata");
  if (wikidataRelation) {
    try {
      const wikidataImage = await fetchWikidataArtistImage(wikidataRelation);
      const selected = selectBestArtistHero([lowResolutionDirectImage, wikidataImage], artistName, isGroup);
      if (selected) return writeArtistImageCache(artistName, artistId, selected);
    } catch (error) { console.warn("Wikidata artist image failed", error); }
  }

  if (artistId) {
    try {
      const wikidataIdImage = await fetchWikidataArtistImageByMusicBrainzId(artistName, artistId);
      const selected = selectBestArtistHero([lowResolutionDirectImage, wikidataIdImage], artistName, isGroup);
      if (selected) return writeArtistImageCache(artistName, artistId, selected);
    } catch (error) { console.warn("Wikidata MusicBrainz ID image failed", error); }
  }

  if (LASTFM_API_KEY) {
    try {
      const response = await fetch(`https://ws.audioscrobbler.com/2.0/?method=artist.getinfo&artist=${encodeURIComponent(artistName)}&api_key=${encodeURIComponent(LASTFM_API_KEY)}&format=json`);
      if (response.ok) {
        const data = await response.json();
        const best = [...(data?.artist?.image || [])].reverse().find((image) => image["#text"]);
        const url = String(best?.["#text"] || "").replace("lastfm.freetls.fastly.net", "lastfm-img2.akamaized.net");
        if (url && !/2a96cbd8b46e442fc41c2b86b821562f/i.test(url)) {
          return writeArtistImageCache(artistName, artistId, { url, provider: "Last.fm", identitySource: "Last.fm exact artist lookup", identityUrl: data?.artist?.url || "" });
        }
      }
    } catch (error) { console.warn("Last.fm artist image failed", error); }
  }

  try {
    const response = await fetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(artistName)}`);
    const data = await response.json();
    const match = (data?.data || []).find((artist) => normaliseCompare(artist.name) === normaliseCompare(artistName));
    const url = match?.picture_xl || match?.picture_big || match?.picture_medium || "";
    if (url) return writeArtistImageCache(artistName, artistId, { url, provider: "Deezer", identitySource: "Deezer exact artist match", identityUrl: match.link || "" });
  } catch (error) { console.warn("Deezer artist image failed", error); }

  try {
    const wikipediaImage = await fetchValidatedWikipediaSearchImage(artistName);
    if (wikipediaImage) return writeArtistImageCache(artistName, artistId, wikipediaImage);
  } catch (error) { console.warn("Wikipedia artist search failed", error); }

  if (lowResolutionDirectImage) return writeArtistImageCache(artistName, artistId, lowResolutionDirectImage);
  return {
    url: "",
    provider: "BOM placeholder",
    identitySource: artistDetail?.id
      ? `MusicBrainz identity ${artistDetail.id}; no validated photograph`
      : `MusicBrainz identity unavailable${artistId ? ` for ${artistId}` : ""}`
  };
}

async function cacheArtistImageToSupabase(artistName, remoteUrl) {
  if (!artistName || !remoteUrl || !currentUser) return remoteUrl;

  try {
    const safeName = artistName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");

    const filePath = `${safeName}.jpg`;

    const imageResponse = await fetch(remoteUrl);

if (!imageResponse.ok) {
  console.warn("Artist image could not be fetched, using fallback:", remoteUrl);
  return remoteUrl;
}


    const imageBlob = await imageResponse.blob();
	
	console.log("Uploading artist image to Supabase:", filePath, imageBlob.type, imageBlob.size);


    const { error: uploadError } = await supabaseClient.storage
      .from("artist-images")
      .upload(filePath, imageBlob, {
        cacheControl: "3600",
        upsert: true,
        contentType: imageBlob.type || "image/jpeg"
      });

    if (uploadError) {
      console.error("Artist image upload failed", uploadError);
      return remoteUrl;
    }

    const { data } = supabaseClient.storage
      .from("artist-images")
      .getPublicUrl(filePath);

    return data?.publicUrl || remoteUrl;

  } catch (err) {
    console.error("Artist image cache failed", err?.message || err, err);
    return remoteUrl;
  }
}



const ALBUM_DETAIL_STORAGE_PREFIX =
  "bom_album_detail_v1_";

const ALBUM_DETAIL_CACHE_MAX_AGE_MS =
  1000 * 60 * 60 * 24 * 30;

function getStoredAlbumDetail(externalId) {
  if (!externalId) return null;

  try {
    const stored = JSON.parse(
      localStorage.getItem(
        ALBUM_DETAIL_STORAGE_PREFIX +
        externalId
      ) || "null"
    );

    if (!stored?.detail || !stored?.savedAt) {
      return null;
    }

    const age =
      Date.now() -
      Number(stored.savedAt);

    if (
      !Number.isFinite(age) ||
      age > ALBUM_DETAIL_CACHE_MAX_AGE_MS
    ) {
      localStorage.removeItem(
        ALBUM_DETAIL_STORAGE_PREFIX +
        externalId
      );

      return null;
    }

    return stored.detail;
  } catch {
    return null;
  }
}

function storeAlbumDetail(
  externalId,
  detail
) {
  if (!externalId || !detail) return;

  try {
    localStorage.setItem(
      ALBUM_DETAIL_STORAGE_PREFIX +
      externalId,
      JSON.stringify({
        savedAt: Date.now(),
        detail
      })
    );
  } catch (error) {
    console.warn(
      "Album track cache could not be stored:",
      error
    );
  }
}

async function fetchAlbumDetail(externalId) {
  const storedDetail =
    getStoredAlbumDetail(externalId);

  if (storedDetail) {
    albumTrackCache[externalId] =
      storedDetail;

    return storedDetail;
  }

  if (albumTrackDetailPromises.has(externalId)) return albumTrackDetailPromises.get(externalId);

  const request = (async () => {
    const detail = await loadRemoteAlbumMetadata(externalId);
    albumTrackCache[externalId] = detail;
    storeAlbumDetail(externalId, detail);
    return detail;
  })();

  albumTrackDetailPromises.set(externalId, request);

  try {
    return await request;
  } finally {
    if (albumTrackDetailPromises.get(externalId) === request) albumTrackDetailPromises.delete(externalId);
  }
}

async function loadRemoteAlbumMetadata(externalId) {
  if (currentUser) {
    const result = await invokeMemberCatalogue({ action: "release_metadata", id: externalId }, { maxRetries: 1 });
    if (!result.ok) throw new Error("MusicBrainz tracks temporarily unavailable");
    return result.metadata;
  }
  const url =
    `https://musicbrainz.org/ws/2/release/${encodeURIComponent(externalId)}` +
    `?inc=recordings+artist-credits+release-groups&fmt=json`;

  let response = await fetchMusicBrainz(url);
  if (response.status === 429 || response.status === 503) {
    await new Promise((resolve) => window.setTimeout(resolve, 1100));
    response = await fetchMusicBrainz(url);
  }

  if (!response.ok) throw new Error(`Album detail request failed: ${response.status}`);

  return response.json();
}

async function fetchReleaseGroupCover(releaseGroupId) {

  if (!releaseGroupId) return "";

  const coverUrl = `https://coverartarchive.org/release-group/${releaseGroupId}/front-250`;

  try {

    const response = await fetch(coverUrl, { method: "HEAD" });

    return response.ok ? coverUrl : "";

  } catch {

    return "";

  }

}






function buildArtistBannerMarkup(artistName, bannerUrl) {
  const initial = artistName ? artistName.charAt(0).toUpperCase() : "?";

  return `
    <div class="artist-banner artist-banner-fallback">
      <div class="artist-banner-initial">${escapeHtml(initial)}</div>

      <div class="artist-banner-text">
        <div class="artist-banner-label">ARTIST</div>
        <div class="artist-banner-name">${escapeHtml(artistName)}</div>
      </div>
    </div>
  `;
}



function buildArtistTopTracksHtml(artistName) {

  const savedSongs = getSavedSongsByArtist(artistName);

  if (savedSongs.length === 0) {

    return `<p class="small">No saved top tracks for this artist yet.</p>`;

  }



  const rankedSongs = [...savedSongs].sort((a, b) => {

    const aAvg = getSongAverage(a.id);

    const bAvg = getSongAverage(b.id);

    const aScore = aAvg ? aAvg.avg * 100 + getCommunityRatingBandRank(aAvg.band) : 0;

    const bScore = bAvg ? bAvg.avg * 100 + getCommunityRatingBandRank(bAvg.band) : 0;

    return bScore - aScore;

  });



  return `

    <div class="artist-top-tracks">

      ${rankedSongs.slice(0, 8).map((song, index) => {

        const avgData = getSongAverage(song.id);

        const yourRating = getYourSongRating(song.id);

        return `

          <div class="artist-track-row" data-library-type="song" data-song-id="${song.id}">

            <div class="artist-track-number">${index + 1}</div>

            <div class="artist-track-main">

              <div class="artist-track-title">${escapeHtml(song.title)}</div>

              <div class="artist-track-meta">${song.album_id ? escapeHtml(getAlbumNameById(song.album_id)) : "Single / Unknown album"}</div>

            </div>

            <div class="artist-track-stats">

              <div>${avgData ? `⭐ ${avgData.avg.toFixed(1)} / 10` : "Awaiting more community ratings"}</div>

              <div>${yourRating !== null ? `You: ${yourRating}/10` : "Not rated"}</div>

            </div>

          </div>

        `;

      }).join("")}

    </div>

  `;

}



function buildArtistTopRatedAlbumsHtml(artistName) {

  const target = normaliseCompare(artistName);

  const rankedAlbums = allAlbums

    .filter((album) => normaliseCompare(album.artist) === target)

    .map((album) => {

      const avg = getAlbumAverage(album.id);

      return { ...album, avgScore: avg ? avg.avg : 0, ratingCountBand: avg?.band || "" };

    })

    .filter((album) => album.avgScore > 0)

    .sort((a, b) => {

      if (b.avgScore !== a.avgScore) return b.avgScore - a.avgScore;

      return getCommunityRatingBandRank(b.ratingCountBand) - getCommunityRatingBandRank(a.ratingCountBand);

    })

    .slice(0, 8);



  if (!rankedAlbums.length) return `<p class="small">Awaiting more community ratings for this artist's albums.</p>`;



  return buildHorizontalCarousel(

    rankedAlbums.map((album) => renderPosterCard(album, {

      type: "album",

      meta: `⭐ ${album.avgScore.toFixed(1)} / 10 (${formatCommunityRatingBand(album.ratingCountBand)})`,

      wrapperAttrs: `data-library-type="album" data-album-id="${album.id}"`

    })).join(""),

    "top-rated-albums-carousel"

  );

}

function buildArtistRankedTracks(savedSongs, artistData = null) {
  const sourceAlbums = artistData?.albums || (typeof allAlbums === "undefined" ? [] : allAlbums);
  const sourceSongs = artistData?.relatedSongs || (typeof allSongs === "undefined" ? savedSongs : allSongs);
  const sourceRatings = artistData?.songRatings || (typeof allSongRatings === "undefined" ? [] : allSongRatings);
  const getAverage = (song) => getSongAverage(song.id);
  const getPersonal = (song) => {
    if (!artistData || !currentUser) return artistData ? null : getYourSongRating(song.id);
    const canonicalId = getCanonicalSongId(song);
    const canonicalRow = canonicalId && sourceRatings.find((row) => row.user_id === currentUser.id && row.canonical_song_id === canonicalId);
    if (canonicalRow) return Number(canonicalRow.rating);
    const recordingId = getConfirmedMusicBrainzRecordingId(song);
    const occurrenceIds = new Set(sourceSongs
      .filter((candidate) => Number(candidate.id) === Number(song.id) ||
        (recordingId && getConfirmedMusicBrainzRecordingId(candidate) === recordingId))
      .map((candidate) => Number(candidate.id)));
    const row = sourceRatings.find((rating) => rating.user_id === currentUser.id && occurrenceIds.has(Number(rating.song_id)));
    return row ? Number(row.rating) : null;
  };
  const tracksByRatingIdentity = new Map();

  savedSongs.forEach((song) => {
    const average = getAverage(song);
    if (!average) return;
    const album = song.album_id ? sourceAlbums.find((item) => Number(item.id) === Number(song.album_id) && !item.is_deleted) : null;
    const identityKey = getSongRatingIdentity(song);
    const candidate = {
      songId: song.id,
      title: song.title || "Untitled track",
      albumId: album?.id || "",
      albumTitle: album?.title || getAlbumNameById(song.album_id) || "",
      albumYear: String(album?.original_release_date || album?.release_date || "").slice(0, 4),
      artworkUrl: album ? getAlbumArtworkUrl(album) : "",
      community: { average: Number(average.avg), countBand: average.band },
      personal: getPersonal(song),
      sourceSong: song
    };
    const existing = tracksByRatingIdentity.get(identityKey);
    if (!existing) {
      tracksByRatingIdentity.set(identityKey, candidate);
      return;
    }
    const preferred = getPreferredSongOccurrence([existing.sourceSong, song]);
    if (preferred === song) tracksByRatingIdentity.set(identityKey, candidate);
    tracksByRatingIdentity.get(identityKey).sourceSong = preferred;
  });

  tracksByRatingIdentity.forEach(track => { delete track.sourceSong; });

  const rankedTracks = [...tracksByRatingIdentity.values()]
    .sort((a, b) => b.community.average - a.community.average || getCommunityRatingBandRank(b.community.countBand) - getCommunityRatingBandRank(a.community.countBand) || a.albumYear.localeCompare(b.albumYear) || a.albumTitle.localeCompare(b.albumTitle) || a.title.localeCompare(b.title));

  let priorDisplayedScore = null;
  let priorRank = 0;
  rankedTracks.forEach((track, index) => {
    const displayedScore = track.community.average.toFixed(1);
    if (displayedScore !== priorDisplayedScore) priorRank = index + 1;
    track.rank = priorRank;
    priorDisplayedScore = displayedScore;
  });
  return rankedTracks;
}

function buildStageOneArtistModel({ artistName, artistDetail, artistItem, imageUrl, imageMeta = null, albums, savedSongs, artistData = null, catalogueLoadFailed = false }) {
  const albumRatings = artistData?.albumRatings || (typeof allAlbumRatings === "undefined" ? [] : allAlbumRatings);
  const getArtistAlbumAverage = (albumId) => getAlbumAverage(albumId);
  const getArtistPersonalAlbumRating = (albumId) => {
    if (!artistData) return getYourAlbumRating(albumId);
    if (!currentUser) return null;
    const row = albumRatings.find((rating) => rating.user_id === currentUser.id && Number(rating.album_id) === Number(albumId));
    return row ? Number(row.rating) : null;
  };
  const normalizedAlbums = albums.map((album, sourceIndex) => {
    const albumId = album.savedAlbumId || album.localAlbumId || "";
    const average = albumId ? getArtistAlbumAverage(albumId) : null;
    return {
      sourceIndex,
      albumId,
      title: album.title || "Untitled album",
      artworkUrl: album.coverUrl || "",
      releaseDate: album.releaseDate || "",
      releaseDatePrecision: album.release_date_precision || (albumId ? "stored" : "external"),
      artist: album.artist || artistName,
      releaseGroupId: album.releaseGroupId || album.release_group_id || "",
      canExclude: Boolean(isAdmin && !albumId && (album.releaseGroupId || album.release_group_id)),
      community: average ? { average: Number(average.avg), countBand: average.band } : null,
      personal: albumId ? getArtistPersonalAlbumRating(albumId) : null
    };
  });

  const rankedAlbums = normalizedAlbums
    .filter((album) => album.community)
    .sort((a, b) => b.community.average - a.community.average || getCommunityRatingBandRank(b.community.countBand) - getCommunityRatingBandRank(a.community.countBand) || String(a.releaseDate || "9999").localeCompare(String(b.releaseDate || "9999")) || a.title.localeCompare(b.title));

  const rankedTracks = buildArtistRankedTracks(savedSongs, artistData);

  const metadata = [];
  const area = artistDetail?.area?.name || artistDetail?.begin_area?.name || "";
  const country = artistDetail?.country || artistItem.country || "";
  const start = artistDetail?.["life-span"]?.begin || "";
  const end = artistDetail?.["life-span"]?.end || "";
  if (area) metadata.push(area);
  else if (country) metadata.push(country);
  if (start) metadata.push(`${end ? "Active" : "Formed"} ${start.slice(0, 4)}${end ? `–${end.slice(0, 4)}` : ""}`);
  if (artistDetail?.type && artistDetail.type !== "Other") metadata.push(artistDetail.type);

  return {
    name: artistName,
    metadataArtistId: artistDetail?.id && normaliseCompare(artistDetail.name || "") === normaliseCompare(artistName) ? artistDetail.id : "",
    imageUrl,
    imageMeta,
    metadata,
    description: artistDetail?.disambiguation || artistItem.disambiguation || "",
    albums: normalizedAlbums,
    catalogueStatus: catalogueLoadFailed && !normalizedAlbums.length ? "failed" : "ready",
    topTracks: rankedTracks,
    highestAlbum: rankedAlbums[0] || null,
    highestTrack: rankedTracks[0] || null,
    heroAdmin: { enabled: Boolean(isAdmin), hasManual: Boolean(imageMeta?.isManual) },
    backControlHtml: buildSelectedBackButton(),
    followControlHtml: (artistData ? artistData.followed : isArtistFollowed(artistName))
      ? '<button type="button" class="bom-v1-artist-follow is-following" data-bom-artist-follow="false" aria-pressed="true">Following ✓</button>'
      : '<button type="button" class="bom-v1-artist-follow" data-bom-artist-follow="true" aria-pressed="false">+ Follow artist</button>'
  };
}

// Metadata is optional; it never blocks an existing render or touches ratings.
function mountBehindTheMusic(kind, key) {
  if (window.BOM_METADATA_ENABLED !== true || !window.BOMBehindTheMusic) return;
  const session = capturePrivateSession();
  const item = selectedItem;
  window.BOMBehindTheMusic.mount(selectedItemDetail, {
    kind, key, admin: Boolean(isAdmin),
    isCurrent: () => isPrivateSessionCurrent(session) && selectedItem === item,
    invoke: (body) => supabaseClient.functions.invoke("behind-the-music", { body })
  });
}

async function renderStageOneArtist(model, sourceAlbums, isRenderCurrent = () => true) {
  if (!window.BOMArtistUI) await new Promise((resolve) => window.setTimeout(resolve, 0));
  if (!isRenderCurrent()) return false;
  if (!window.BOMArtistUI) throw new Error("Artist presentation did not load");
  selectedItemDetail.innerHTML = window.BOMArtistUI.render(model);
  selectedItemDetail.dataset.artistAlbums = JSON.stringify(sourceAlbums);
  window.BOMArtistUI.renderDiscography();
  window.BOMArtistUI.renderTracks();
  if (typeof mountBehindTheMusic === "function") mountBehindTheMusic("artist", model.metadataArtistId);
  performance.mark?.("bom-artist-useful-content");
  updateStickyPlayer(selectedItem);
  return true;
}

let artistRenderGeneration = 0;

function mergeArtistDiscographyAlbums({ remoteAlbums, savedAlbums, artistName, artistMusicBrainzId }) {
  const seenAlbumKeys = new Set();
  const matchedSavedAlbumIds = new Set();

  const displayAlbums = remoteAlbums.map((remoteAlbum) => {
    const albumKey = normaliseAlbumTitleKey(remoteAlbum.title || "");
    const savedAlbum = savedAlbums.find((album) => albumIdentityMatches(album, remoteAlbum)) || null;

    seenAlbumKeys.add(albumKey);
    if (savedAlbum?.id) matchedSavedAlbumIds.add(Number(savedAlbum.id));

    return {
      ...remoteAlbum,
      title: savedAlbum?.title || remoteAlbum.title,
      artist: remoteAlbum.artist || savedAlbum?.artist || artistName,
      coverUrl: getAlbumArtworkUrl(savedAlbum) || remoteAlbum.coverUrl || "",
      releaseDate: savedAlbum?.original_release_date || savedAlbum?.release_date ||
        savedAlbum?.releaseDate || remoteAlbum.releaseDate || "",
      savedAlbumId: savedAlbum?.id || "",
      localAlbumId: savedAlbum?.id || ""
    };
  });

  savedAlbums.forEach((savedAlbum) => {
    const albumKey = normaliseAlbumTitleKey(savedAlbum.title || "");
    if (matchedSavedAlbumIds.has(Number(savedAlbum.id)) || !albumKey || seenAlbumKeys.has(albumKey)) return;

    displayAlbums.push({
      type: "album",
      title: savedAlbum.title || "Untitled",
      artist: savedAlbum.artist || artistName,
      externalId: savedAlbum.external_id || "",
      releaseGroupId: savedAlbum.release_group_id || savedAlbum.releaseGroupId || "",
      artistId: artistMusicBrainzId || savedAlbum.artist_id || "",
      releaseDate: savedAlbum.original_release_date || savedAlbum.release_date || savedAlbum.releaseDate || "",
      coverUrl: getAlbumArtworkUrl(savedAlbum),
      savedAlbumId: savedAlbum.id,
      localAlbumId: savedAlbum.id
    });
  });

  return displayAlbums;
}

function buildArtistAlbumSelection(artistAlbum, fallbackArtist = "") {
  const catalogueAlbumId = Number(artistAlbum?.savedAlbumId || artistAlbum?.localAlbumId || 0);
  const savedAlbumId = Number.isSafeInteger(catalogueAlbumId) && catalogueAlbumId > 0 ? catalogueAlbumId : "";
  return {
    type: "album",
    title: artistAlbum?.title || "",
    artist: artistAlbum?.artist || fallbackArtist,
    externalId: artistAlbum?.externalId || "",
    releaseGroupId: artistAlbum?.releaseGroupId || artistAlbum?.id || "",
    artistId: artistAlbum?.artistId || "",
    releaseDate: artistAlbum?.releaseDate || artistAlbum?.date || "",
    coverUrl: artistAlbum?.coverUrl || "",
    savedAlbumId,
    albumId: savedAlbumId
  };
}

async function renderArtistDetail(
  artistItem,
  artistData = null,
  {
    sessionSnapshot = capturePrivateSession(),
    parentRenderGeneration = renderSelectedItem.generation || 0
  } = {}
) {

  if (!artistItem) return;

  const renderGeneration = ++artistRenderGeneration;
  const isRenderCurrent = () =>
    isPrivateSessionCurrent(sessionSnapshot) &&
    renderGeneration === artistRenderGeneration &&
    parentRenderGeneration === (renderSelectedItem.generation || 0) &&
    selectedItem === artistItem;

  if (!isRenderCurrent()) return false;

  const artistName =
    artistItem.name ||
    artistItem.artist ||
    "Unknown artist";

  if (isStageOnePresentation()) {
    if (!window.BOMArtistUI) await new Promise((resolve) => window.setTimeout(resolve, 0));
    if (!isRenderCurrent()) return false;
    if (window.BOMArtistUI) selectedItemDetail.innerHTML = window.BOMArtistUI.renderLoading(artistName, buildSelectedBackButton());
  }

  const savedAlbums = artistData?.albums ||
    getSavedAlbumsByArtist(artistName);

  const savedSongs = artistData?.artistSongs ||
    getSavedSongsByArtist(artistName);

  // The useful BOM catalogue is already local. Show it before any optional
  // MusicBrainz or artwork enrichment so remote latency cannot blank the page.
  if (isStageOnePresentation()) {
    const localAlbums = savedAlbums.map((album) => ({
      type: "album",
      title: album.title || "Untitled",
      artist: album.artist || artistName,
      externalId: album.external_id || "",
      releaseGroupId: album.musicbrainz_release_group_id || album.release_group_id || "",
      artistId: album.musicbrainz_artist_id || album.artist_id || "",
      releaseDate: album.original_release_date || album.release_date || "",
      release_date_precision: album.release_date_precision || "stored",
      coverUrl: getAlbumArtworkUrl(album),
      savedAlbumId: album.id,
      localAlbumId: album.id
    })).sort((a, b) => String(a.releaseDate || "9999-99-99").localeCompare(String(b.releaseDate || "9999-99-99")) || String(a.title).localeCompare(String(b.title)));
    const rendered = await renderStageOneArtist(buildStageOneArtistModel({
      artistName,
      artistDetail: null,
      artistItem,
      imageUrl: "",
      albums: localAlbums,
      savedSongs,
      artistData
    }), localAlbums, isRenderCurrent);
    if (!rendered || !isRenderCurrent()) return false;
  }

  const preferredArtistMusicBrainzId =
    artistItem.externalId ||
    artistItem.artistId ||
    artistData?.artistId ||
    getSelectedArtistIdFallback(artistName) ||
    await resolveArtistIdByName(artistName);
  if (!isRenderCurrent()) return false;

  const manualArtistHero = await loadManualArtistHero(artistName);
  if (!isRenderCurrent()) return false;

  // Resolve the image identity before the discography makes further
  // MusicBrainz requests. This keeps URL relationships off the rate-limit tail.
  if (preferredArtistMusicBrainzId && !manualArtistHero) await new Promise((resolve) => window.setTimeout(resolve, 1100));
  if (!isRenderCurrent()) return false;
  let imageIdentity = manualArtistHero
    ? { artistId: preferredArtistMusicBrainzId, detail: preferredArtistMusicBrainzId ? await fetchArtistDetail(preferredArtistMusicBrainzId) : null }
    : await resolveArtistIdentityForImage(artistName, preferredArtistMusicBrainzId);
  if (!isRenderCurrent()) return false;

  const completeDiscography =
    await fetchMostCompleteArtistDiscography({
      artistName,
      preferredArtistId:
        preferredArtistMusicBrainzId,
      savedAlbumCount:
        savedAlbums.length,
      expectedReleaseCount:
        Number(
          artistItem.releaseCount ||
          artistItem["release-count"] ||
          0
        )
    });
  if (!isRenderCurrent()) return false;

  const artistMusicBrainzId =
    completeDiscography.artistId ||
    preferredArtistMusicBrainzId;

  // The discography lookup can recover an identity after an earlier transient
  // MusicBrainz search failure. Reuse that verified ID before accepting the
  // placeholder so direct Artist links remain resilient without guessing.
  if (!manualArtistHero && !imageIdentity.detail && artistMusicBrainzId) {
    await new Promise((resolve) => window.setTimeout(resolve, 1100));
    if (!isRenderCurrent()) return false;
    imageIdentity = await resolveArtistIdentityForImage(artistName, artistMusicBrainzId);
    if (!isRenderCurrent()) return false;
  }

  const remoteAlbums =
    (completeDiscography.albums || []).filter((album) =>
      !(artistData?.excludedReleaseGroupIds || excludedReleaseGroupIds).has(String(album.releaseGroupId || album.release_group_id || album.id || "").toLowerCase())
    );

  /*
    Build the displayed discography from MusicBrainz first,
    then attach any matching locally saved BoM album.

    Previously this page only mapped savedAlbums, so an artist
    with one album saved in BoM displayed only that one album,
    even when MusicBrainz returned their full discography.
  */
  const displayAlbums = mergeArtistDiscographyAlbums({
    remoteAlbums, savedAlbums, artistName, artistMusicBrainzId
  });

  displayAlbums.sort((a, b) => {
    const dateComparison =
      String(a.releaseDate || "9999-99-99")
        .localeCompare(
          String(b.releaseDate || "9999-99-99")
        );

    if (dateComparison !== 0) {
      return dateComparison;
    }

    return String(a.title || "")
      .localeCompare(String(b.title || ""));
  });

  const artistDetail = imageIdentity.detail;
  const artistImageResult = await window.BOMArtistHeroPolicy.select(
    manualArtistHero,
    () => fetchArtistImagePremium(artistName, imageIdentity.artistId || artistMusicBrainzId, artistDetail)
  );
  if (!isRenderCurrent()) return false;
  const premiumArtistImage = artistImageResult?.url || "";

  const cachedArtistImage = "";

  const bannerUrl =
    cachedArtistImage ||
    premiumArtistImage ||
    displayAlbums.find(
      (album) => album.coverUrl
    )?.coverUrl ||
    "";

  const artistType =
    artistDetail?.type || "Artist";

  const artistCountry =
    artistDetail?.country ||
    artistItem.country ||
    "Unknown";

  const artistArea =
    artistDetail?.area?.name ||
    artistDetail?.begin_area?.name ||
    "";

  const disambiguation =
    artistDetail?.disambiguation ||
    artistItem.disambiguation ||
    "";

  const sortName =
    artistDetail?.["sort-name"] ||
    artistItem.sortName ||
    "";

  const lifeStart =
    artistDetail?.["life-span"]?.begin || "";

  const lifeEnd =
    artistDetail?.["life-span"]?.end || "";

  const tags =
    (artistDetail?.tags || [])
      .slice(0, 6)
      .map((tag) => tag.name)
      .filter(Boolean);

  if (!isRenderCurrent()) return false;

  if (isStageOnePresentation()) {
    const rendered = await renderStageOneArtist(buildStageOneArtistModel({
      artistName,
      artistDetail,
      artistItem,
      // Stage 2B never promotes album artwork or generated avatars into the
      // artist-photo position. The presentation supplies its own quiet fallback.
      imageUrl: /(api\.dicebear\.com|2a96cbd8b46e442fc41c2b86b821562f)/i.test(premiumArtistImage || "")
        ? ""
        : premiumArtistImage,
      imageMeta: artistImageResult,
      albums: displayAlbums,
      savedSongs,
      artistData,
      catalogueLoadFailed: completeDiscography.catalogueLoadFailed
    }), displayAlbums, isRenderCurrent);
    return rendered && isRenderCurrent();
  }

  selectedItemDetail.innerHTML = `
    ${buildArtistBannerMarkup(
      artistName,
      bannerUrl
    )}

    <div class="detail-panel">
      <div class="detail-hero">
        <div>
          ${
            bannerUrl
              ? `
                <img
                  src="${escapeHtml(bannerUrl)}"
                  alt="${escapeHtml(artistName)} banner"
                  class="artist-banner-image"
                  loading="lazy"
                  onerror="this.style.display='none';"
                >
              `
              : `
                <div class="media-cover-placeholder-large">
                  ${escapeHtml(artistName)}
                </div>
              `
          }
        </div>

        <div class="detail-info-panel">
          <div class="media-title">
            ${escapeHtml(artistName)}
          </div>

          <div class="media-subtitle">
            ${escapeHtml(artistType)}
          </div>

          ${renderFollowControls(artistName)}

          <button
            class="artist-info-toggle"
            onclick="toggleArtistInfo()"
          >
            More info
          </button>

          <div
            id="artistInfoPanel"
            class="detail-meta-grid artist-info-panel collapsed"
          >
            <div class="detail-meta-label">
              Country
            </div>

            <div class="detail-meta-value">
              ${escapeHtml(artistCountry)}
            </div>

            <div class="detail-meta-label">
              Area
            </div>

            <div class="detail-meta-value">
              ${
                artistArea
                  ? escapeHtml(artistArea)
                  : "Unknown"
              }
            </div>

            <div class="detail-meta-label">
              Also known as
            </div>

            <div class="detail-meta-value">
              ${
                sortName
                  ? escapeHtml(sortName)
                  : "—"
              }
            </div>

            <div class="detail-meta-label">
              Active since
            </div>

            <div class="detail-meta-value">
              ${
                lifeStart
                  ? escapeHtml(lifeStart)
                  : "Unknown"
              }
            </div>

            <div class="detail-meta-label">
              Ended
            </div>

            <div class="detail-meta-value">
              ${
                lifeEnd
                  ? escapeHtml(lifeEnd)
                  : "Still active / Unknown"
              }
            </div>

            <div class="detail-meta-label">
              Studio albums shown
            </div>

            <div class="detail-meta-value">
              ${displayAlbums.length}
            </div>

            <div class="detail-meta-label">
              Saved tracks
            </div>

            <div class="detail-meta-value">
              ${savedSongs.length}
            </div>
          </div>

          ${
            disambiguation
              ? `
                <div class="artist-bio-box">
                  ${escapeHtml(disambiguation)}
                </div>
              `
              : ""
          }

          ${
            tags.length
              ? `
                <div class="artist-tags">
                  ${tags
                    .map(
                      (tag) => `
                        <span class="artist-tag">
                          ${escapeHtml(tag)}
                        </span>
                      `
                    )
                    .join("")}
                </div>
              `
              : ""
          }
        </div>
      </div>

      <div class="section-divider">
        Top tracks
      </div>

      ${buildArtistTopTracksHtml(artistName)}

      <div class="section-divider">
        Most rated albums by
        ${escapeHtml(artistName)}
      </div>

      ${buildArtistTopRatedAlbumsHtml(
        artistName
      )}

      <div class="section-divider">
        Studio albums - chronological discography
      </div>

      ${
        displayAlbums.length
          ? `
            <div class="artist-albums-grid">
              ${displayAlbums
                .map((album, index) => {
                  const cardAttributes =
                    album.savedAlbumId
                      ? `
                        data-library-type="album"
                        data-album-id="${escapeHtml(
                          album.savedAlbumId
                        )}"
                      `
                      : `
                        data-artist-album-index="${index}"
                      `;

                  return `
                    <div
                      class="poster-card artist-album-card"
                      ${cardAttributes}
                    >
                      ${getPosterCoverMarkup(
                        album.coverUrl,
                        `${album.title} cover`
                      )}

                      <div class="poster-body">
                        <div class="poster-title">
                          ${escapeHtml(album.title)}
                        </div>

                        <div class="poster-subtitle">
                          ${escapeHtml(
                            album.artist || artistName
                          )}
                        </div>

                        ${
                          album.releaseDate
                            ? `
                              <div class="poster-meta">
                                ${escapeHtml(
                                  album.releaseDate
                                )}
                              </div>
                            `
                            : ""
                        }
                      </div>
                    </div>
                  `;
                })
                .join("")}
            </div>
          `
          : `
            <p class="small">
              No studio album data found.
            </p>
          `
      }
    </div>
  `;

  /*
    The click handler uses this array for albums that have not
    yet been saved locally, so it must match the displayed order.
  */
  selectedItemDetail.dataset.artistAlbums =
    JSON.stringify(displayAlbums);
}



function isStageOnePresentation() {
  return new URLSearchParams(window.location.search).get("ui") !== "legacy";
}

function buildCompactTrackRatingControl(songId, currentValue) {
  if (!songId) return "";
  const hasRating = currentValue !== null && Number.isFinite(Number(currentValue));
  const targetId = `track-rating-${songId}`;
  return `<details class="bom-v1-track-rating-control">
    <summary class="bom-v1-track-rating-trigger" aria-label="${hasRating ? `Change rating, currently ${Number(currentValue)} out of 10` : "Rate this track"}">${hasRating ? `${Number(currentValue)} / 10` : "Rate +"}</summary>
    <div class="bom-v1-track-rating-popover" role="group" aria-label="Rate this track from 1 to 10">
      ${Array.from({ length: 10 }, (_, index) => {
        const rating = index + 1;
        return `<button type="button" class="bom-v1-track-rating-choice${rating === Number(currentValue) ? " is-selected" : ""}" data-target-input="${targetId}" data-rating="${rating}" aria-label="Rate ${rating} out of 10" onclick="handleStarOptionClick(event, this); return false;">${rating}</button>`;
      }).join("")}
      ${hasRating ? `<button type="button" class="bom-v1-track-rating-clear delete-track-rating-btn" data-clear-track-rating="${songId}">Clear</button>` : ""}
    </div>
  </details><input type="hidden" id="${targetId}" value="${hasRating ? Number(currentValue) : ""}">`;
}

function buildCompactCanonicalRatingControl(canonicalSongId, currentValue) {
  if (!canonicalSongId) return "";
  const hasRating = currentValue !== null && Number.isFinite(Number(currentValue));
  const targetId = `canonical-rating-${canonicalSongId}`;
  return `<details class="bom-v1-track-rating-control">
    <summary class="bom-v1-track-rating-trigger" aria-label="${hasRating ? `Change rating, currently ${Number(currentValue)} out of 10` : "Rate this track"}">${hasRating ? `${Number(currentValue)} / 10` : "Rate +"}</summary>
    <div class="bom-v1-track-rating-popover" role="group" aria-label="Rate this track from 1 to 10">
      ${Array.from({ length: 10 }, (_, index) => {
        const rating = index + 1;
        return `<button type="button" class="bom-v1-track-rating-choice${rating === Number(currentValue) ? " is-selected" : ""}" data-target-input="${targetId}" data-rating="${rating}" aria-label="Rate ${rating} out of 10" onclick="handleQuickRateClick(event, this); return false;">${rating}</button>`;
      }).join("")}
      ${hasRating ? `<button type="button" class="bom-v1-track-rating-clear delete-track-rating-btn" data-clear-canonical-rating="${canonicalSongId}">Clear</button>` : ""}
    </div>
  </details>`;
}

function buildCompactAlbumRatingControl(albumId, currentValue) {
  if (!albumId) return "";
  const hasRating = currentValue !== null && Number.isFinite(Number(currentValue));
  const targetId = `album-rating-${albumId}`;
  return `<details class="bom-v1-album-rating-control" data-bom-album-rating="${albumId}">
    <summary class="bom-v1-album-rating-trigger" aria-label="${hasRating ? `Change album rating, currently ${Number(currentValue)} out of 10` : "Rate this album"}">${hasRating ? `<strong>${Number(currentValue)}</strong><span> / 10</span><small>Change</small>` : "Rate +"}</summary>
    <div class="bom-v1-album-rating-popover" role="group" aria-label="Rate this album from 1 to 10">
      ${Array.from({ length: 10 }, (_, index) => {
        const rating = index + 1;
        return `<button type="button" class="bom-v1-album-rating-choice${rating === Number(currentValue) ? " is-selected" : ""}" data-target-input="${targetId}" data-rating="${rating}" aria-label="Rate ${rating} out of 10" onclick="handleStarOptionClick(event, this); return false;">${rating}</button>`;
      }).join("")}
      ${hasRating ? `<button type="button" class="bom-v1-album-rating-clear" data-clear-album-rating="${albumId}">Clear</button>` : ""}
    </div>
  </details><input type="hidden" id="${targetId}" value="${hasRating ? Number(currentValue) : ""}">`;
}

function renderRemoteAlbumCatalogueStatus(item = selectedItem) {
  if (!currentUser) return '<span class="small">Sign in to add and rate this album</span>';
  if (item?.catalogueAutoAddStatus === "needs_correction") {
    return '<span class="small">This album needs catalogue confirmation before ratings can be saved.</span>';
  }
  if (item?.catalogueAutoAddStatus === "failed") {
    const reason = String(item?.catalogueAutoAddReason || "");
    const messages = {
      duplicate_musicbrainz_track_identity: "MusicBrainz returned the same release-track identity more than once. Nothing was imported.",
      musicbrainz_track_identity_required: "MusicBrainz did not provide reliable release-track identities. Nothing was imported.",
      invalid_track_occurrence_list: "MusicBrainz returned an invalid track sequence. Nothing was imported.",
      complete_track_listing_unavailable: "MusicBrainz did not provide a complete track list. Nothing was imported.",
      catalogue_identity_conflict: "The catalogue changed while this album was being added. Retry to reuse the saved album safely.",
      musicbrainz_temporarily_unavailable: "MusicBrainz is temporarily unavailable. The album was not imported."
    };
    const message = messages[reason] || "This album could not be added right now. Nothing was imported.";
    const retry = item?.catalogueAutoAddRetryable === false
      ? ""
      : ' <button type="button" class="secondary-btn" data-bom-action="retry-album-import">Retry import</button>';
    return `<span class="small">${escapeHtml(message)}</span>${retry}`;
  }
  if (isCatalogueDeferral(item?.catalogueAutoAddStatus)) {
    const message = item.catalogueAutoAddStatus === "import_in_progress"
      ? "This release is already being added."
      : "Album importing is temporarily busy.";
    const wait = Math.ceil((Number(item.catalogueAutoAddRetryAt || 0) - Date.now()) / 1000);
    const retryNote = wait > 60 ? ` Try again in about ${Math.ceil(wait / 60)} minutes.` :
      wait > 0 ? ` Try again in ${wait} seconds.` : "";
    return `<span class="small" role="status">${message}${retryNote}</span> <button type="button" class="secondary-btn" data-bom-action="retry-album-import">Retry import</button>`;
  }
  return '<span class="small">Preparing ratings…</span>';
}

function buildStageOneAlbumTrackModels(detail, savedAlbumId) {
  const albumTitle = detail?.title || selectedItem?.title || "";
  const artist = detail?.["artist-credit"]?.map((credit) => credit.name).filter(Boolean).join(", ") || selectedItem?.artist || "";
  const catalogueAlbumId = Number(savedAlbumId);
  const albumSongs = Number.isSafeInteger(catalogueAlbumId) && catalogueAlbumId > 0
    ? (allSongs || []).filter((song) => Number(song.is_deleted || 0) === 0 && Number(song.album_id) === catalogueAlbumId)
    : [];
  const rows = [];
  const seenSongIds = new Set();
  const seenExternalIds = new Set();
  let fallbackNumber = 1;

  const addTrack = ({ track = null, savedSong = null, isManual = false, albumPosition = null, mediumPosition = null, mediumTrackPosition = null }) => {
    const rawTitle = savedSong?.title || track?.title || track?.recording?.title || "Untitled track";
    const title = String(rawTitle).replace(/\\[uU]([0-9a-fA-F]{4})/g, (_, code) => String.fromCharCode(parseInt(code, 16)));
    const number = Number(savedSong?.track_position || albumPosition || fallbackNumber) || fallbackNumber;
    const externalId = savedSong?.external_id || track?.recording?.id || "";
    const averageData = savedSong ? getSongAverage(savedSong.id) : null;
    const community = averageData ? { average: Number(averageData.avg), countBand: averageData.band } : null;
    const personal = savedSong ? getYourSongRating(savedSong.id) : null;
    if (savedSong?.id) seenSongIds.add(Number(savedSong.id));
    if (savedSong?.external_id) seenExternalIds.add(String(savedSong.external_id));
    const structuredTrackArtist = track?.recording?.["artist-credit"]?.map(credit => `${credit.name || ""}${credit.joinphrase || ""}`).join("");
    const trackArtist = normaliseText(savedSong?.artist || structuredTrackArtist || artist);
    const spotifyTrackId = resolveAlbumTrackSpotifyId({
      storedTrackId: savedSong?.spotify_track_id || "",
      albumTitle,
      albumArtist: artist,
      trackTitle: title,
      trackNumber: mediumTrackPosition || number,
      discNumber: mediumPosition || 1
    });
    rows.push({
      index: Math.max(0, number - 1), number, title, artist:trackArtist, artistControlHtml:renderArtistCreditLinks(trackArtist), album: albumTitle,
      durationMs: Number(savedSong?.duration_ms) > 0 ? Number(savedSong.duration_ms) : null,
      songId: savedSong?.id || null, externalId,
      spotifyTrackId,
      spotifyControlHtml: buildAlbumTrackSpotifyAction({
        spotifyTrackId,
        title,
        artist: trackArtist,
        album: albumTitle
      }),
      community, personal, isManual,
      mediumPosition, mediumTrackPosition,
      ratingControlHtml: savedSong?.id ? buildCompactTrackRatingControl(savedSong.id, personal) : "",
      saveControlHtml: ""
    });
    fallbackNumber += 1;
  };

  let albumPosition = 0;
  for (const medium of detail?.media || []) {
    for (const track of medium.tracks || []) {
      albumPosition += 1;
      const trackTitle = track.title || track.recording?.title || "Untitled track";
      const externalId = track.recording?.id || "";
      const unusedSongs = albumSongs.filter((song) => !seenSongIds.has(Number(song.id)));
      const savedSong = unusedSongs.find((song) => Number(song.track_position) === albumPosition) ||
        unusedSongs.find((song) => externalId && String(song.external_id || "") === String(externalId)) ||
        unusedSongs.find((song) => normaliseCompare(song.title || "") === normaliseCompare(trackTitle)) || null;
      addTrack({
        track,
        savedSong,
        isManual: savedSong?.external_source === "manual",
        albumPosition,
        mediumPosition: Number(medium?.position || 1),
        mediumTrackPosition: Number(track?.position || albumPosition)
      });
    }
  }

  albumSongs
    .filter((song) => !seenSongIds.has(Number(song.id)))
    .forEach((song) => addTrack({ savedSong: song, isManual: song.external_source === "manual" || !song.external_source }));

  rows.sort((a, b) => a.number - b.number || a.title.localeCompare(b.title));
  const rated = rows.filter((row) => row.community).sort((a, b) => b.community.average - a.community.average);
  const topThreshold = rated.length ? rated[Math.min(2, rated.length - 1)].community.average : null;
  rows.forEach((row) => { row.isTopTrack = topThreshold !== null && row.community?.average >= topThreshold; });
  return rows;
}

function buildStageOneAlbumModel({ album, detail, albumId, artworkUrl, artist, community, personal, releaseDate, releaseDateSource = "external" }) {
  const tracks = buildStageOneAlbumTrackModels(detail, albumId);
  const knownDurations = tracks.map((track) => track.durationMs).filter((value) => Number.isFinite(value) && value > 0);
  return {
    albumId,
    title: detail?.title || album?.title || selectedItem?.title || "Unknown album",
    artist,
    artworkUrl,
    releaseDate: releaseDate || "",
    releaseDatePrecision: album?.release_date_precision || album?.releaseDatePrecision || releaseDateSource,
    trackCount: tracks.length,
    durationMs: knownDurations.length === tracks.length && tracks.length ? knownDurations.reduce((sum, value) => sum + value, 0) : null,
    community: community ? { average: Number(community.avg), countBand: community.band } : null,
    personal,
    tracks,
    backControlHtml: buildSelectedBackButton(),
    artistControlHtml: renderClickableArtistName(artist),
    albumRatingControlHtml: albumId
      ? buildCompactAlbumRatingControl(albumId, personal)
      : (isAdmin && selectedItem?.catalogueAutoAddStatus === "needs_correction"
          ? '<button type="button" data-open-admin-catalogue>Add through Admin Catalogue</button>'
          : renderRemoteAlbumCatalogueStatus(selectedItem)),
    providerControlHtml: buildMusicProviderPanel({ type: "album", title: detail?.title || album?.title || selectedItem?.title || "", artist }).replace(">Play here<", ">Listen elsewhere<"),
    shareControlHtml: buildSelectedSharePanel(selectedItem).replace(">Send<", ">Share album<"),
    adminControlHtml: typeof renderSelectedAdminControls === "function" ? renderSelectedAdminControls({ albumId }) : ""
  };
}

const albumDurationEnrichmentAttempted = new Set();
const albumRecommendationLoads = new Map();

function albumRecommendationTerms(album) {
  const raw = [album?.genre, album?.genres, album?.tags, album?.style, album?.styles]
    .flatMap((value) => Array.isArray(value) ? value : String(value || "").split(/[;,|]/))
    .map((value) => normaliseCompare(typeof value === "object" ? value.name : value))
    .filter(Boolean);
  return new Set(raw);
}

function albumRecommendationYear(album) {
  return Number(String(album?.original_release_date || album?.release_date || "").match(/\b\d{4}\b/)?.[0] || 0);
}

function stableAlbumRecommendationJitter(seed, albumId) {
  const value = `${seed}:${albumId}`;
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) hash = Math.imul(hash ^ value.charCodeAt(index), 16777619);
  return (hash >>> 0) / 4294967295;
}

function rankSimilarAlbums(currentAlbum, albums, ratedAlbumIds, limit = 12) {
  const currentId = Number(currentAlbum?.id);
  const currentArtist = normaliseCompare(currentAlbum?.artist);
  const currentGenres = albumRecommendationTerms(currentAlbum);
  const currentYear = albumRecommendationYear(currentAlbum);
  const scored = (albums || [])
    .filter((album) => !album?.is_deleted && Number(album.id) !== currentId && !ratedAlbumIds.has(Number(album.id)))
    .map((album) => {
      const artistMatch = currentArtist && normaliseCompare(album.artist) === currentArtist;
      const genres = albumRecommendationTerms(album);
      const genreMatches = [...currentGenres].filter((genre) => genres.has(genre)).length;
      const year = albumRecommendationYear(album);
      const yearGap = currentYear && year ? Math.abs(currentYear - year) : 100;
      const eraScore = yearGap <= 5 ? 4 : yearGap <= 10 ? 3 : yearGap <= 20 ? 2 : yearGap <= 30 ? 1 : 0;
      const metadataScore = (artistMatch ? 7 : 0) + Math.min(genreMatches, 3) * 4 + eraScore;
      return { album, score: metadataScore + stableAlbumRecommendationJitter(currentId, album.id) };
    })
    .sort((left, right) => right.score - left.score || Number(left.album.id) - Number(right.album.id));

  const chosen = [];
  const artistCounts = new Map();
  for (const item of scored) {
    const artist = normaliseCompare(item.album.artist);
    if ((artistCounts.get(artist) || 0) >= 2) continue;
    chosen.push(item.album);
    artistCounts.set(artist, (artistCounts.get(artist) || 0) + 1);
    if (chosen.length >= limit) break;
  }
  for (const item of scored) {
    if (chosen.length >= limit) break;
    if (chosen.includes(item.album)) continue;
    chosen.push(item.album);
  }
  return chosen;
}

async function fetchAlbumRecommendationCandidates() {
  if (fullCatalogueReady) return allAlbums.filter((album) => !album.is_deleted);
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await supabaseClient.from("albums").select("*").eq("is_deleted", false).order("id", { ascending: true }).range(from, from + 999);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return rows;
}

async function loadAlbumRecommendations(albumId) {
  const id = Number(albumId);
  if (!currentUser || !Number.isSafeInteger(id) || id <= 0) return { authenticated: Boolean(currentUser), albums: [] };
  const sessionSnapshot = capturePrivateSession();
  if (albumRecommendationLoads.has(id)) return albumRecommendationLoads.get(id);
  const load = (async () => {
    const currentAlbum = allAlbums.find((album) => Number(album.id) === id) || (await fetchSelectedAlbumRow({ albumId: id }));
    if (!currentAlbum) return { authenticated: true, heading: "Discover something similar", albums: [] };
    assertPrivateSessionCurrent(sessionSnapshot);
    const [candidates, ratingResult] = await Promise.all([
      fetchAlbumRecommendationCandidates(),
      supabaseClient.from("ratings").select("album_id,rating").eq("user_id", sessionSnapshot.userId)
    ]);
    if (ratingResult.error) throw ratingResult.error;
    assertPrivateSessionCurrent(sessionSnapshot);
    const userRatings = ratingResult.data || [];
    const ratedAlbumIds = new Set(userRatings.map((row) => Number(row.album_id)));
    const currentRating = userRatings.find((row) => Number(row.album_id) === id)?.rating;
    return {
      authenticated: true,
      heading: Number(currentRating) >= 7 ? "Because you liked this album" : "Discover something similar",
      albums: rankSimilarAlbums(currentAlbum, candidates, ratedAlbumIds, 12).map((album) => ({
        id: album.id, title: album.title || "Untitled album", artist: album.artist || "Unknown artist",
        artworkUrl: getAlbumArtworkUrl(album), year: String(albumRecommendationYear(album) || "")
      }))
    };
  })();
  albumRecommendationLoads.set(id, load);
  try { return await load; } finally {
    if (albumRecommendationLoads.get(id) === load) albumRecommendationLoads.delete(id);
  }
}

function hydrateStageOneAlbumRecommendations(albumId) {
  const target = document.getElementById("bomV1AlbumRecommendations");
  if (!target || !window.BOMAlbumUI) return;
  const hydrate = async () => {
    try {
      const model = await loadAlbumRecommendations(albumId);
      if (!model) return;
      if (document.querySelector("[data-bom-album-id]")?.dataset.bomAlbumId === String(albumId)) window.BOMAlbumUI.renderRecommendations(model);
    } catch (error) {
      if (isStalePrivateSessionError(error)) return;
      console.warn("Album recommendations unavailable", error?.message || error);
      if (document.querySelector("[data-bom-album-id]")?.dataset.bomAlbumId === String(albumId)) window.BOMAlbumUI.renderRecommendations({ authenticated: true, heading: "Discover something similar", albums: [] });
    }
  };
  if (!("IntersectionObserver" in window)) { void hydrate(); return; }
  const observer = new IntersectionObserver((entries) => {
    if (!entries.some((entry) => entry.isIntersecting)) return;
    observer.disconnect();
    void hydrate();
  }, { rootMargin: "500px 0px" });
  observer.observe(target);
}

function validStoredMusicBrainzReleaseId(album) {
  const pattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  return pattern.test(String(album?.musicbrainz_release_id || "")) ||
    (album?.external_source === "musicbrainz" && pattern.test(String(album?.external_id || "")));
}

async function maybeEnrichAlbumDurations(albumId) {
  const id = Number(albumId);
  if (!currentUser || !Number.isSafeInteger(id) || id <= 0 || albumDurationEnrichmentAttempted.has(id)) return;
  const album = (allAlbums || []).find(item => Number(item.id) === id && !item.is_deleted);
  const songs = (allSongs || []).filter(song => Number(song.album_id) === id && !song.is_deleted);
  if (!album || !validStoredMusicBrainzReleaseId(album) || !songs.length ||
      songs.every(song => Number.isSafeInteger(Number(song.duration_ms)) && Number(song.duration_ms) > 0)) return;

  albumDurationEnrichmentAttempted.add(id);
  try {
    const { data, error } = await supabaseClient.functions.invoke("remote-album-catalogue", {
      body: { action: "enrich_album_durations", album_id: id }
    });
    if (error || !data?.ok || !Array.isArray(data?.enrichment?.durations)) return;
    let changed = false;
    const durations = new Map(data.enrichment.durations.map(item => [Number(item.id), Number(item.duration_ms)]));
    for (const song of songs) {
      const duration = durations.get(Number(song.id));
      if ((!Number.isFinite(Number(song.duration_ms)) || Number(song.duration_ms) <= 0) &&
          Number.isSafeInteger(duration) && duration > 0) {
        song.duration_ms = duration;
        changed = true;
      }
    }
    if (changed && Number(selectedItem?.savedAlbumId || selectedItem?.albumId || selectedItem?.id) === id) {
      window.setTimeout(() => { void renderSelectedItem(); }, 0);
    }
  } catch (error) {
    console.warn("Album duration enrichment skipped", error?.message || error);
  }
}

async function renderStageOneAlbum(model, { isCurrent = () => true } = {}) {
  if (!isCurrent()) return false;
  if (!window.BOMAlbumUI) {
    await new Promise((resolve) => window.setTimeout(resolve, 0));
  }
  if (!isCurrent()) return false;
  if (!window.BOMAlbumUI) throw new Error("Album presentation did not load");
  const reveal = selectedItemDetail.querySelector(".bom-vinyl-reveal");
  const restoreHeadingFocus = reveal?.querySelector("h1") === document.activeElement;
  const restoreBackFocus = reveal?.querySelector("[data-back-to-previous]") === document.activeElement;
  selectedItemDetail.innerHTML = window.BOMAlbumUI.render(model);
  if (reveal && model.tracks.length) {
    selectedItemDetail.querySelector(".bom-v1-tracks-section")?.classList.add("bom-vinyl-tracks-ready");
  }
  if (restoreHeadingFocus) {
    const heading = selectedItemDetail.querySelector("h1");
    heading?.setAttribute("tabindex", "-1");
    heading?.focus({ preventScroll: true });
  } else if (restoreBackFocus) {
    selectedItemDetail.querySelector("[data-back-to-previous]")?.focus({ preventScroll: true });
  }
  if (typeof mountBehindTheMusic === "function") mountBehindTheMusic("album", model.albumId);
  selectedItemDetail.dataset.bomAlbumSource = model.albumId ? "production" : "external";
  performance.mark?.("bom-album-useful-content");
  updateStickyPlayer(selectedItem);
  void hydrateStageOneAlbumReviews(model.albumId);
  hydrateStageOneAlbumRecommendations(model.albumId);
  void maybeEnrichAlbumDurations(model.albumId);
  return true;
}

async function hydrateStageOneAlbumReviews(albumId) {
  if (!albumId || !window.BOMAlbumUI) {
    window.BOMAlbumUI?.renderReviews(window.BOMUI.SectionState({ title: "No reviews yet", message: "Reviews are available after this album is saved." }));
    return;
  }
  try {
    const reviews = await loadAlbumReviews(albumId, { throwOnError: true });
    if (document.querySelector("[data-bom-album-id]")?.dataset.bomAlbumId !== String(albumId)) return;
    window.BOMAlbumUI.renderReviews(renderAlbumReviewsSection(albumId, reviews));
  } catch (error) {
    console.warn("Album reviews unavailable", error?.message || error);
    window.BOMAlbumUI.renderReviews(`<header class="bom-v1-album-section-header"><h2>Reviews</h2></header>${window.BOMUI.SectionState({ title: "Reviews unavailable", message: "The album is still available.", actionLabel: "Retry", action: "retry-album-reviews" })}`);
  }
}

window.addEventListener("click", (event) => {
  if (event.target.closest('[data-bom-action="retry-album-reviews"]')) {
    const albumId = document.querySelector("[data-bom-album-id]")?.dataset.bomAlbumId;
    void hydrateStageOneAlbumReviews(albumId);
  }
});

window.addEventListener("click", async (event) => {
  const clearButton = event.target.closest("[data-clear-track-rating]");
  if (!clearButton) return;
  event.preventDefault();
  event.stopPropagation();
  await deleteTrackRating(clearButton.dataset.clearTrackRating);
});

window.addEventListener("click", async (event) => {
  const clearButton = event.target.closest("[data-clear-album-rating]");
  if (!clearButton) return;
  event.preventDefault();
  event.stopPropagation();
  await deleteAlbumRating(clearButton.dataset.clearAlbumRating);
});

function buildTrackListHtml(detail, savedAlbumId) {

  const trackAlbumTitle =
    detail?.title ||
    selectedItem?.title ||
    "";

  const trackArtistName =
    detail?.["artist-credit"]
      ?.map((credit) => credit.name)
      .filter(Boolean)
      .join(", ") ||
    selectedItem?.artist ||
    "";

  const trackRows = [];
  const seenSongIds = new Set();
  const seenExternalIds = new Set();

  function getTrackSortPosition(song, fallbackPosition) {
    const manualPosition = Number(song?.track_position || 0);
    if (manualPosition > 0) return manualPosition;
    return fallbackPosition;
  }

  function buildTrackRow({
  number,
  sortPosition,
  title,
  externalId = "",
  savedSong = null,
  isManual = false
}) {
  if (savedSong?.id) seenSongIds.add(Number(savedSong.id));
  if (savedSong?.external_id) seenExternalIds.add(String(savedSong.external_id));

  const avgData = savedSong ? getSongAverage(savedSong.id) : null;
  const spotifyTrackId = resolveAlbumTrackSpotifyId({
    storedTrackId: savedSong?.spotify_track_id || "",
    albumTitle: trackAlbumTitle,
    albumArtist: trackArtistName,
    trackTitle: title,
    trackNumber: number,
    discNumber: 1
  });
  const spotifyControlHtml = buildAlbumTrackSpotifyAction({
    spotifyTrackId,
    title,
    artist: trackArtistName,
    album: trackAlbumTitle
  });

  const yourRating = savedSong ? getYourSongRating(savedSong.id) : null;

  return {
    sortPosition,
    html: `
      <div class="track-row-table" data-track-index="${number - 1}" data-track-position="${number}" data-disc-number="1" data-disc-track-number="${number}" data-track-title="${escapeHtml(title)}" data-track-artist="${escapeHtml(trackArtistName)}" data-track-duration-ms="${escapeHtml(savedSong?.duration_ms || "")}" data-spotify-track-id="${escapeHtml(spotifyTrackId)}" data-song-id="${savedSong ? savedSong.id : ""}">
        <div class="track-col-number">${number}</div>

        <div class="track-col-title">
          ${escapeHtml(title)}
          ${isManual ? `<div class="track-admin-note">Manual track</div>` : ""}
          <span class="spotify-now-playing-status" data-spotify-now-playing-status role="status" aria-live="polite" aria-atomic="true" aria-hidden="true">
            <span class="spotify-now-playing-equaliser" aria-hidden="true"><span></span><span></span><span></span></span>
            <span data-spotify-playback-label>Now Playing</span>
          </span>
        </div>

        <div class="track-col-average">
          ${avgData ? `⭐ ${avgData.avg.toFixed(1)} / 10` : savedSong?.id ? "Awaiting more community ratings" : "Community rating unavailable"}
        </div>

        <div class="track-col-your-rating ${yourRating !== null ? "has-rating" : ""}">
          ${yourRating !== null ? `${yourRating}/10` : "—"}
        </div>

        <div class="track-col-stars">
          ${savedSong?.id ? renderStarSelector(`track-rating-${savedSong.id}`, yourRating) : ""}
        </div>

        <div class="track-col-actions">
          ${spotifyControlHtml}
        </div>
      </div>
    `
  };
}


  let trackNumber = 1;

  for (const medium of detail.media || []) {
    for (const track of medium.tracks || []) {
      const trackTitle = String(track.title || track.recording?.title || "Untitled track")
  .replace(/\\[uU]([0-9a-fA-F]{4})/g, (_, code) =>
    String.fromCharCode(parseInt(code, 16))
  );
      const externalId = track.recording?.id || "";

      const albumSongPool = (allSongs || []).filter(song =>
  Number(song.is_deleted || 0) === 0 &&
  Number(song.album_id) === Number(savedAlbumId)
);

const savedSong =
  albumSongPool.find(song =>
    !seenSongIds.has(Number(song.id)) &&
    Number(song.track_position) === trackNumber
  ) ||
  albumSongPool.find(song =>
    !seenSongIds.has(Number(song.id)) &&
    externalId &&
    String(song.external_id || "") === String(externalId)
  ) ||
  albumSongPool.find(song =>
    !seenSongIds.has(Number(song.id)) &&
    normaliseCompare(song.title || "") === normaliseCompare(trackTitle || "")
  ) ||
  null;

console.log("SAVED SONG FOUND?", {
  externalId,
  savedSong,
  trackTitle
});
  
  console.log("SAVED SONG FOUND?", {
  trackTitle,
  externalId,
  savedSong
});



      trackRows.push(buildTrackRow({
  number: getTrackSortPosition(savedSong, trackNumber),
  sortPosition: getTrackSortPosition(savedSong, trackNumber),
  title: savedSong?.title || trackTitle,
  externalId: savedSong?.external_id || externalId,
  savedSong: savedSong,
  isManual: savedSong?.external_source === "manual"
}));

      trackNumber += 1;
    }
  }

  if (savedAlbumId) {
    const manualOrExtraTracks = allSongs
      .filter((song) => Number(song.album_id) === Number(savedAlbumId))
      .filter((song) => !seenSongIds.has(Number(song.id)));

    manualOrExtraTracks.forEach((song, index) => {
      const sortPosition = getTrackSortPosition(song, trackNumber + index);
      trackRows.push(buildTrackRow({
        number: sortPosition,
        sortPosition,
        title: song.title || "Untitled track",
        externalId: song.external_id || "",
        savedSong: song,
        isManual: song.external_source === "manual" || !song.external_source
      }));
    });
  }

  trackRows.sort((a, b) => {
    if (a.sortPosition !== b.sortPosition) return a.sortPosition - b.sortPosition;
    return String(a.html).localeCompare(String(b.html));
  });

  if (trackRows.length === 0) {
    return `<p class="small">No track list available.</p>`;
  }

  return `
    <div class="section-divider">Tracks</div>

    <div class="track-table">
      <div class="track-header">
        <div>#</div>
        <div>Track</div>
        <div>Average</div>
        <div>Your rating</div>
        <div>Rate</div>
        <div>Play</div>
      </div>
      ${trackRows.map((row) => row.html).join("")}
    </div>
  `;

}




/* v27: Share/send-to-friend visibility guard */
function shouldShowSendToFriend(item) {
return !!item && (item.type === "album" || item.type === "song");
}

/* v27: force-hide any global share/send controls unless an album/song is selected */
function updateSendToFriendVisibility() {
const visible = shouldShowSendToFriend(window.selectedItem || selectedItem);
document.querySelectorAll(
  "#sendToFriendBtn, #shareSelectedBtn, .send-to-friend-btn, .send-to-friend, .share-selected-btn, .share-friend-control"
).forEach((el) => {
  const insideSelected =
    el.closest("#selectedItemDetail") ||
    el.closest("#selectedSection") ||
    el.closest("#detailSection");

  if (!insideSelected) {
    el.classList.toggle("hidden", !visible);
    el.style.display = visible ? "" : "none";
  }
});
}

const MAX_REVIEW_LENGTH = 500;
const MAX_REVIEW_COMMENT_LENGTH = 500;
const expandedReviewCommentIds = new Set();
let editingAlbumReviewCommentId = null;

async function loadAlbumReviews(albumId, { throwOnError = false } = {}) {
  const { data: reviews, error } = await supabaseClient
    .from("album_reviews")
    .select("*")
    .eq("album_id", Number(albumId))
    .order("updated_at", { ascending: false });

  if (error) {
    console.error("Load album reviews error", error);
    if (throwOnError) throw error;
    return [];
  }

  if (!reviews?.length) {
    return [];
  }

  const reviewIds = reviews.map((review) => review.id).filter(Boolean);
  const { data: likes, error: likesError } = await supabaseClient
    .from("album_review_likes")
    .select("review_id,user_id")
    .in("review_id", reviewIds);

  if (likesError) {
    console.error("Review likes lookup error", likesError);
  }

  const { data: comments, error: commentsError } = await supabaseClient
    .from("album_review_comments")
    .select("id,review_id,user_id,comment_text,created_at,updated_at")
    .in("review_id", reviewIds)
    .order("created_at", { ascending: true });

  if (commentsError) {
    console.error("Review comments lookup error", commentsError);
  }

  const userIds = [
    ...new Set(
      [...reviews, ...(comments || [])]
        .map((item) => item.user_id)
        .filter(Boolean)
    )
  ];

  let profilesById = {};

  if (userIds.length) {
    const { data: profiles, error: profilesError } = await supabaseClient
      .from("public_member_profiles")
      .select("id, handle, member_number")
      .in("id", userIds);

    if (profilesError) {
      console.error("Review profile lookup error", profilesError);
    } else {
      profilesById = Object.fromEntries(
        (profiles || []).map((profile) => [
          profile.id,
          profile
        ])
      );
    }
  }

  return reviews.map((review) => ({
    ...review,
    profile: profilesById[review.user_id] || null,
    comments: (comments || [])
      .filter((comment) => comment.review_id === review.id)
      .map((comment) => ({
        ...comment,
        profile: profilesById[comment.user_id] || null
      })),
    like_count: (likes || []).filter((like) => like.review_id === review.id).length,
    liked_by_current_user: Boolean(
      currentUser && (likes || []).some((like) =>
        like.review_id === review.id && like.user_id === currentUser.id
      )
    )
  }));
}

async function toggleAlbumReviewLike(reviewId, reviewOwnerId, albumId, currentlyLiked) {
  if (!currentUser) {
    alert("Please log in to like a review.");
    return;
  }
  if (currentUser.id === reviewOwnerId) return;

  const request = currentlyLiked
    ? supabaseClient
        .from("album_review_likes")
        .delete()
        .eq("review_id", reviewId)
        .eq("user_id", currentUser.id)
    : supabaseClient
        .from("album_review_likes")
        .insert({ review_id: reviewId, user_id: currentUser.id });
  const { error } = await request;

  if (error) {
    console.error("Toggle review like error", error);
    return;
  }

  const reviews = await loadAlbumReviews(albumId);
  const section = document.querySelector(".album-reviews-section");
  if (section) section.outerHTML = renderAlbumReviewsSection(albumId, reviews);
}

window.toggleAlbumReviewLike = toggleAlbumReviewLike;

async function refreshAlbumReviewSection(albumId) {
  const reviews = await loadAlbumReviews(albumId);
  const section = document.querySelector(".album-reviews-section");
  if (section) section.outerHTML = renderAlbumReviewsSection(albumId, reviews);
}

function toggleAlbumReviewComments(reviewId) {
  const comments = document.querySelector(`[data-review-comments="${reviewId}"]`);
  const toggle = document.querySelector(`[data-review-comments-toggle="${reviewId}"]`);
  if (!comments) return;
  const willExpand = comments.classList.contains("hidden");
  comments.classList.toggle("hidden", !willExpand);
  if (willExpand) expandedReviewCommentIds.add(reviewId);
  else expandedReviewCommentIds.delete(reviewId);
  if (toggle) toggle.setAttribute("aria-expanded", willExpand ? "true" : "false");
}

async function saveAlbumReviewComment(reviewId, albumId, commentId = "") {
  if (!currentUser) return;
  const suffix = commentId || reviewId;
  const input = document.getElementById(`reviewCommentInput-${suffix}`);
  const message = document.getElementById(`reviewCommentMessage-${reviewId}`);
  const commentText = input?.value.trim() || "";
  if (!commentText || commentText.length > MAX_REVIEW_COMMENT_LENGTH) {
    if (message) message.textContent = `Comments must be 1–${MAX_REVIEW_COMMENT_LENGTH} characters.`;
    return;
  }

  const request = commentId
    ? supabaseClient
        .from("album_review_comments")
        .update({ comment_text: commentText, updated_at: new Date().toISOString() })
        .eq("id", commentId)
        .eq("user_id", currentUser.id)
    : supabaseClient.from("album_review_comments").insert({
        review_id: reviewId,
        user_id: currentUser.id,
        comment_text: commentText
      });
  const { error } = await request;
  if (error) {
    if (message) message.textContent = error.message;
    return;
  }
  expandedReviewCommentIds.add(reviewId);
  editingAlbumReviewCommentId = null;
  await refreshAlbumReviewSection(albumId);
}

async function deleteAlbumReviewComment(commentId, reviewId, albumId) {
  if (!currentUser || (!isAdmin && !confirm("Delete this comment?"))) return;
  const { error } = await supabaseClient
    .from("album_review_comments")
    .delete()
    .eq("id", commentId);
  if (error) {
    console.error("Delete review comment error", error);
    return;
  }
  expandedReviewCommentIds.add(reviewId);
  await refreshAlbumReviewSection(albumId);
}

async function editAlbumReviewComment(commentId, reviewId, albumId) {
  editingAlbumReviewCommentId = commentId;
  expandedReviewCommentIds.add(reviewId);
  await refreshAlbumReviewSection(albumId);
  document.getElementById(`reviewCommentInput-${commentId}`)?.focus();
}

window.toggleAlbumReviewComments = toggleAlbumReviewComments;
window.saveAlbumReviewComment = saveAlbumReviewComment;
window.deleteAlbumReviewComment = deleteAlbumReviewComment;
window.editAlbumReviewComment = editAlbumReviewComment;

function renderAlbumReviewLikeControl(albumId, review) {
  const count = Number(review.like_count || 0);
  const countLabel = `${count} like${count === 1 ? "" : "s"}`;
  if (!currentUser || currentUser.id === review.user_id) {
    return `<span class="review-like-count">${countLabel}</span>`;
  }
  return `<button
    type="button"
    class="review-like-btn${review.liked_by_current_user ? " is-liked" : ""}"
    aria-pressed="${review.liked_by_current_user ? "true" : "false"}"
    onclick="toggleAlbumReviewLike('${escapeHtml(review.id)}', '${escapeHtml(review.user_id)}', ${Number(albumId)}, ${review.liked_by_current_user ? "true" : "false"})"
  >${review.liked_by_current_user ? "Unlike" : "Like"} · ${countLabel}</button>`;
}

function renderAlbumReviewComments(albumId, review) {
  const comments = review.comments || [];
  const expanded = expandedReviewCommentIds.has(review.id);
  return `
    <div class="review-comment-controls">
      <button type="button" class="review-comment-toggle" data-review-comments-toggle="${escapeHtml(review.id)}"
        aria-expanded="${expanded ? "true" : "false"}"
        onclick="toggleAlbumReviewComments('${escapeHtml(review.id)}')">
        ${comments.length} comment${comments.length === 1 ? "" : "s"}
      </button>
    </div>
    <div class="review-comments${expanded ? "" : " hidden"}" data-review-comments="${escapeHtml(review.id)}">
      ${comments.length ? comments.map((comment) => {
        const ownsComment = currentUser?.id === comment.user_id;
        const canDelete = ownsComment || isAdmin;
        const isEditing = ownsComment && editingAlbumReviewCommentId === comment.id;
        return `<div class="review-comment" data-comment-id="${escapeHtml(comment.id)}">
          <div class="review-comment-meta">
            <span>${renderClickableProfileHandle(comment.profile, comment.user_id, "Member")}</span>
            <time>${new Date(comment.updated_at || comment.created_at).toLocaleDateString()}</time>
          </div>
          ${isEditing ? `
            <textarea id="reviewCommentInput-${escapeHtml(comment.id)}" maxlength="${MAX_REVIEW_COMMENT_LENGTH}">${escapeHtml(comment.comment_text)}</textarea>
            <div class="review-comment-actions">
              <button type="button" onclick="saveAlbumReviewComment('${escapeHtml(review.id)}', ${Number(albumId)}, '${escapeHtml(comment.id)}')">Save</button>
            </div>
          ` : `<p>${escapeHtml(comment.comment_text)}</p>`}
          ${!isEditing && (ownsComment || canDelete) ? `<div class="review-comment-actions">
            ${ownsComment ? `<button type="button" onclick="editAlbumReviewComment('${escapeHtml(comment.id)}', '${escapeHtml(review.id)}', ${Number(albumId)})">Edit</button>` : ""}
            ${canDelete ? `<button type="button" class="danger-link" onclick="deleteAlbumReviewComment('${escapeHtml(comment.id)}', '${escapeHtml(review.id)}', ${Number(albumId)})">Delete${isAdmin && !ownsComment ? " as Admin" : ""}</button>` : ""}
          </div>` : ""}
        </div>`;
      }).join("") : `<p class="small">No comments yet.</p>`}
      ${currentUser ? `<div class="review-comment-form">
        <textarea id="reviewCommentInput-${escapeHtml(review.id)}" maxlength="${MAX_REVIEW_COMMENT_LENGTH}" placeholder="Add a comment"></textarea>
        <button type="button" onclick="saveAlbumReviewComment('${escapeHtml(review.id)}', ${Number(albumId)})">Add comment</button>
      </div>` : ""}
      <p id="reviewCommentMessage-${escapeHtml(review.id)}" class="small review-comment-message"></p>
    </div>`;
}

async function saveAlbumReview(albumId) {
  if (!currentUser) {
    alert("Please log in to write a review.");
    return;
  }

  const textarea = document.getElementById("albumReviewText");
  const message = document.getElementById("albumReviewMessage");

  if (!textarea) return;

  const reviewText = textarea.value.trim();

  if (!reviewText) {
  if (message) message.textContent = "Please write a review first.";
  return;
}

  if (reviewText.length > MAX_REVIEW_LENGTH) {
  if (message) message.textContent = "Review is too long. Maximum 500 characters.";
  return;
}

  const { error } = await supabaseClient
    .from("album_reviews")
    .upsert({
      user_id: currentUser.id,
      album_id: Number(albumId),
      review_text: reviewText,
      updated_at: new Date().toISOString()
    }, {
      onConflict: "user_id,album_id"
    });

  if (error) {
    console.error("Save album review error", error);
    message.textContent = error.message;
    return;
  }

  message.textContent = "Review posted.";
  globalThis.window?.BOMAchievements?.activity();

await renderSelectedItem();

setTimeout(() => {
  const reviewsSection = document.querySelector(".album-reviews-section");
  const newMessage = document.getElementById("albumReviewMessage");

  if (reviewsSection) {
    reviewsSection.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  if (newMessage) {
    newMessage.textContent = "Review posted.";
  }
}, 100);
}

window.saveAlbumReview = saveAlbumReview;

function renderAlbumReviewsSection(albumId, reviews = []) {
  const myReview = currentUser
    ? reviews.find((review) => review.user_id === currentUser.id)
    : null;

  const otherReviews = reviews.filter((review) =>
    !currentUser || review.user_id !== currentUser.id
  );

  const reviewCount = reviews.length;

  return `
    <section class="album-reviews-section">
      <div class="reviews-header">
        <h3>Reviews</h3>

        <span class="review-count">
          ${reviewCount} review${reviewCount === 1 ? "" : "s"}
        </span>
      </div>

      ${
        myReview
          ? `
            <div class="posted-review-card">
              <div class="posted-review-top">
                <div>
                  <strong>Your review</strong>

                  <div class="review-author-line">
                    ${renderClickableProfileHandle(
                      currentProfile,
                      currentUser?.id,
                      "You"
                    )}
                  </div>
                </div>

                <button type="button" onclick="toggleReviewEditor()">
                  Edit review
                </button>
              </div>

              <p>${escapeHtml(myReview.review_text)}</p>

              <div class="review-date">
                Posted ${new Date(
                  myReview.updated_at || myReview.created_at
                ).toLocaleDateString()}
              </div>

              <div class="review-actions">
                ${renderAlbumReviewLikeControl(albumId, myReview)}
              </div>
              ${renderAlbumReviewComments(albumId, myReview)}
            </div>

            <div id="reviewEditor" class="review-write-box hidden">
          `
          : `
            <div id="reviewEditor" class="review-write-box">
          `
      }

        <label for="albumReviewText">
          ${myReview ? "Edit your review" : "Write your review"}
        </label>

        <textarea
          id="albumReviewText"
          maxlength="${MAX_REVIEW_LENGTH}"
          placeholder="What did you think of this album?"
          oninput="document.getElementById('albumReviewCount').textContent = this.value.length + ' / ${MAX_REVIEW_LENGTH}'"
        >${myReview ? escapeHtml(myReview.review_text) : ""}</textarea>

        <div class="review-footer">
          <span id="albumReviewCount">
            ${myReview ? myReview.review_text.length : 0} / ${MAX_REVIEW_LENGTH}
          </span>

          <button
            type="button"
            onclick="saveAlbumReview(${Number(albumId)})"
          >
            ${myReview ? "Update review" : "Post review"}
          </button>
        </div>

        <p id="albumReviewMessage" class="small"></p>
      </div>

      <div class="community-reviews">
        <h4>Community reviews</h4>

        ${
          otherReviews.length
            ? otherReviews.map((review) => {
                const profile = review.profile || null;

                return `
                  <article class="review-card">
                    <div class="review-card-header">
                      <div class="review-member-avatar">
                        ${escapeHtml(
                          String(profile?.handle || "B")
                            .replace(/^@+/, "")
                            .slice(0, 1)
                            .toUpperCase()
                        )}
                      </div>

                      <div class="review-member-info">
                        ${renderClickableProfileHandle(
                          profile,
                          review.user_id
                        )}

                        ${
                          profile?.member_number
                            ? `
                              <div class="review-member-number">
                                Member #${escapeHtml(profile.member_number)}
                              </div>
                            `
                            : ""
                        }
                      </div>
                    </div>

                    <p>${escapeHtml(review.review_text)}</p>

                    <div class="review-date">
                      Posted ${new Date(
                        review.updated_at || review.created_at
                      ).toLocaleDateString()}
                    </div>

                    <div class="review-actions">
                      ${renderAlbumReviewLikeControl(albumId, review)}
                    </div>
                    ${renderAlbumReviewComments(albumId, review)}
                  </article>
                `;
              }).join("")
            : `<p class="small">No other reviews yet.</p>`
        }
      </div>
    </section>
  `;
}


/* ============================================================
   PLAY WITH YOUR MUSIC PROVIDER
   Opens the selected BoM song or album in Spotify, Apple Music or Amazon Music.
   Apple Music matching only runs after a listening action, so it
   adds no work or network requests during application startup.
   ============================================================ */

const MUSIC_PROVIDER_PREFERENCE_KEY = "bom_preferred_listening_service";
const MUSIC_PROVIDER_PREFERENCES = new Set(["spotify", "apple", "amazon", "both", "all"]);

function getPreferredListeningService() {
  try {
    const stored = localStorage.getItem(MUSIC_PROVIDER_PREFERENCE_KEY);
    return MUSIC_PROVIDER_PREFERENCES.has(stored) ? stored : "both";
  } catch {
    return "both";
  }
}

function setPreferredListeningService(value) {
  const preference = MUSIC_PROVIDER_PREFERENCES.has(value) ? value : "both";
  try {
    localStorage.setItem(MUSIC_PROVIDER_PREFERENCE_KEY, preference);
  } catch {
    // Listening links remain usable when storage is disabled.
  }
  return preference;
}

function getListeningServicesForPreference(preference) {
  if (preference === "all") return new Set(["spotify", "apple", "amazon"]);
  if (preference === "both") return new Set(["spotify", "apple"]);
  return new Set([preference]);
}

const MUSIC_PROVIDER_LABELS = Object.freeze({
  spotify: "Spotify",
  apple: "Apple Music",
  amazon: "Amazon Music"
});

const MUSIC_PROVIDER_ORDER = Object.freeze(["spotify", "apple", "amazon"]);
const MUSIC_SETTINGS_CONTEXT_PARAM = "settings";
const MUSIC_SETTINGS_CONTEXT_VALUE = "listening";
const MUSIC_SETTINGS_SPOTIFY_RETURN_KEY = "bom_listening_settings_spotify_return";

function getContextualMusicSettingsItem(urlValue = window.location.href) {
  try {
    const url = new URL(urlValue, window.location.origin);
    if (url.searchParams.get(MUSIC_SETTINGS_CONTEXT_PARAM) !== MUSIC_SETTINGS_CONTEXT_VALUE) return null;
    const type = url.searchParams.get("share") || "";
    const title = String(url.searchParams.get("title") || "").trim().slice(0, 240);
    const artist = String(url.searchParams.get("artist") || "").trim().slice(0, 240);
    if (!["album", "song"].includes(type) || !title || !artist) return null;
    return { type, title, artist };
  } catch {
    return null;
  }
}

function getContextualMusicSettingsReturnUrl(urlValue = window.location.href) {
  const context = getContextualMusicSettingsItem(urlValue);
  if (!context) return "";
  const url = new URL(urlValue, window.location.origin);
  url.searchParams.delete(MUSIC_SETTINGS_CONTEXT_PARAM);
  return url.toString();
}

function syncMusicSettingsReturnControl() {
  const button = document.getElementById("musicSettingsReturnBtn");
  if (!button) return;
  const context = getContextualMusicSettingsItem();
  const label = button.querySelector("[data-settings-return-label]");
  button.classList.toggle("hidden", !context);
  if (!context) {
    if (label) label.textContent = "Back to selected item";
    button.removeAttribute("aria-label");
    return;
  }
  const text = `Back to ${context.title}`;
  if (label) label.textContent = text;
  button.setAttribute("aria-label", text);
}

function showContextualMusicSettingsAfterItemLoad() {
  if (!getContextualMusicSettingsItem()) return false;
  showOnlySection("settingsSection");
  syncListeningServiceControls(getPreferredListeningService());
  syncMusicSettingsReturnControl();
  window.requestAnimationFrame?.(() => window.scrollTo({ top: 0, behavior: "auto" }));
  return true;
}

function openContextualMusicSettings(item = selectedItem) {
  if (!item || !["album", "song"].includes(item.type) || !(item.title || item.name) || !item.artist) {
    showOnlySection("settingsSection");
    syncMusicSettingsReturnControl();
    return false;
  }

  const returnUrl = new URL(getItemDeepLinkUrl(item), window.location.origin);
  returnUrl.searchParams.delete(MUSIC_SETTINGS_CONTEXT_PARAM);
  ["code", "state", "error", "error_description"].forEach(parameter => returnUrl.searchParams.delete(parameter));
  const returnHref = returnUrl.toString();
  window.history.replaceState({
    ...(window.history.state || {}),
    bomShare: true,
    itemType: item.type
  }, "", returnHref);

  const settingsUrl = new URL(returnHref);
  settingsUrl.searchParams.set(MUSIC_SETTINGS_CONTEXT_PARAM, MUSIC_SETTINGS_CONTEXT_VALUE);
  window.history.pushState({
    bomMusicSettings: true,
    bomMusicSettingsReturnUrl: returnHref
  }, "", settingsUrl.toString());
  showOnlySection("settingsSection");
  syncListeningServiceControls(getPreferredListeningService());
  syncMusicSettingsReturnControl();
  window.requestAnimationFrame?.(() => {
    window.scrollTo({ top: 0, behavior: "auto" });
    document.getElementById("musicSettingsReturnBtn")?.focus({ preventScroll: true });
  });
  return true;
}

async function returnFromContextualMusicSettings() {
  const context = getContextualMusicSettingsItem();
  const returnUrl = getContextualMusicSettingsReturnUrl();
  if (!context || !returnUrl) {
    syncMusicSettingsReturnControl();
    return false;
  }

  const state = window.history.state || {};
  if (
    state.bomMusicSettings === true &&
    state.bomMusicSettingsRestored !== true &&
    state.bomMusicSettingsReturnUrl === returnUrl &&
    window.history.length > 1
  ) {
    window.history.back();
    return true;
  }

  window.history.replaceState({
    bomShare: true,
    itemType: context.type
  }, "", returnUrl);
  await handleIncomingShareLink();
  return true;
}

function preserveContextualMusicSettingsForSpotify() {
  const returnUrl = getContextualMusicSettingsReturnUrl();
  try {
    if (!returnUrl) {
      sessionStorage.removeItem(MUSIC_SETTINGS_SPOTIFY_RETURN_KEY);
      return;
    }
    sessionStorage.setItem(MUSIC_SETTINGS_SPOTIFY_RETURN_KEY, JSON.stringify({
      settingsUrl: window.location.href,
      returnUrl,
      savedAt: Date.now()
    }));
  } catch {
    // Spotify remains available when session storage is disabled.
  }
}

function restoreContextualMusicSettingsAfterSpotify() {
  let stored = null;
  try {
    stored = JSON.parse(sessionStorage.getItem(MUSIC_SETTINGS_SPOTIFY_RETURN_KEY) || "null");
    sessionStorage.removeItem(MUSIC_SETTINGS_SPOTIFY_RETURN_KEY);
  } catch {
    stored = null;
  }
  if (!stored || Date.now() - Number(stored.savedAt || 0) > 60 * 60 * 1000) return false;

  try {
    const settingsUrl = new URL(stored.settingsUrl, window.location.origin);
    const returnUrl = new URL(stored.returnUrl, window.location.origin);
    if (
      settingsUrl.origin !== window.location.origin ||
      returnUrl.origin !== window.location.origin ||
      !getContextualMusicSettingsItem(settingsUrl.toString())
    ) return false;
    window.history.replaceState({
      bomMusicSettings: true,
      bomMusicSettingsRestored: true,
      bomMusicSettingsReturnUrl: returnUrl.toString()
    }, "", settingsUrl.toString());
    syncMusicSettingsReturnControl();
    return true;
  } catch {
    return false;
  }
}

function getListeningServicePriority(service, preference) {
  const selectedServices = getListeningServicesForPreference(preference);
  if (!selectedServices.has(service)) return "secondary";
  return selectedServices.size === 1 ? "primary" : "selected";
}

function getAppleMusicSearchFallbackUrl({ type, title, artist, album = "" }) {
  const terms = [title, artist, type === "song" ? album : ""].filter(Boolean).join(" ");
  return `https://music.apple.com/gb/search?term=${encodeURIComponent(terms)}`;
}

function getAmazonMusicSearchUrl({ type, title, artist, album = "" }) {
  const terms = [title, artist, type === "song" ? album : ""].filter(Boolean).join(" ");
  return `https://music.amazon.co.uk/search/${encodeURIComponent(terms)}`;
}

function safeAppleMusicUrl(value, fallbackUrl) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && /(^|\.)music\.apple\.com$/i.test(url.hostname)
      ? url.toString()
      : fallbackUrl;
  } catch {
    return fallbackUrl;
  }
}

function scoreAppleMusicResult(result, { type, title, artist, album = "" }) {
  const expectedTitle = normaliseSpotifyMatchText(title);
  const expectedArtist = normaliseSpotifyMatchText(artist);
  const expectedAlbum = normaliseSpotifyMatchText(album);
  const resultTitle = normaliseSpotifyMatchText(type === "album" ? result?.collectionName : result?.trackName);
  const resultArtist = normaliseSpotifyMatchText(result?.artistName);
  const resultAlbum = normaliseSpotifyMatchText(result?.collectionName);
  if (!expectedTitle || !expectedArtist || resultTitle !== expectedTitle || resultArtist !== expectedArtist) return -1;
  if (type === "song" && expectedAlbum && resultAlbum !== expectedAlbum) return 2;
  return 3;
}

async function resolveAppleMusicUrl({ type, title, artist, album = "" }) {
  const fallbackUrl = getAppleMusicSearchFallbackUrl({ type, title, artist, album });
  const params = new URLSearchParams({
    term: [title, artist, type === "song" ? album : ""].filter(Boolean).join(" "),
    country: "GB",
    media: "music",
    entity: type === "album" ? "album" : "song",
    limit: "25"
  });
  try {
    const response = await fetch(`https://itunes.apple.com/search?${params}`, {
      method: "GET",
      headers: { Accept: "application/json" }
    });
    if (!response.ok) return fallbackUrl;
    const payload = await response.json();
    const match = (payload?.results || [])
      .map(result => ({ result, score: scoreAppleMusicResult(result, { type, title, artist, album }) }))
      .filter(candidate => candidate.score === 3)
      .sort((a, b) => b.score - a.score)[0]?.result;
    const exactUrl = type === "album" ? match?.collectionViewUrl : match?.trackViewUrl;
    return safeAppleMusicUrl(exactUrl, fallbackUrl);
  } catch {
    return fallbackUrl;
  }
}

const SPOTIFY_ALBUM_MATCH_CACHE_PREFIX =
  "bom_spotify_album_match_";

/*
  Exact release links are deliberately curated. They run before the
  browser cache and Spotify Search so a verified album still opens when
  OAuth, Search or the listener's API quota is unavailable.
*/
const VERIFIED_SPOTIFY_ALBUM_LINKS = Object.freeze({
  // BoM release group 9d504fde-1b02-4c14-b484-bcf94570153a;
  // contains stored track 1BgtlF5x3xm5jXA3qwMzX8 at position 10.
  "pj harvey|let england shake": Object.freeze({
    id: "2JfiVMvVhdueC48EmskS7t",
    title: "Let England Shake",
    artist: "PJ Harvey",
    externalUrl: "https://open.spotify.com/album/2JfiVMvVhdueC48EmskS7t",
    tracks: Object.freeze([
      Object.freeze({ id: "6DST3HT8zF8WpNmg9tHuaa", title: "Let England Shake", artist: "PJ Harvey", durationMs: 189280, trackNumber: 1, discNumber: 1 }),
      Object.freeze({ id: "2K7qvmfEWQm41wIJkjDBj4", title: "The Last Living Rose", artist: "PJ Harvey", durationMs: 141280, trackNumber: 2, discNumber: 1 }),
      Object.freeze({ id: "5eAcmyKEmOkdIEBopUqM4J", title: "The Glorious Land", artist: "PJ Harvey", durationMs: 214693, trackNumber: 3, discNumber: 1 }),
      Object.freeze({ id: "64EePXuDYpMZMvaTT7k8vi", title: "The Words That Maketh Murder", artist: "PJ Harvey", durationMs: 225840, trackNumber: 4, discNumber: 1 }),
      Object.freeze({ id: "7Bw5XYKi9fBoFbXFoE8PVN", title: "All And Everyone", artist: "PJ Harvey", durationMs: 339880, trackNumber: 5, discNumber: 1 }),
      Object.freeze({ id: "1u0lFRxxwIqigbkFCRprpV", title: "On Battleship Hill", artist: "PJ Harvey", durationMs: 247666, trackNumber: 6, discNumber: 1 }),
      Object.freeze({ id: "24AljyKuKotlF2cypaBler", title: "England", artist: "PJ Harvey", durationMs: 191080, trackNumber: 7, discNumber: 1 }),
      Object.freeze({ id: "0fAoPbcLqVYS11D3Eds7J7", title: "In The Dark Places", artist: "PJ Harvey", durationMs: 179546, trackNumber: 8, discNumber: 1 }),
      Object.freeze({ id: "7wRQFEIEpRsO3ULL0XGezV", title: "Bitter Branches", artist: "PJ Harvey", durationMs: 149666, trackNumber: 9, discNumber: 1 }),
      Object.freeze({ id: "1BgtlF5x3xm5jXA3qwMzX8", title: "Hanging In The Wire", artist: "PJ Harvey", durationMs: 162360, trackNumber: 10, discNumber: 1 }),
      Object.freeze({ id: "3DG8F4L82QAQzpcdCQonab", title: "Written On The Forehead", artist: "PJ Harvey", durationMs: 219920, trackNumber: 11, discNumber: 1 }),
      Object.freeze({ id: "2DIwxNx5knXRodNGruJdtM", title: "The Colour Of The Earth", artist: "PJ Harvey", durationMs: 153613, trackNumber: 12, discNumber: 1 })
    ])
  }),
  "kings of leon|come around sundown": Object.freeze({
    id: "3GQy3QdRfl7RZUix1rhLtB",
    title: "Come Around Sundown",
    artist: "Kings of Leon",
    externalUrl: "https://open.spotify.com/album/3GQy3QdRfl7RZUix1rhLtB",
    tracks: Object.freeze([
      Object.freeze({ id: "0O53YcPBLyveU0jVYZpUgk", title: "The End", artist: "Kings of Leon", durationMs: 264013, trackNumber: 1, discNumber: 1 }),
      Object.freeze({ id: "33DxzZNm85rorgfnilllJg", title: "Radioactive", artist: "Kings of Leon", durationMs: 206186, trackNumber: 2, discNumber: 1 }),
      Object.freeze({ id: "0Xy9xPPs2zRRFqljGqKXel", title: "Pyro", artist: "Kings of Leon", durationMs: 250533, trackNumber: 3, discNumber: 1 }),
      Object.freeze({ id: "6Rxw4I2PrJsmx4dbOOylFr", title: "Mary", artist: "Kings of Leon", durationMs: 205373, trackNumber: 4, discNumber: 1 }),
      Object.freeze({ id: "1lu411ckjAVeJLtnBEkyoi", title: "The Face", artist: "Kings of Leon", durationMs: 208186, trackNumber: 5, discNumber: 1 }),
      Object.freeze({ id: "5fTHd5hWoCsUiTLhtr1NPi", title: "The Immortals", artist: "Kings of Leon", durationMs: 208933, trackNumber: 6, discNumber: 1 }),
      Object.freeze({ id: "4AgUbBmuFf2W1V4eYcE8nl", title: "Back Down South", artist: "Kings of Leon", durationMs: 241226, trackNumber: 7, discNumber: 1 }),
      Object.freeze({ id: "3XfBtSgQcJAja7ViJ7iYKZ", title: "Beach Side", artist: "Kings of Leon", durationMs: 170960, trackNumber: 8, discNumber: 1 }),
      Object.freeze({ id: "6c9NbUwoLrOof5aLaSK4da", title: "No Money", artist: "Kings of Leon", durationMs: 185880, trackNumber: 9, discNumber: 1 }),
      Object.freeze({ id: "5mWHX7RApP05snGIZh2gDb", title: "Pony Up", artist: "Kings of Leon", durationMs: 184626, trackNumber: 10, discNumber: 1 }),
      Object.freeze({ id: "2uDXoZot9AtykYylsLHlpL", title: "Birthday", artist: "Kings of Leon", durationMs: 195426, trackNumber: 11, discNumber: 1 }),
      Object.freeze({ id: "2vffSQvTWUFTGkrrfkSqAu", title: "Mi Amigo", artist: "Kings of Leon", durationMs: 246800, trackNumber: 12, discNumber: 1 }),
      Object.freeze({ id: "5fHudjMqR2LxxdgaJHZnQo", title: "Pickup Truck", artist: "Kings of Leon", durationMs: 284600, trackNumber: 13, discNumber: 1 })
    ])
  })
});

function getSpotifyAlbumIdentityKey(album) {
  return [
    normaliseSpotifyMatchText(album?.artist),
    normaliseSpotifyMatchText(album?.title)
  ].join("|");
}

function getVerifiedSpotifyAlbumMatch(album) {
  const verified =
    VERIFIED_SPOTIFY_ALBUM_LINKS[
      getSpotifyAlbumIdentityKey(album)
    ];

  if (!verified) return null;

  return {
    id: verified.id,
    uri: `spotify:album:${verified.id}`,
    name: verified.title,
    artists: [{ name: verified.artist }],
    externalUrl: verified.externalUrl,
    external_urls: {
      spotify: verified.externalUrl
    },
    tracks: verified.tracks || [],
    identitySource: "verified-direct-link"
  };
}

function isValidSpotifyTrackId(value) {
  return /^[A-Za-z0-9]{22}$/.test(
    String(value || "").trim()
  );
}

function resolveAlbumTrackSpotifyId({
  storedTrackId = "",
  albumTitle = "",
  albumArtist = "",
  trackTitle = "",
  trackNumber = 0,
  discNumber = 1
}) {
  const storedId = String(storedTrackId || "").trim();
  if (isValidSpotifyTrackId(storedId)) return storedId;

  const verifiedAlbum = getVerifiedSpotifyAlbumMatch({
    title: albumTitle,
    artist: albumArtist
  });
  const positionMatches = (verifiedAlbum?.tracks || []).filter(
    (track) =>
      Number(track?.trackNumber) === Number(trackNumber) &&
      Number(track?.discNumber || 1) === Number(discNumber || 1)
  );
  const exactTitleMatches = positionMatches.filter(
    (track) =>
      normaliseSpotifyMatchText(track?.title) ===
      normaliseSpotifyMatchText(trackTitle)
  );
  const verifiedTrack = exactTitleMatches.length === 1
    ? exactTitleMatches[0]
    : null;

  return isValidSpotifyTrackId(verifiedTrack?.id)
    ? verifiedTrack.id
    : "";
}

function buildAlbumTrackSpotifyAction({
  spotifyTrackId = "",
  title = "",
  artist = "",
  album = ""
}) {
  const trackId = isValidSpotifyTrackId(spotifyTrackId)
    ? String(spotifyTrackId).trim()
    : "";
  const searchTerms = `${title} ${artist}`.trim();
  const href = trackId
    ? `https://open.spotify.com/track/${trackId}`
    : searchTerms
      ? getSpotifySearchFallbackUrl({ title, artist })
      : "";

  if (!href) {
    return `
      <span
        class="track-spotify-link is-unavailable"
        aria-disabled="true"
      >Spotify link unavailable</span>
    `;
  }

  const isExact = Boolean(trackId);
  const visibleLabel = isExact
    ? "Open track in Spotify"
    : "Search track in Spotify";
  const accessibleSubject = [
    title || "this track",
    artist ? `by ${artist}` : ""
  ].filter(Boolean).join(" ");
  const accessibleLabel = isExact
    ? `Open ${accessibleSubject} in Spotify (opens in a new tab)`
    : `Search for ${accessibleSubject} in Spotify (opens in a new tab)`;

  return `
    <a
      class="spotify-open-externally-btn track-spotify-link"
      data-spotify-track-action="external"
      data-spotify-link-kind="${isExact ? "exact" : "search"}"
      data-provider-type="song"
      data-provider-title="${escapeHtml(title)}"
      data-provider-artist="${escapeHtml(artist)}"
      data-provider-album="${escapeHtml(album)}"
      href="${escapeHtml(href)}"
      target="_blank"
      rel="noopener noreferrer"
      aria-label="${escapeHtml(accessibleLabel)}"
    ><span aria-hidden="true">↗</span><span>${visibleLabel}</span></a>
  `;
}

function getSpotifyAlbumMatchCacheKey(album) {
  return (
    SPOTIFY_ALBUM_MATCH_CACHE_PREFIX +
    getSpotifyAlbumIdentityKey(album)
  );
}

function getCachedSpotifyAlbumMatch(album) {
  try {
    const cached = JSON.parse(
      localStorage.getItem(
        getSpotifyAlbumMatchCacheKey(album)
      ) || "null"
    );

    return cached?.externalUrl ? cached : null;
  } catch {
    return null;
  }
}

function cacheSpotifyAlbumMatch(bomAlbum, spotifyAlbum) {
  const externalUrl =
    spotifyAlbum?.external_urls?.spotify || "";

  if (!externalUrl) return;

  localStorage.setItem(
    getSpotifyAlbumMatchCacheKey(bomAlbum),
    JSON.stringify({
      id: spotifyAlbum.id || "",
      uri: spotifyAlbum.uri || "",
      name: spotifyAlbum.name || "",
      externalUrl,
      matchedAt: new Date().toISOString()
    })
  );
}

async function searchSpotifyAlbumForBoMAlbum(bomAlbum) {
  const verifiedMatch =
    getVerifiedSpotifyAlbumMatch(bomAlbum);

  if (verifiedMatch) {
    return verifiedMatch;
  }

  const cachedMatch =
    getCachedSpotifyAlbumMatch(bomAlbum);

  if (cachedMatch) {
    return cachedMatch;
  }

  const wantedTitle =
    normaliseSpotifyMatchText(bomAlbum.title);

  const wantedArtist =
    normaliseSpotifyMatchText(bomAlbum.artist);

  const queries = [
    `album:${bomAlbum.title} artist:${bomAlbum.artist}`,
    `"${bomAlbum.title}" "${bomAlbum.artist}"`,
    `${bomAlbum.title} ${bomAlbum.artist}`
  ];

  let candidates = [];

  for (const query of queries) {
    const searchData = await spotifyApiRequest(
      `/search?${new URLSearchParams({
        q: query,
        type: "album",
        limit: "10"
      }).toString()}`
    );

    candidates.push(
      ...(searchData?.albums?.items || [])
    );

    if (candidates.length >= 20) {
      break;
    }
  }

  const uniqueCandidates = Array.from(
    new Map(
      candidates
        .filter(Boolean)
        .map((candidate) => [
          candidate.id,
          candidate
        ])
    ).values()
  );

  if (!uniqueCandidates.length) {
    return null;
  }

  const scoredCandidates =
    uniqueCandidates
      .map((candidate) => {
        const candidateTitle =
          normaliseSpotifyMatchText(
            candidate.name
          );

        const candidateArtists =
          (candidate.artists || [])
            .map((artist) =>
              normaliseSpotifyMatchText(
                artist.name
              )
            )
            .join(" ");

        let score = 0;

        if (candidateTitle === wantedTitle) {
          score += 120;
        } else if (
          candidateTitle.includes(wantedTitle) ||
          wantedTitle.includes(candidateTitle)
        ) {
          score += 80;
        } else {
          const wantedWords =
            new Set(
              wantedTitle
                .split(" ")
                .filter((word) => word.length > 2)
            );

          const candidateWords =
            new Set(
              candidateTitle
                .split(" ")
                .filter((word) => word.length > 2)
            );

          const sharedWords =
            [...wantedWords].filter((word) =>
              candidateWords.has(word)
            ).length;

          score += sharedWords * 12;
        }

        if (candidateArtists === wantedArtist) {
          score += 120;
        } else if (
          candidateArtists.includes(wantedArtist) ||
          wantedArtist.includes(candidateArtists)
        ) {
          score += 90;
        }

        return {
          candidate,
          score
        };
      })
      .sort((a, b) => b.score - a.score);

  const bestMatch =
    scoredCandidates[0];

  /*
    Artist agreement is weighted heavily, so this accepts legitimate
    Spotify titles that include subtitles, territories or expanded
    release names, such as The Rolling Stones' first UK/US albums.
  */
  if (!bestMatch || bestMatch.score < 150) {
    console.warn(
      "No confident Spotify album match:",
      bomAlbum,
      scoredCandidates.slice(0, 3)
    );

    return null;
  }

  cacheSpotifyAlbumMatch(
    bomAlbum,
    bestMatch.candidate
  );

  return bestMatch.candidate;
}

function buildMusicProviderPanel({
  type,
  title,
  artist,
  album = ""
}) {
  if (!title || !artist) return "";

  const preference = getPreferredListeningService();
  const selectedServices = getListeningServicesForPreference(preference);
  const layout = selectedServices.size > 1 ? "multi" : "single";

  const playerId =
    "spotify-embed-" +
    Math.random().toString(36).slice(2);

  const spotifyLogo = `<svg class="music-service-logo" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="12" fill="#1ed760"/><path d="M6.1 8.1c3.9-1.1 8.1-.8 11.6.9" fill="none" stroke="#08130d" stroke-width="1.8" stroke-linecap="round"/><path d="M6.8 11.5c3.3-.9 7-.6 10 .8" fill="none" stroke="#08130d" stroke-width="1.6" stroke-linecap="round"/><path d="M7.4 14.7c2.8-.7 5.8-.5 8.4.7" fill="none" stroke="#08130d" stroke-width="1.5" stroke-linecap="round"/></svg>`;
  const appleMusicLogo = `<svg class="music-service-logo" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><defs><linearGradient id="apple-music-gradient-${escapeHtml(playerId)}" x1="3" y1="2" x2="21" y2="22" gradientUnits="userSpaceOnUse"><stop stop-color="#fa57c1"/><stop offset=".5" stop-color="#f83f74"/><stop offset="1" stop-color="#fa233b"/></linearGradient></defs><rect width="24" height="24" rx="5.5" fill="url(#apple-music-gradient-${escapeHtml(playerId)})"/><path d="M16.9 6.1v8.3c0 1.5-1.2 2.7-2.8 2.7-1.2 0-2.2-.7-2.2-1.7 0-1.1 1-1.9 2.4-1.9.4 0 .8.1 1.1.2V8.8l-5.5 1.1v5.6c0 1.5-1.2 2.7-2.8 2.7-1.2 0-2.2-.7-2.2-1.7 0-1.1 1-1.9 2.4-1.9.4 0 .8.1 1.1.2V7.7l8.5-1.6Z" fill="#fff"/></svg>`;
  const amazonMusicLogo = `<svg class="music-service-logo" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><rect width="24" height="24" rx="5.5" fill="#131921"/><path d="M15.7 14.2c-.5.4-1.2.6-1.8.6-1 0-1.6-.6-1.6-1.5 0-1.1.8-1.8 2.2-1.8.4 0 .8 0 1.2.1v-.4c0-.9-.4-1.3-1.4-1.3-.6 0-1.3.2-2 .5l-.5-1.3c.9-.4 1.9-.7 2.9-.7 1.9 0 2.8.9 2.8 2.6v3.7h-1.7l-.1-.5Zm0-1.5c-.3-.1-.6-.1-.9-.1-.6 0-.9.2-.9.6s.3.6.8.6c.4 0 .8-.1 1.1-.4v-.7Z" fill="#fff"/><path d="M6 16.4c3.4 1.8 7.8 2 11.4.2" fill="none" stroke="#ff9900" stroke-width="1.6" stroke-linecap="round"/><path d="m16.6 15.7 1.5.1-.5 1.4" fill="none" stroke="#ff9900" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  const logos = {
    spotify: spotifyLogo,
    apple: appleMusicLogo,
    amazon: amazonMusicLogo
  };
  const buttonMarkup = Object.fromEntries(MUSIC_PROVIDER_ORDER.map(service => {
    const priority = getListeningServicePriority(service, preference);
    const serviceClass = service === "apple" ? "apple" : service;
    const playerTarget = service === "spotify"
      ? ` data-player-target="${escapeHtml(playerId)}"`
      : "";
    return [service, `
      <button
        type="button"
        class="music-provider-play-btn music-provider-${serviceClass}-btn"
        data-music-service="${service}"
        data-service-priority="${priority}"
        data-provider-type="${escapeHtml(type)}"
        data-provider-title="${escapeHtml(title)}"
        data-provider-artist="${escapeHtml(artist)}"
        data-provider-album="${escapeHtml(album)}"${playerTarget}
        aria-label="Listen on ${MUSIC_PROVIDER_LABELS[service]}"
      >
        ${logos[service]}
        <span data-music-service-label="true">${priority === "secondary" ? MUSIC_PROVIDER_LABELS[service] : `Listen on ${MUSIC_PROVIDER_LABELS[service]}`}</span>
      </button>
    `];
  }));
  const selectedButtonMarkup = MUSIC_PROVIDER_ORDER
    .filter(service => selectedServices.has(service))
    .map(service => buttonMarkup[service])
    .join("");
  const secondaryButtonMarkup = MUSIC_PROVIDER_ORDER
    .filter(service => !selectedServices.has(service))
    .map(service => buttonMarkup[service])
    .join("");
  const headingId = `music-provider-heading-${playerId}`;
  const itemLabel = type === "album" ? "album" : "track";

  return `
    <section class="music-provider-panel" data-music-provider-panel="true" data-provider-type="${escapeHtml(type)}" aria-labelledby="${escapeHtml(headingId)}">
      <div class="music-provider-header">
        <h3 id="${escapeHtml(headingId)}" class="music-provider-title">Listen to this ${itemLabel}</h3>
        <button type="button" class="music-provider-settings-btn" data-open-listening-settings="true" aria-controls="settingsSection" aria-label="Open music preferences in Settings">
          <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 4v6M8 14v6"/></svg>
          <span>Music preferences</span>
        </button>
      </div>

      <div class="music-provider-actions">
        <div class="music-provider-buttons is-${layout}-preference" data-selected-service-count="${selectedServices.size}" role="group" aria-label="Listen to this ${itemLabel}">
          <div class="music-provider-selected-services" data-music-provider-selected-services="true">
            ${selectedButtonMarkup}
          </div>
          <div class="music-provider-secondary-row${secondaryButtonMarkup ? "" : " hidden"}" data-music-provider-secondary-row="true">
            <span class="music-provider-secondary-label">Also available on</span>
            <div class="music-provider-secondary-services" data-music-provider-secondary-services="true">
              ${secondaryButtonMarkup}
            </div>
          </div>
        </div>
      </div>

      <div
        id="${escapeHtml(playerId)}"
        class="spotify-embed-container hidden"
        aria-live="polite"
      ></div>
    </section>
  `;
}

function syncListeningServiceControls(preference) {
  const selectedServices = getListeningServicesForPreference(preference);
  document.querySelectorAll("[data-listening-service]").forEach(option => {
    const selected = option.dataset.listeningService === preference;
    option.setAttribute("aria-checked", String(selected));
    option.tabIndex = selected ? 0 : -1;
  });
  document.querySelectorAll("[data-music-provider-panel='true']").forEach(panel => {
    const group = panel.querySelector(".music-provider-buttons");
    const selectedRow = panel.querySelector("[data-music-provider-selected-services]");
    const secondaryRow = panel.querySelector("[data-music-provider-secondary-row]");
    const secondaryServices = panel.querySelector("[data-music-provider-secondary-services]");
    if (!group || !selectedRow || !secondaryRow || !secondaryServices) return;
    group.classList.toggle("is-single-preference", selectedServices.size === 1);
    group.classList.toggle("is-multi-preference", selectedServices.size > 1);
    group.dataset.selectedServiceCount = String(selectedServices.size);
    const selectedButtons = [];
    const secondaryButtons = [];
    MUSIC_PROVIDER_ORDER.forEach(service => {
      const button = panel.querySelector(`[data-music-service="${service}"]`);
      if (!button) return;
      const priority = getListeningServicePriority(service, preference);
      button.dataset.servicePriority = priority;
      const label = button.querySelector("[data-music-service-label]");
      if (label) {
        label.textContent = priority === "secondary"
          ? MUSIC_PROVIDER_LABELS[service]
          : `Listen on ${MUSIC_PROVIDER_LABELS[service]}`;
      }
      (priority === "secondary" ? secondaryButtons : selectedButtons).push(button);
    });
    selectedRow.replaceChildren(...selectedButtons);
    secondaryServices.replaceChildren(...secondaryButtons);
    secondaryRow.classList.toggle("hidden", secondaryButtons.length === 0);
  });
}

async function openWithAppleMusic({ type, title, artist, album = "", button = null }) {
  const fallbackUrl = getAppleMusicSearchFallbackUrl({ type, title, artist, album });
  const appleWindow = window.open(fallbackUrl, "_blank");
  if (appleWindow) appleWindow.opener = null;
  const originalText = button?.innerHTML || "";
  if (button) {
    button.disabled = true;
    button.innerHTML = "<span>Finding in Apple Music…</span>";
  }
  try {
    void recordMusicProviderClick({ provider: "apple_music", type, title, artist, album });
    const resolvedUrl = await resolveAppleMusicUrl({ type, title, artist, album });
    if (appleWindow) appleWindow.location.replace(resolvedUrl);
    else window.location.assign(resolvedUrl);
  } finally {
    if (button) {
      button.disabled = false;
      button.innerHTML = originalText;
    }
  }
}

function openWithAmazonMusic({ type, title, artist, album = "" }) {
  const amazonMusicUrl = getAmazonMusicSearchUrl({ type, title, artist, album });
  void recordMusicProviderClick({ provider: "amazon_music", type, title, artist, album });
  const amazonWindow = window.open(amazonMusicUrl, "_blank");
  if (amazonWindow) amazonWindow.opener = null;
  else window.location.assign(amazonMusicUrl);
}

document.addEventListener("click", event => {
  const spotifySettingsShortcut = event.target.closest?.(
    "[data-connect-spotify-from-player]"
  );
  if (spotifySettingsShortcut) {
    event.preventDefault();
    event.stopPropagation();
    openContextualMusicSettings();
    const focusConnectButton = () => {
      const connectButton = document.getElementById("connectSpotifyBtn");
      connectButton?.scrollIntoView?.({
        behavior: "smooth",
        block: "center"
      });
      connectButton?.focus?.({ preventScroll: true });
    };
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(focusConnectButton);
    } else {
      focusConnectButton();
    }
    return;
  }
  const returnButton = event.target.closest?.("[data-return-from-listening-settings]");
  if (returnButton) {
    event.preventDefault();
    event.stopPropagation();
    void returnFromContextualMusicSettings();
    return;
  }
  const settingsShortcut = event.target.closest?.("[data-open-listening-settings]");
  if (settingsShortcut) {
    event.preventDefault();
    event.stopPropagation();
    openContextualMusicSettings();
    return;
  }
  const option = event.target.closest?.("[data-listening-service]");
  if (!option) return;
  event.preventDefault();
  event.stopPropagation();
  syncListeningServiceControls(setPreferredListeningService(option.dataset.listeningService));
}, true);

document.addEventListener("keydown", event => {
  const option = event.target.closest?.("[data-listening-service]");
  if (!option || !["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End"].includes(event.key)) return;
  const choices = [...option.closest("[role='radiogroup']").querySelectorAll("[data-listening-service]")];
  const current = choices.indexOf(option);
  const next = event.key === "Home" ? 0 : event.key === "End" ? choices.length - 1 :
    (current + (["ArrowRight", "ArrowDown"].includes(event.key) ? 1 : -1) + choices.length) % choices.length;
  event.preventDefault();
  choices[next].click();
  choices[next].focus();
}, true);

syncListeningServiceControls(getPreferredListeningService());

function getSpotifySearchFallbackUrl({
  title,
  artist
}) {
  return (
    "https://open.spotify.com/search/" +
    encodeURIComponent(
      `${title} ${artist}`.trim()
    )
  );
}


function getMusicProviderItemKey({
  type,
  title,
  artist,
  album = ""
}) {
  return [
    normaliseSpotifyMatchText(type),
    normaliseSpotifyMatchText(artist),
    normaliseSpotifyMatchText(title),
    normaliseSpotifyMatchText(album)
  ].join("|");
}

async function recordMusicProviderClick({
  provider,
  type,
  title,
  artist,
  album = ""
}) {
  try {
    const itemKey =
      getMusicProviderItemKey({
        type,
        title,
        artist,
        album
      });

    if (
      !provider ||
      !itemKey ||
      !title ||
      !artist
    ) {
      return null;
    }

    const { data, error } =
      await supabaseClient.rpc(
        "record_music_provider_click",
        {
          p_provider: provider,
          p_item_type: type,
          p_item_key: itemKey,
          p_title: title,
          p_artist: artist,
          p_album: album || null
        }
      );

    if (error) {
      console.warn(
        "Music provider click tracking failed:",
        error
      );

      return null;
    }

    return Number(data || 0) || null;
  } catch (error) {
    console.warn(
      "Music provider click tracking failed:",
      error
    );

    return null;
  }
}

function getSpotifyEntityId(spotifyItem) {
  if (spotifyItem?.id) return spotifyItem.id;

  const uri = spotifyItem?.uri || "";
  if (uri.includes(":")) {
    return uri.split(":").pop() || "";
  }

  const url =
    spotifyItem?.external_urls?.spotify ||
    spotifyItem?.externalUrl ||
    "";

  const match = url.match(
    /open\.spotify\.com\/(?:intl-[^/]+\/)?(?:track|album)\/([A-Za-z0-9]+)/
  );

  return match?.[1] || "";
}

function buildSpotifyEmbedUrl({
  type,
  spotifyItem
}) {
  const entityId =
    getSpotifyEntityId(spotifyItem);

  if (!entityId) return "";

  const entityType =
    type === "album" ? "album" : "track";

  return (
    `https://open.spotify.com/embed/${entityType}/` +
    encodeURIComponent(entityId) +
    "?utm_source=generator&theme=0"
  );
}

const SPOTIFY_IFRAME_API_SRC =
  "https://open.spotify.com/embed/iframe-api/v1";

let spotifyIframeApi = null;
let spotifyIframeApiPromise = null;
let activeSpotifyAlbumPlayer = null;
let spotifyAlbumPlayerGeneration = 0;
let spotifyAlbumRenderRequestGeneration = 0;
const spotifyTrackOEmbedRequests = new Map();

function isCurrentSpotifyAlbumRenderRequest(
  requestGeneration,
  target
) {
  return (
    (!requestGeneration ||
      requestGeneration === spotifyAlbumRenderRequestGeneration) &&
    target?.isConnected !== false
  );
}

function getSpotifyTrackIdFromPlayingUri(value) {
  const text = String(value || "").trim();
  const uriMatch = text.match(/^spotify:track:([A-Za-z0-9]{22})$/i);
  if (uriMatch) return uriMatch[1];
  const urlMatch = text.match(
    /open\.spotify\.com\/(?:intl-[^/]+\/)?track\/([A-Za-z0-9]{22})/i
  );
  return urlMatch?.[1] || "";
}

function getSpotifyAlbumTrackRows(root = document) {
  return [
    ...root.querySelectorAll(
      ".track-row-table[data-track-title][data-track-artist]"
    )
  ];
}

function getSpotifyCandidateTrackIds(track) {
  return [
    track?.id,
    getSpotifyTrackIdFromPlayingUri(track?.uri),
    track?.linked_from?.id,
    getSpotifyTrackIdFromPlayingUri(track?.linked_from?.uri)
  ].filter((id, index, values) =>
    /^[A-Za-z0-9]{22}$/.test(String(id || "")) &&
    values.indexOf(id) === index
  );
}

function getSpotifyCandidateTrackTitle(track) {
  return String(track?.name || track?.title || "").trim();
}

function getSpotifyCandidateTrackArtist(track) {
  const artists = (track?.artists || [])
    .map((artist) => artist?.name)
    .filter(Boolean)
    .join(", ");
  return String(artists || track?.artist || track?.subtitle || "").trim();
}

// Album embeds keep reporting spotify:album:* after track changes. Spotify's
// event duration is track-specific, but can differ from catalogue duration by
// a few milliseconds, so accept only one conservative nearby match.
const SPOTIFY_DURATION_MATCH_TOLERANCE_MS = 500;

function getSpotifyCandidateTrackDurationMs(track) {
  const durationMs = Number(
    track?.duration_ms ??
    track?.durationMs ??
    0
  );
  return Number.isFinite(durationMs) && durationMs > 0
    ? durationMs
    : 0;
}

function findSpotifyAlbumRowForDuration(
  durationMs,
  durationCandidates = []
) {
  const playbackDuration = Number(durationMs || 0);
  if (!Number.isFinite(playbackDuration) || playbackDuration <= 0) {
    return null;
  }

  const findUniqueMatch = (candidates) => {
    const matchingRows = new Set(
      candidates
        .filter((candidate) =>
          Math.abs(candidate.durationMs - playbackDuration) <=
          SPOTIFY_DURATION_MATCH_TOLERANCE_MS
        )
        .map((candidate) => candidate.row)
        .filter(Boolean)
    );
    return matchingRows.size === 1
      ? [...matchingRows][0]
      : null;
  };

  const spotifyCandidates = durationCandidates.filter(
    (candidate) => candidate.source === "spotify"
  );
  // Prefer exact Spotify metadata over BoM durations, which may be rounded to
  // the displayed second and therefore collide across different tracks.
  const spotifyMatch = findUniqueMatch(spotifyCandidates);
  if (spotifyMatch) return spotifyMatch;

  const hasNearbySpotifyCandidate = spotifyCandidates.some((candidate) =>
    Math.abs(candidate.durationMs - playbackDuration) <=
    SPOTIFY_DURATION_MATCH_TOLERANCE_MS
  );
  if (hasNearbySpotifyCandidate) return null;

  return findUniqueMatch(
    durationCandidates.filter((candidate) => candidate.source !== "spotify")
  );
}

function findSpotifyAlbumRowForTrack(track, rows) {
  const candidateIds = getSpotifyCandidateTrackIds(track);
  const storedIdMatch = rows.find((row) =>
    candidateIds.includes(String(row.dataset.spotifyTrackId || ""))
  );
  if (storedIdMatch) return storedIdMatch;

  const title = normaliseSpotifyMatchText(
    getSpotifyCandidateTrackTitle(track)
  );
  let matches = title
    ? rows.filter((row) =>
        normaliseSpotifyMatchText(row.dataset.trackTitle) === title
      )
    : [];

  const artist = normaliseSpotifyMatchText(
    getSpotifyCandidateTrackArtist(track)
  );
  if (artist && matches.length > 1) {
    const artistMatches = matches.filter((row) =>
      normaliseSpotifyMatchText(row.dataset.trackArtist) === artist
    );
    if (artistMatches.length) matches = artistMatches;
  }

  const discNumber = Number(
    track?.disc_number || track?.discNumber || 0
  );
  const trackNumber = Number(
    track?.track_number || track?.trackNumber || track?.position || 0
  );
  if (matches.length === 1) return matches[0];

  if (trackNumber > 0) {
    const positionCandidates = matches.length > 1 ? matches : rows;
    const positionMatches = positionCandidates.filter((row) => {
      const rowDisc = Number(row.dataset.discNumber || 1);
      const rowTrack = Number(
        row.dataset.discTrackNumber || row.dataset.trackPosition || 0
      );
      return rowTrack === trackNumber && (!discNumber || rowDisc === discNumber);
    });
    if (positionMatches.length === 1) return positionMatches[0];
  }

  return null;
}

function buildSpotifyAlbumTrackRowMap(
  tracks = [],
  root = document
) {
  const rows = getSpotifyAlbumTrackRows(root);
  const rowByTrackId = new Map();
  const durationCandidates = [];

  rows.forEach((row) => {
    const storedId = String(
      row.dataset.spotifyTrackId || ""
    );
    if (/^[A-Za-z0-9]{22}$/.test(storedId)) {
      rowByTrackId.set(storedId, row);
    }
    const rowDurationMs = Number(
      row.dataset.trackDurationMs || 0
    );
    if (Number.isFinite(rowDurationMs) && rowDurationMs > 0) {
      durationCandidates.push({
        durationMs: rowDurationMs,
        source: "row",
        row
      });
    }
  });

  (tracks || []).forEach((track) => {
    const row = findSpotifyAlbumRowForTrack(track, rows);
    if (!row) return;
    getSpotifyCandidateTrackIds(track).forEach((id) => {
      rowByTrackId.set(id, row);
    });
    const durationMs = getSpotifyCandidateTrackDurationMs(track);
    if (durationMs) {
      durationCandidates.push({
        durationMs,
        source: "spotify",
        row
      });
    }
  });

  return { rows, rowByTrackId, durationCandidates };
}

function getProvidedSpotifyAlbumTracks(spotifyItem) {
  const providedTracks = Array.isArray(spotifyItem?.tracks)
    ? spotifyItem.tracks
    : Array.isArray(spotifyItem?.tracks?.items)
      ? spotifyItem.tracks.items
      : [];
  return providedTracks;
}

async function getSpotifyAlbumTracksForHighlight(spotifyItem) {
  const providedTracks = getProvidedSpotifyAlbumTracks(spotifyItem);
  if (providedTracks.length) return providedTracks;

  const albumId = getSpotifyEntityId(spotifyItem);
  if (!albumId) return [];

  try {
    if (!await getValidSpotifyAccessToken()) return [];
    const tracks = [];
    for (let offset = 0; offset < 500; offset += 50) {
      const page = await spotifyApiRequest(
        `/albums/${encodeURIComponent(albumId)}/tracks?limit=50&offset=${offset}`
      );
      const items = page?.items || [];
      tracks.push(...items);
      if (!page?.next || items.length < 50) break;
    }
    return tracks;
  } catch (error) {
    console.warn(
      "Spotify album track identities unavailable:",
      error?.message || error
    );
    return [];
  }
}

function clearSpotifyNowPlayingHighlight(root = null) {
  const scope = root || activeSpotifyAlbumPlayer?.rowRoot || document;
  getSpotifyAlbumTrackRows(scope).forEach((row) => {
    row.classList.remove(
      "is-spotify-now-playing",
      "is-spotify-playback-paused",
      "is-spotify-playback-buffering"
    );
    row.removeAttribute("aria-current");
    delete row.dataset.spotifyPlaybackState;
    const status = row.querySelector(
      "[data-spotify-now-playing-status]"
    );
    status?.setAttribute("aria-hidden", "true");
    const label = row.querySelector(
      "[data-spotify-playback-label]"
    );
    if (label) label.textContent = "Now Playing";
  });
}

function showSpotifyNowPlayingHighlight(row, state, root) {
  if (!row) {
    clearSpotifyNowPlayingHighlight(root);
    return false;
  }

  const paused = state?.isPaused === true;
  const buffering = state?.isBuffering === true;
  const labelText = buffering
    ? "Buffering"
    : paused
      ? "Paused"
      : "Now Playing";
  const playbackState = buffering
    ? "buffering"
    : paused
      ? "paused"
      : "playing";

  if (
    row.classList.contains("is-spotify-now-playing") &&
    row.dataset.spotifyPlaybackState === playbackState
  ) {
    return true;
  }

  clearSpotifyNowPlayingHighlight(root);
  row.classList.add("is-spotify-now-playing");
  row.classList.toggle("is-spotify-playback-paused", paused);
  row.classList.toggle("is-spotify-playback-buffering", buffering);
  row.dataset.spotifyPlaybackState = playbackState;
  row.setAttribute("aria-current", "true");
  row.querySelector("[data-spotify-now-playing-status]")
    ?.setAttribute("aria-hidden", "false");
  const label = row.querySelector("[data-spotify-playback-label]");
  if (label) label.textContent = labelText;
  return true;
}

async function getSpotifyTrackTitleFromOEmbed(trackId) {
  if (!/^[A-Za-z0-9]{22}$/.test(String(trackId || ""))) return "";
  const cached = spotifyTrackOEmbedRequests.get(trackId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.promise;
  }
  if (cached) spotifyTrackOEmbedRequests.delete(trackId);

  const entry = { promise: null, expiresAt: Number.POSITIVE_INFINITY };
  const request = (async () => {
    const spotifyUrl = `https://open.spotify.com/track/${trackId}`;
    const controller =
      typeof AbortController === "function"
        ? new AbortController()
        : null;
    let timeout = null;
    try {
      const response = await Promise.race([
        fetch(
          `https://open.spotify.com/oembed?${new URLSearchParams({ url: spotifyUrl })}`,
          {
            headers: { Accept: "application/json" },
            ...(controller ? { signal: controller.signal } : {})
          }
        ),
        new Promise((_, reject) => {
          timeout = window.setTimeout(() => {
            controller?.abort();
            reject(new Error("Spotify oEmbed timed out."));
          }, 8000);
        })
      ]);
      if (!response.ok) return "";
      const data = await response.json();
      return String(data?.title || "").trim();
    } finally {
      if (timeout !== null) window.clearTimeout(timeout);
    }
  })().catch(() => "").then((title) => {
    if (!title) entry.expiresAt = Date.now() + 30000;
    return title;
  });
  entry.promise = request;
  spotifyTrackOEmbedRequests.set(trackId, entry);
  return request;
}

async function applySpotifyAlbumPlaybackState(player, playbackData, state) {
  if (!player || activeSpotifyAlbumPlayer !== player) return false;
  const data = typeof playbackData === "string"
    ? { playingURI: playbackData }
    : playbackData || {};
  const playingUri = String(data.playingURI || "");
  const trackId = getSpotifyTrackIdFromPlayingUri(playingUri);
  const isAlbumContext = playingUri === player.albumUri;
  if (!trackId && !isAlbumContext) {
    clearSpotifyNowPlayingHighlight(player.rowRoot);
    return false;
  }

  let row = trackId
    ? player.rowByTrackId.get(trackId) || null
    : findSpotifyAlbumRowForDuration(
        data.duration,
        player.durationCandidates
      );
  if (!row && trackId) {
    if (player.rows.some((candidate) =>
      candidate.classList.contains("is-spotify-now-playing")
    )) {
      clearSpotifyNowPlayingHighlight(player.rowRoot);
    }
    const title = await getSpotifyTrackTitleFromOEmbed(trackId);
    if (
      activeSpotifyAlbumPlayer !== player ||
      player.currentPlayingUri !== playingUri
    ) {
      return false;
    }
    if (title) {
      row = findSpotifyAlbumRowForTrack(
        { id: trackId, title },
        player.rows
      );
      if (row) player.rowByTrackId.set(trackId, row);
    }
  }

  if (activeSpotifyAlbumPlayer !== player) return false;
  return showSpotifyNowPlayingHighlight(
    row,
    player.playbackState || state,
    player.rowRoot
  );
}

function handleSpotifyAlbumPlaybackStarted(player, event) {
  const playingUri = String(event?.data?.playingURI || "");
  if (
    !getSpotifyTrackIdFromPlayingUri(playingUri) &&
    playingUri !== player?.albumUri
  ) {
    clearSpotifyNowPlayingHighlight(player?.rowRoot);
    return;
  }
  player.hasStarted = true;
  player.currentPlayingUri = playingUri;
  player.currentPlaybackData = event?.data || { playingURI: playingUri };
  player.playbackState = {
    isPaused: false,
    isBuffering: false
  };
  void applySpotifyAlbumPlaybackState(
    player,
    player.currentPlaybackData,
    player.playbackState
  );
}

function handleSpotifyAlbumPlaybackUpdate(player, event) {
  const data = event?.data || {};
  const playingUri = String(data.playingURI || "");
  const isTrack = Boolean(
    getSpotifyTrackIdFromPlayingUri(playingUri)
  );
  const isAlbumContext = playingUri === player?.albumUri;
  if (!isTrack && !isAlbumContext) {
    player.currentPlayingUri = "";
    player.hasStarted = false;
    clearSpotifyNowPlayingHighlight(player.rowRoot);
    return;
  }

  const sameStartedTrack =
    player.hasStarted &&
    player.currentPlayingUri === playingUri;
  if (!sameStartedTrack && data.isPaused !== false) {
    clearSpotifyNowPlayingHighlight(player.rowRoot);
    return;
  }

  player.hasStarted = true;
  player.currentPlayingUri = playingUri;
  player.currentPlaybackData = data;
  player.playbackState = {
    isPaused: data.isPaused === true,
    isBuffering: data.isBuffering === true
  };
  void applySpotifyAlbumPlaybackState(
    player,
    data,
    player.playbackState
  );
}

function disposeSpotifyAlbumPlayer() {
  spotifyAlbumPlayerGeneration += 1;
  const player = activeSpotifyAlbumPlayer;
  activeSpotifyAlbumPlayer = null;
  if (!player) return;
  clearSpotifyNowPlayingHighlight(player.rowRoot);
  try {
    player.controller?.removeListener?.(
      "playback_started",
      player.onPlaybackStarted
    );
    player.controller?.removeListener?.(
      "playback_update",
      player.onPlaybackUpdate
    );
    player.controller?.destroy?.();
  } catch (error) {
    console.warn(
      "Spotify album player cleanup skipped:",
      error?.message || error
    );
  }
}

function createSpotifyAlbumPlayerSupersededError() {
  const error = new Error("Spotify album player render was superseded.");
  error.code = "SPOTIFY_ALBUM_PLAYER_SUPERSEDED";
  return error;
}

function loadSpotifyIframeApi() {
  if (spotifyIframeApi) return Promise.resolve(spotifyIframeApi);
  if (spotifyIframeApiPromise) return spotifyIframeApiPromise;

  spotifyIframeApiPromise = new Promise((resolve, reject) => {
    const previousReady = window.onSpotifyIframeApiReady;
    let settled = false;
    let timeout = null;
    const finish = (api) => {
      if (settled) return;
      settled = true;
      if (timeout !== null) window.clearTimeout(timeout);
      spotifyIframeApi = api;
      resolve(api);
    };

    window.onSpotifyIframeApiReady = (api) => {
      finish(api);
      if (typeof previousReady === "function") {
        previousReady(api);
      }
    };

    let script = document.querySelector(
      `script[src="${SPOTIFY_IFRAME_API_SRC}"]`
    );
    if (!script) {
      script = document.createElement("script");
      script.src = SPOTIFY_IFRAME_API_SRC;
      script.async = true;
      script.dataset.bomSpotifyIframeApi = "true";
      document.head.appendChild(script);
    }
    const fail = (message) => {
      if (settled) return;
      settled = true;
      if (timeout !== null) window.clearTimeout(timeout);
      if (script.dataset?.bomSpotifyIframeApi === "true") {
        script.remove?.();
      }
      reject(new Error(message));
    };

    script.addEventListener("error", () => {
      fail("Spotify iFrame API failed to load.");
    }, { once: true });

    timeout = window.setTimeout(() => {
      fail("Spotify iFrame API timed out.");
    }, 12000);
  }).catch((error) => {
    spotifyIframeApiPromise = null;
    throw error;
  });

  return spotifyIframeApiPromise;
}

function renderStaticSpotifyEmbed({
  target,
  type,
  title,
  artist,
  embedUrl,
  externalUrl
}) {
  if (!target || !embedUrl) return false;

  const height =
    type === "album" ? 352 : 152;

  target.classList.remove("hidden");

  target.innerHTML = `
    <iframe
      class="spotify-embed-frame"
      title="Spotify player for ${escapeHtml(title)} by ${escapeHtml(artist)}"
      src="${escapeHtml(embedUrl)}"
      width="100%"
      height="${height}"
      frameborder="0"
      allowfullscreen
      allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture"
      loading="lazy"
    ></iframe>

    <div class="spotify-embed-footer">
      <span class="small">
        Playback remains inside Bank of Music.
      </span>

      <a
        class="spotify-open-externally-btn"
        href="${escapeHtml(externalUrl)}"
        target="_blank"
        rel="noopener noreferrer"
      >
        Open in Spotify
      </a>
    </div>
  `;

  target.scrollIntoView({
    behavior: "smooth",
    block: "nearest"
  });

  return true;
}

async function createSpotifyAlbumController({
  target,
  title,
  artist,
  externalUrl,
  spotifyItem,
  requestGeneration = 0
}) {
  if (!isCurrentSpotifyAlbumRenderRequest(requestGeneration, target)) {
    throw createSpotifyAlbumPlayerSupersededError();
  }
  disposeSpotifyAlbumPlayer();
  const generation = spotifyAlbumPlayerGeneration;
  const rowRoot =
    target.closest?.(".bom-v1-album, .detail-panel") ||
    selectedItemDetail ||
    document;
  const initialTracks = getProvidedSpotifyAlbumTracks(spotifyItem);
  const albumTracksPromise = getSpotifyAlbumTracksForHighlight(spotifyItem);

  target.classList.remove("hidden");
  target.innerHTML = `
    <div
      class="spotify-iframe-api-mount"
      data-spotify-iframe-api-mount="true"
      aria-label="Spotify player for ${escapeHtml(title)} by ${escapeHtml(artist)}"
    ></div>
    <div class="spotify-embed-footer">
      <span class="small">Playback remains inside Bank of Music.</span>
      <a
        class="spotify-open-externally-btn"
        href="${escapeHtml(externalUrl)}"
        target="_blank"
        rel="noopener noreferrer"
      >Open in Spotify</a>
    </div>
  `;

  const mount = target.querySelector(
    "[data-spotify-iframe-api-mount]"
  );
  if (!mount) throw new Error("Spotify iFrame mount is unavailable.");

  const api = await loadSpotifyIframeApi();
  if (
    generation !== spotifyAlbumPlayerGeneration ||
    !isCurrentSpotifyAlbumRenderRequest(requestGeneration, target) ||
    target.isConnected === false
  ) {
    throw createSpotifyAlbumPlayerSupersededError();
  }

  const entityId = getSpotifyEntityId(spotifyItem);
  if (!entityId) throw new Error("Spotify player identity is unavailable.");
  const entityUri = `spotify:album:${entityId}`;
  const albumId = entityId;
  const albumUri = entityUri;
  const { rows, rowByTrackId, durationCandidates } =
    buildSpotifyAlbumTrackRowMap(initialTracks, rowRoot);

  return new Promise((resolve, reject) => {
    let settled = false;
    const timeout = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      reject(new Error("Spotify album player failed to initialise."));
    }, 12000);

    try {
      api.createController(
        mount,
        {
          uri: entityUri,
          width: "100%",
          height: 352
        },
        (controller) => {
          if (settled) {
            controller?.destroy?.();
            return;
          }
          settled = true;
          window.clearTimeout(timeout);
          if (
            generation !== spotifyAlbumPlayerGeneration ||
            !isCurrentSpotifyAlbumRenderRequest(requestGeneration, target) ||
            target.isConnected === false
          ) {
            controller?.destroy?.();
            reject(createSpotifyAlbumPlayerSupersededError());
            return;
          }

          const player = {
            controller,
            generation,
            target,
            rowRoot,
            rows,
            rowByTrackId,
            durationCandidates,
            albumId,
            albumUri,
            currentPlayingUri: "",
            currentPlaybackData: null,
            playbackState: null,
            hasStarted: false,
            onPlaybackStarted: null,
            onPlaybackUpdate: null
          };
          player.onPlaybackStarted = (event) =>
            handleSpotifyAlbumPlaybackStarted(player, event);
          player.onPlaybackUpdate = (event) =>
            handleSpotifyAlbumPlaybackUpdate(player, event);
          controller.addListener(
            "playback_started",
            player.onPlaybackStarted
          );
          controller.addListener(
            "playback_update",
            player.onPlaybackUpdate
          );
          activeSpotifyAlbumPlayer = player;
          if (target.dataset) {
            target.dataset.spotifySelectedUri = entityUri;
            target.dataset.spotifySelectedTitle = title;
          }
          clearSpotifyNowPlayingHighlight(rowRoot);
          void albumTracksPromise.then((albumTracks) => {
            if (
              activeSpotifyAlbumPlayer !== player ||
              generation !== spotifyAlbumPlayerGeneration ||
              !isCurrentSpotifyAlbumRenderRequest(requestGeneration, target)
            ) {
              return;
            }
            const enriched = buildSpotifyAlbumTrackRowMap(
              albumTracks,
              rowRoot
            );
            enriched.rowByTrackId.forEach((row, trackId) => {
              player.rowByTrackId.set(trackId, row);
            });
            enriched.durationCandidates.forEach((candidate) => {
              const exists = player.durationCandidates.some((current) =>
                current.row === candidate.row &&
                current.durationMs === candidate.durationMs &&
                current.source === candidate.source
              );
              if (!exists) player.durationCandidates.push(candidate);
            });
            if (player.currentPlayingUri) {
              void applySpotifyAlbumPlaybackState(
                player,
                player.currentPlaybackData || {
                  playingURI: player.currentPlayingUri
                },
                player.playbackState
              );
            }
          });
          target.scrollIntoView?.({
            behavior: "smooth",
            block: "nearest"
          });
          resolve(true);
        }
      );
    } catch (error) {
      window.clearTimeout(timeout);
      reject(error);
    }
  });
}

async function renderSpotifyEmbed({
  target,
  type,
  title,
  artist,
  embedUrl,
  externalUrl,
  spotifyItem = null,
  requestGeneration = 0
}) {
  if (!target || !embedUrl) return false;
  if (type !== "album" || !spotifyItem) {
    return renderStaticSpotifyEmbed({
      target,
      type,
      title,
      artist,
      embedUrl,
      externalUrl
    });
  }

  try {
    return await createSpotifyAlbumController({
      target,
      title,
      artist,
      externalUrl,
      spotifyItem,
      requestGeneration
    });
  } catch (error) {
    if (error?.code === "SPOTIFY_ALBUM_PLAYER_SUPERSEDED") {
      return true;
    }
    if (!isCurrentSpotifyAlbumRenderRequest(requestGeneration, target)) {
      return true;
    }
    console.warn(
      "Spotify iFrame player unavailable; using the standard embed:",
      error?.message || error
    );
    disposeSpotifyAlbumPlayer();
    return renderStaticSpotifyEmbed({
      target,
      type,
      title,
      artist,
      embedUrl,
      externalUrl
    });
  }
}

async function openWithMusicProvider({
  type,
  title,
  artist,
  album = "",
  button = null,
  playerTarget = "",
  targetElement = null
}) {
  const fallbackUrl =
    getSpotifySearchFallbackUrl({
      title,
      artist
    });

  let target =
    targetElement ||
    (
      playerTarget
        ? document.getElementById(
            playerTarget
          )
        : button
            ?.closest(
              "[data-music-provider-panel='true']"
            )
            ?.querySelector(
              ".spotify-embed-container"
            )
    );

  const managesAlbumPlayer = Boolean(
    target && type === "album"
  );
  const albumRenderRequestGeneration =
    managesAlbumPlayer
      ? ++spotifyAlbumRenderRequestGeneration
      : 0;
  const ownsAlbumRenderRequest = () =>
    !managesAlbumPlayer ||
    isCurrentSpotifyAlbumRenderRequest(
      albumRenderRequestGeneration,
      target
    );

  const originalText =
    button?.innerHTML || "";

  if (
    type === "album" &&
    typeof activeSpotifyAlbumPlayer !== "undefined" &&
    activeSpotifyAlbumPlayer?.target === target
  ) {
    disposeSpotifyAlbumPlayer();
  }

  if (button) {
    button.disabled = true;
    button.innerHTML =
      "<span>Loading player…</span>";
  }

  if (target) {
    target.classList.remove("hidden");
    target.setAttribute?.("aria-busy", "true");
    target.innerHTML = `
      <div class="spotify-embed-loading">
        Finding ${escapeHtml(title)} in Spotify…
      </div>
    `;
  }

  try {
    await recordMusicProviderClick({
      provider: "spotify",
      type,
      title,
      artist,
      album
    });
    if (!ownsAlbumRenderRequest()) {
      throw createSpotifyAlbumPlayerSupersededError();
    }

    /*
      First use a match already cached by BoM's Spotify playlist
      sync. This works even when Textastic's Local preview does not
      share the live site's Spotify login/session.
    */
    let spotifyItem =
      type === "song"
        ? getCachedSpotifyMatch({
            title,
            artist,
            album
          })
        : (
            getVerifiedSpotifyAlbumMatch({
              title,
              artist
            }) ||
            getCachedSpotifyAlbumMatch({
              title,
              artist
            })
          );

    const accessToken =
      spotifyItem
        ? null
        : await getValidSpotifyAccessToken();
    if (!ownsAlbumRenderRequest()) {
      throw createSpotifyAlbumPlayerSupersededError();
    }

    if (!spotifyItem && accessToken && type === "song") {
      spotifyItem =
        await searchSpotifyTrackForBoMTrack({
          title,
          artist,
          album
        });
    }

    if (!spotifyItem && accessToken && type === "album") {
      spotifyItem =
        await searchSpotifyAlbumForBoMAlbum({
          title,
          artist
        });
    }

    if (!ownsAlbumRenderRequest()) {
      throw createSpotifyAlbumPlayerSupersededError();
    }

    if (!spotifyItem && !accessToken) {
      throw new Error(
        "SPOTIFY_NOT_CONNECTED_IN_THIS_BROWSER"
      );
    }

    if (!spotifyItem) {
      throw new Error(
        "NO_EXACT_SPOTIFY_MATCH"
      );
    }

    if (!ownsAlbumRenderRequest()) {
      throw createSpotifyAlbumPlayerSupersededError();
    }

    const externalUrl =
      spotifyItem?.external_urls?.spotify ||
      spotifyItem?.externalUrl ||
      fallbackUrl;

    let rendered = false;

    const embedUrl =
      buildSpotifyEmbedUrl({
        type,
        spotifyItem
      });

    rendered =
      await renderSpotifyEmbed({
        target,
        type,
        title,
        artist,
        embedUrl,
        externalUrl,
        spotifyItem,
        requestGeneration: albumRenderRequestGeneration
      });

    if (!ownsAlbumRenderRequest()) return false;

    if (!rendered) {
      throw new Error(
        "NO_PLAYABLE_SPOTIFY_EMBED"
      );
    }

    if (button) {
      button.innerHTML = `
        <span class="music-provider-icon" aria-hidden="true">✓</span>
        <span>Player loaded</span>
      `;
    }
    return true;
  } catch (error) {
    if (
      error?.code === "SPOTIFY_ALBUM_PLAYER_SUPERSEDED" ||
      !ownsAlbumRenderRequest()
    ) {
      return false;
    }
    console.error(
      "Embedded Spotify player failed:",
      error
    );

    const reason =
      String(error?.message || error);

    const isNotConnected =
      reason.includes(
        "SPOTIFY_NOT_CONNECTED_IN_THIS_BROWSER"
      );

    const isNoExactMatch =
      reason.includes(
        "NO_EXACT_SPOTIFY_MATCH"
      );

    if (target) {
      if (
        typeof activeSpotifyAlbumPlayer !== "undefined" &&
        activeSpotifyAlbumPlayer?.target === target
      ) {
        disposeSpotifyAlbumPlayer();
      }
      target.classList.remove("hidden");

      target.innerHTML = isNotConnected
        ? `
          <div class="spotify-local-preview-notice">
            <strong>
              Preview available on live BoM
            </strong>

            <span>
              Textastic Local preview uses separate browser storage, while
              Spotify authorization returns to live BoM. Use Remote/live BoM
              for connected previews, or review Spotify settings here.
            </span>

            <button
              type="button"
              class="spotify-connect-from-player-btn"
              data-connect-spotify-from-player="true"
            >
              Open Spotify settings
            </button>
          </div>
        `
        : `
          <div class="spotify-embed-error">
            <strong>
              ${isNoExactMatch
                ? "BoM could not find an exact Spotify match."
                : "Spotify lookup is temporarily unavailable."}
            </strong>

            <span>
              ${isNoExactMatch
                ? "You can still search for it directly in Spotify."
                : "You can still open this search directly in Spotify."}
            </span>

            <a
              class="spotify-open-externally-btn"
              href="${escapeHtml(fallbackUrl)}"
              target="_blank"
              rel="noopener noreferrer"
              onclick="
                event.stopPropagation();
              "
            >
              Search in Spotify
            </a>
          </div>
        `;
    }

    if (button) {
      button.innerHTML = originalText;
    }
    return true;
  } finally {
    if (target && ownsAlbumRenderRequest()) {
      target.removeAttribute?.("aria-busy");
    }
    if (button && ownsAlbumRenderRequest()) {
      button.disabled = false;
    }
  }
}

async function renderSelectedItem() {

  const renderGeneration = (renderSelectedItem.generation || 0) + 1;
  renderSelectedItem.generation = renderGeneration;
  const sessionSnapshot = capturePrivateSession();
  spotifyAlbumRenderRequestGeneration += 1;
  disposeSpotifyAlbumPlayer();
  const requestedItem = selectedItem;
  const sameAlbumSelection = renderSelectedItem.previousSelection === requestedItem &&
    renderSelectedItem.previousSessionGeneration === sessionSnapshot.generation;
  renderSelectedItem.previousSelection = requestedItem;
  renderSelectedItem.previousSessionGeneration = sessionSnapshot.generation;
  const keepAlbumContent = sameAlbumSelection &&
    selectedItemDetail.querySelector?.(".bom-v1-album:not(.bom-vinyl-reveal)");
  const showAlbumPending = () => {
    if (keepAlbumContent) return;
    if (isStageOnePresentation() && window.BOMAlbumUI?.renderLoading) {
      if (sameAlbumSelection && selectedItemDetail.querySelector?.(".bom-vinyl-reveal")) return;
      selectedItemDetail.innerHTML = window.BOMAlbumUI.renderLoading({
        title: requestedItem.title,
        artist: requestedItem.artist,
        artworkUrl: requestedItem.coverUrl || getAlbumArtworkUrl(requestedItem) || (requestedItem.releaseGroupId
          ? `https://coverartarchive.org/release-group/${encodeURIComponent(requestedItem.releaseGroupId)}/front-250` : ""),
        backControlHtml: buildSelectedBackButton()
      });
    } else {
      renderLoadingSkeleton(selectedItemDetail, "detail");
    }
  };

  if (!selectedItem) {

    updateStickyPlayer(null);
    selectedItemDetail.innerHTML = `<p class="small">Search above and select an artist, album or song.</p>`;

    return;

  }

  let artistData = null;
  if (selectedItem.type === "album") {
    // Remote selections get an immediate identity and artwork, before any network await.
    const knownAlbum = selectedItem.savedAlbumId || selectedItem.albumId ||
      selectedItem.album_id || Number(selectedItem.id) > 0 ||
      allAlbums.some(album => !album.is_deleted && albumIdentityMatches(album, selectedItem));
    if (!knownAlbum) showAlbumPending();
    try {
      await loadAlbumDetailData(selectedItem);
    } catch (error) {
      if (!isPrivateSessionCurrent(sessionSnapshot) || selectedItem !== requestedItem ||
          renderSelectedItem.generation !== renderGeneration) return;
      if (!selectedItemDetail.querySelector?.(".bom-vinyl-reveal")) throw error;
      selectedItemDetail.innerHTML = `<div class="bom-v1-album bom-v1-album-error">
        ${buildSelectedBackButton()}
        ${window.BOMUI.SectionState({ title: "Album details unavailable", message: "We could not load this album right now.", actionLabel: "Retry", action: "retry-album" })}
      </div>`;
      return;
    }
  } else if (selectedItem.type === "artist") {
    artistData = await loadArtistDetailData(selectedItem);
  }
  if (
    !isPrivateSessionCurrent(sessionSnapshot) ||
    selectedItem !== requestedItem ||
    renderSelectedItem.generation !== renderGeneration
  ) return;

  updateStickyPlayer(selectedItem);



  if (selectedItem.type === "artist") {

    await renderArtistDetail(selectedItem, artistData, {
      sessionSnapshot,
      parentRenderGeneration: renderGeneration
    });

    return;

  }
  
  if (selectedItem.type === "song") {
  const songId = selectedItem.savedSongId || selectedItem.songId || selectedItem.id;
  const song = allSongs.find((s) => Number(s.id) === Number(songId)) ||
    getSavedSongByExternalId(selectedItem.externalId, {
      songId,
      albumId: selectedItem.albumId || selectedItem.album_id,
      releaseTitle: selectedItem.releaseTitle
    }) || selectedItem;
  
  const linkedAlbumId = song.album_id || song.albumId || selectedItem.albumId || selectedItem.album_id;
  const linkedAlbum = linkedAlbumId
  ? allAlbums.find((a) => Number(a.id) === Number(linkedAlbumId))
  : null;

  const albumDetailPending = Boolean(
    linkedAlbumId &&
    !fullCatalogueReady &&
    !loadedAlbumDetailIds.has(Number(linkedAlbumId))
  );
  const songOccurrencePending = Boolean(
    songId &&
    !song.album_id &&
    !song.albumId &&
    !loadedSongDetailIds.has(Number(songId))
  );
  const secondaryDetailPending = songOccurrencePending || albumDetailPending;

const linkedAlbumCover = linkedAlbum ? getAlbumArtworkUrl(linkedAlbum) : "";

const avgData = song.id ? getSongAverage(song.id) : null;

const yourRating = song.id ? getYourSongRating(song.id) : null;

  const trackTitle = song.title || selectedItem.title || "Unknown song";
  const trackArtist = song.artist || selectedItem.artist || "Unknown artist";
  const albumTitle = linkedAlbum?.title || selectedItem.releaseTitle || "Unknown album";
  const artworkUrl = linkedAlbumCover || selectedItem.coverUrl || "";
  const albumTracks = linkedAlbum
    ? allSongs
      .filter((candidate) =>
        Number(candidate.is_deleted || 0) === 0 &&
        Number(candidate.album_id) === Number(linkedAlbum.id)
      )
      .sort((a, b) =>
        Number(a.track_position || 9999) - Number(b.track_position || 9999) ||
        Number(a.id || 0) - Number(b.id || 0)
      )
    : [];
  const isSingleRelease = Boolean(linkedAlbum && albumTracks.length <= 1);
  const albumTrackIds = new Set(albumTracks.map((candidate) => Number(candidate.id)));
  const relatedSongs = allSongs
    .filter((candidate) =>
      Number(candidate.is_deleted || 0) === 0 &&
      normaliseCompare(candidate.artist) === normaliseCompare(trackArtist) &&
      Number(candidate.id) !== Number(song.id || songId) &&
      !albumTrackIds.has(Number(candidate.id)) &&
      (!linkedAlbum || Number(candidate.album_id) !== Number(linkedAlbum.id))
    )
    .slice(0, 8);

  selectedItemDetail.innerHTML = `
    <article class="bom-v1-album bom-v1-track-detail" data-bom-track-id="${escapeHtml(song.id || songId || "")}" ${secondaryDetailPending ? `aria-busy="true"` : ""}>
      <div class="bom-v1-album-back">${buildSelectedBackButton()}</div>
      <section class="bom-v1-album-hero bom-v1-track-detail-hero">
        <div class="bom-v1-album-artwork-wrap">
          ${artworkUrl
            ? `<img class="bom-v1-album-artwork" src="${escapeHtml(artworkUrl)}" alt="${escapeHtml(albumTitle)} cover" decoding="async">`
            : `<div class="bom-v1-album-artwork bom-v1-album-artwork-missing" role="img" aria-label="Artwork unavailable"><span>bom</span><small>Artwork unavailable</small></div>`}
        </div>
        <div class="bom-v1-album-identity">
          <div class="bom-v1-album-kind">Track</div>
          <h1 tabindex="-1">${escapeHtml(trackTitle)}</h1>
          <div class="bom-v1-album-artist">${renderArtistCreditLinks(trackArtist)}</div>
          <div class="bom-v1-track-detail-album">
            <span>From</span>
            ${linkedAlbum
              ? `<button type="button" class="song-album-link" data-open-song-album-id="${linkedAlbum.id}">${escapeHtml(albumTitle)}</button>`
              : `<strong>${escapeHtml(albumTitle)}</strong>`}
          </div>
          <div class="bom-v1-album-ratings">
            <div><span>Community</span><div class="bom-v1-album-community">${avgData?.band
              ? `<strong>${avgData.avg.toFixed(1)}</strong><span>/ 10</span><small>${formatCommunityRatingBand(avgData.band)}</small>`
              : `<span class="bom-v1-rating-empty">${song.id ? "Awaiting more community ratings" : "Community rating unavailable"}</span>`}</div></div>
            <div><span>Your track rating</span><div class="bom-v1-album-personal">${buildCompactTrackRatingControl(song.id || selectedItem.savedSongId, yourRating) || "Not rated"}</div></div>
          </div>
          <div class="bom-v1-album-actions">${buildMusicProviderPanel({ type: "song", title: trackTitle, artist: trackArtist, album: albumTitle })}</div>
        </div>
      </section>
      ${secondaryDetailPending ? `<div class="bom-v1-track-detail-loading" role="status"><span aria-hidden="true"></span> Loading album tracks and ratings…</div>` : ""}
      ${linkedAlbum ? `<section class="bom-v1-album-section bom-v1-track-release-section">
        <header class="bom-v1-album-section-header">
          <div><span class="bom-v1-track-section-kicker">${isSingleRelease ? "Single release" : "From the album"}</span><h2>${escapeHtml(albumTitle)}</h2></div>
        </header>
        <div class="bom-v1-track-release-layout">
          <button class="bom-v1-track-album-card open-album-btn" data-album-id="${linkedAlbum.id}" aria-label="Open ${escapeHtml(albumTitle)}">
            ${getAlbumCoverMarkup(linkedAlbumCover, `${linkedAlbum.title} cover`)}
            <span><strong>${escapeHtml(linkedAlbum.title)}</strong><small>${escapeHtml(linkedAlbum.artist)}</small><em>${isSingleRelease ? "Open release" : `${albumTracks.length} track${albumTracks.length === 1 ? "" : "s"}`}</em></span>
          </button>
          <button type="button" class="bom-v1-track-full-album" data-open-song-album-id="${linkedAlbum.id}" aria-label="${isSingleRelease ? "View release" : "View full album"} ${escapeHtml(albumTitle)}">${isSingleRelease ? "View release" : "View full album"} <span aria-hidden="true">→</span></button>
        </div>
      </section>` : ""}
      ${linkedAlbum && !isSingleRelease && albumTracks.length ? `<section class="bom-v1-album-section bom-v1-track-album-tracks">
        <header class="bom-v1-album-section-header"><h2>Also on this album</h2><span>${albumTracks.length} tracks</span></header>
        <div class="bom-v1-track-album-list" role="list" aria-label="${escapeHtml(albumTitle)} track listing">
          ${albumTracks.map((albumTrack, index) => {
            const isCurrentTrack = Number(albumTrack.id) === Number(song.id || songId);
            const albumTrackAverage = getSongAverage(albumTrack.id);
            const albumTrackRating = getYourSongRating(albumTrack.id);
            const rowContents = `<span class="bom-v1-track-album-number">${escapeHtml(albumTrack.track_position || index + 1)}</span><span class="bom-v1-track-album-title"><strong>${escapeHtml(albumTrack.title)}</strong>${isCurrentTrack ? `<small>Now viewing</small>` : ""}</span><span class="bom-v1-track-album-community">${albumTrackAverage?.band ? `${Number(albumTrackAverage.avg).toFixed(1)} <small>(${escapeHtml(albumTrackAverage.band)})</small>` : "Awaiting more ratings"}</span><span class="bom-v1-track-album-personal">${albumTrackRating !== null ? `${Number(albumTrackRating)}/10` : "—"}</span>`;
            return isCurrentTrack
              ? `<div class="bom-v1-track-album-row is-current" role="listitem" aria-current="true">${rowContents}</div>`
              : `<button type="button" class="bom-v1-track-album-row" role="listitem" data-library-type="song" data-song-id="${albumTrack.id}" aria-label="Open ${escapeHtml(albumTrack.title)}">${rowContents}</button>`;
          }).join("")}
        </div>
      </section>` : ""}
      ${relatedSongs.length ? `<section class="bom-v1-album-section bom-v1-track-detail-related">
        <header class="bom-v1-album-section-header"><h2>More from ${escapeHtml(trackArtist)}</h2></header>
        <div class="bom-v1-track-related-list">${relatedSongs.map((relatedSong) => `
          <button type="button" class="bom-v1-track-related-row" data-library-type="song" data-song-id="${relatedSong.id}" aria-label="Open ${escapeHtml(relatedSong.title)}">
            <strong>${escapeHtml(relatedSong.title)}</strong>
            <span>${escapeHtml(getAlbumNameById(relatedSong.album_id) || "Unknown album")}</span>
          </button>`).join("")}</div>
      </section>` : ""}
    </article>
  `;

  if (typeof mountBehindTheMusic === "function") mountBehindTheMusic("song", song.id || songId);
  if (songOccurrencePending) {
    void loadSongDetailOccurrence(songId).then(() => {
      if (selectedItem === requestedItem && renderSelectedItem.generation === renderGeneration) {
        void renderSelectedItem();
      }
    }).catch((error) => {
      console.error("Track occurrence load error", getBoundedCatalogueDiagnostic(error));
      selectedItemDetail.querySelector(".bom-v1-track-detail")?.removeAttribute("aria-busy");
      selectedItemDetail.querySelector(".bom-v1-track-detail-loading")?.remove();
    });
  } else if (albumDetailPending) {
    const albumSelection = {
      type: "album",
      savedAlbumId: linkedAlbumId,
      albumId: linkedAlbumId,
      title: linkedAlbum?.title || selectedItem.releaseTitle || "",
      artist: linkedAlbum?.artist || trackArtist
    };
    void loadAlbumDetailData(albumSelection).then(() => {
      if (selectedItem === requestedItem && renderSelectedItem.generation === renderGeneration) {
        void renderSelectedItem();
      }
    }).catch((error) => {
      console.error("Track album detail load error", getBoundedCatalogueDiagnostic(error));
      selectedItemDetail.querySelector(".bom-v1-track-detail")?.removeAttribute("aria-busy");
      selectedItemDetail.querySelector(".bom-v1-track-detail-loading")?.remove();
    });
  }

  return;
}



  if (selectedItem.type === "album") {

    const albumSelection = selectedItem;
    const isCurrentAlbumRender = () =>
      isPrivateSessionCurrent(sessionSnapshot) &&
      selectedItem === albumSelection && renderSelectedItem.generation === renderGeneration;

    try {

      const immediatelySavedAlbum = currentUser
        ? allAlbums.find(album => !album.is_deleted && albumIdentityMatches(album, albumSelection))
        : (albumSelection.savedAlbumId
          ? allAlbums.find(
              (album) =>
                Number(album.id) ===
                Number(albumSelection.savedAlbumId)
            )
          : null) ||
        (albumSelection.id
          ? allAlbums.find(
              (album) =>
                Number(album.id) ===
                Number(albumSelection.id)
            )
          : null) ||
        getSavedAlbumByExternalId(
          albumSelection.externalId
        ) ||
        allAlbums.find(
          (album) =>
            normaliseCompare(album.title) ===
              normaliseCompare(albumSelection.title) &&
            normaliseCompare(album.artist) ===
              normaliseCompare(albumSelection.artist)
        ) ||
        null;

      const immediatelySavedTracks =
        immediatelySavedAlbum
          ? allSongs
              .filter(
                (song) =>
                  Number(song.album_id) ===
                    Number(immediatelySavedAlbum.id) &&
                  Number(song.is_deleted || 0) === 0
              )
              .sort(
                (a, b) =>
                  Number(a.track_position || 9999) -
                  Number(b.track_position || 9999)
              )
          : [];

      /*
        Rated/saved albums already have their tracks in BoM.
        Build a local MusicBrainz-shaped detail object and render
        from that instead of waiting for another network request.
      */
      const savedReleaseId = immediatelySavedAlbum?.musicbrainz_release_id ||
        (immediatelySavedAlbum?.external_source === "musicbrainz" ? immediatelySavedAlbum.external_id : "");
      if (currentUser && immediatelySavedAlbum) {
        albumSelection.savedAlbumId = immediatelySavedAlbum.id;
        albumSelection.externalId = savedReleaseId || albumSelection.externalId;
        albumSelection.releaseGroupId = immediatelySavedAlbum.musicbrainz_release_group_id || albumSelection.releaseGroupId;
      }
      if (immediatelySavedAlbum && (immediatelySavedTracks.length ||
          (currentUser && !albumSelection.externalId && !albumSelection.releaseGroupId))) {
        const localDetail = {
          id:
            immediatelySavedAlbum.external_id ||
            albumSelection.externalId ||
            "",
          title:
            immediatelySavedAlbum.title ||
            albumSelection.title ||
            "",
          date:
            immediatelySavedAlbum.release_date ||
            immediatelySavedAlbum.releaseDate ||
            albumSelection.releaseDate ||
            "",
          "artist-credit": [
            {
              name:
                immediatelySavedAlbum.artist ||
                albumSelection.artist ||
                ""
            }
          ],
          media: [
            {
              tracks:
                immediatelySavedTracks.map(
                  (song, index) => ({
                    position:
                      Number(song.track_position) ||
                      index + 1,
                    title:
                      song.title ||
                      `Track ${index + 1}`,
                    recording: {
                      id:
                        song.external_id ||
                        "",
                      title:
                        song.title ||
                        `Track ${index + 1}`
                    }
                  })
                )
            }
          ]
        };

        const albumId =
          immediatelySavedAlbum.id;

        const albumReviews = isStageOnePresentation()
          ? []
          : await loadAlbumReviews(albumId);

        const avg =
          getAlbumAverage(albumId);

        const yourRating =
          getYourAlbumRating(albumId);

        const coverUrl =
          getAlbumArtworkUrl(
            immediatelySavedAlbum
          ) ||
          albumSelection.coverUrl ||
          "";

        const displayArtist =
          immediatelySavedAlbum.artist ||
          albumSelection.artist ||
          "";

        if (isStageOnePresentation()) {
          await renderStageOneAlbum(buildStageOneAlbumModel({
            album: immediatelySavedAlbum,
            detail: localDetail,
            albumId,
            artworkUrl: coverUrl,
            artist: displayArtist,
            community: avg,
            personal: yourRating,
            releaseDate: immediatelySavedAlbum.original_release_date || immediatelySavedAlbum.release_date || immediatelySavedAlbum.releaseDate || "",
            releaseDateSource: "stored"
          }), { isCurrent: isCurrentAlbumRender });
          return;
        }

        selectedItemDetail.innerHTML = `
          <div class="detail-panel">
            ${buildSelectedBackButton()}

            <div class="detail-hero">
              <div>
                ${getLargeCoverMarkup(
                  coverUrl,
                  `${immediatelySavedAlbum.title} cover`
                )}
              </div>

              <div class="detail-info-panel">
                <div class="media-title">
                  ${escapeHtml(
                    immediatelySavedAlbum.title
                  )}
                </div>

                <div class="album-activity-line">
                  ${
                    avg
                      ? `⭐ ${avg.avg.toFixed(1)} / 10`
                      : "Awaiting more community ratings"
                  }
                  ${
                    albumReviews.length
                      ? ` · 📝 ${albumReviews.length} review${albumReviews.length === 1 ? "" : "s"}`
                      : " · No reviews yet"
                  }
                </div>

                <div class="media-subtitle">
                  ${renderClickableArtistName(
                    displayArtist
                  )}
                </div>

                ${renderFollowControls(
                  displayArtist
                )}

                <div class="detail-meta-grid">
                  <div class="detail-meta-label">
                    Release date
                  </div>

                  <div class="detail-meta-value">
                    ${escapeHtml(
                      immediatelySavedAlbum.original_release_date ||
                      immediatelySavedAlbum.release_date ||
                      immediatelySavedAlbum.releaseDate ||
                      "Unknown"
                    )}
                  </div>

                  <div class="detail-meta-label">
                    Average rating
                  </div>

                  <div class="detail-meta-value">
                    ${
                      avg
                        ? `⭐ ${avg.avg.toFixed(1)} / 10 (${formatCommunityRatingBand(avg.band)})`
                        : "Awaiting more community ratings"
                    }
                  </div>

                  <div class="detail-meta-label">
                    Your rating
                  </div>

                  <div class="detail-meta-value">
                    ${
                      yourRating !== null
                        ? `${yourRating}/10`
                        : "Not rated"
                    }
                  </div>
                </div>

                <div class="detail-actions">
                  ${renderStarSelector(
                    `album-rating-${albumId}`,
                    yourRating
                  )}

                  ${buildSelectedSharePanel(
                    albumSelection
                  )}
                </div>

                ${buildMusicProviderPanel({
                  type: "album",
                  title: immediatelySavedAlbum.title || albumSelection.title || "",
                  artist: displayArtist
                })}

                ${
                  typeof renderSelectedAdminControls ===
                  "function"
                    ? renderSelectedAdminControls({
                        albumId
                      })
                    : ""
                }
              </div>
            </div>

            ${buildTrackListHtml(
              localDetail,
              albumId
            )}

            ${renderAlbumReviewsSection(
              albumId,
              albumReviews
            )}
          </div>
        `;

        return;
      }

      if (!selectedItemDetail.querySelector?.(".bom-vinyl-reveal")) {
        if (immediatelySavedAlbum) renderLoadingSkeleton(selectedItemDetail, "detail");
        else showAlbumPending();
      }

      if (!albumSelection.externalId && albumSelection.releaseGroupId) {

        albumSelection.externalId = await fetchCanonicalReleaseForReleaseGroup(albumSelection.releaseGroupId);

      }

      if (!isCurrentAlbumRender()) return;
      if (!albumSelection.externalId && albumSelection?.title && albumSelection?.artist) {
		  const cleanTitle = normaliseCompare(albumSelection.title);
const cleanArtist = normaliseCompare(albumSelection.artist);

if (
  (cleanTitle === "abbey road" && (cleanArtist === "beatles" || cleanArtist === "the beatles")) ||
  (cleanArtist === "abbey road" && (cleanTitle === "beatles" || cleanTitle === "the beatles"))
) {
  albumSelection.title = "Abbey Road";
  albumSelection.artist = "The Beatles";
  albumSelection.externalId = "46264b17-694c-468a-8233-6b79bbb1b8b5";
}
  const artist = albumSelection.artist === "Beatles" ? "The Beatles" : albumSelection.artist;
  const term = `release:${albumSelection.title} AND artist:${artist}`;

  let data;
  if (currentUser) {
    const result = await invokeMemberCatalogue({ action: "search_metadata", query: term, albums_only: true }, { maxRetries: 1 });
    if (!result.ok) throw new Error("MusicBrainz album search temporarily unavailable");
    data = result.results.release;
  } else {
    const res = await fetch(`https://musicbrainz.org/ws/2/release/?query=${encodeURIComponent(term)}&fmt=json&limit=5`);
    data = await res.json();
  }

  const bestMatch = (data.releases || []).find((r) =>
    normaliseCompare(r.title) === normaliseCompare(albumSelection.title)
  ) || data.releases?.[0];

  if (bestMatch?.id) {
    albumSelection.externalId = bestMatch.id;
  }
}

if (!isCurrentAlbumRender()) return;
if (!albumSelection.externalId) {
  console.warn("No MusicBrainz release found — showing fallback view");

  selectedItemDetail.innerHTML = `
    ${buildSelectedBackButton()}
    <h3>${escapeHtml(albumSelection.title)}</h3>
    <p class="small">${escapeHtml(albumSelection.artist)}</p>
    ${currentUser
      ? '<p class="small">The release could not be identified. Try loading the album again.</p><button type="button" class="secondary-btn" data-bom-action="retry-album">Retry</button>'
      : '<p class="small">Track list unavailable, but you can still rate this album.</p>'}
  `;

  return;
}

      if (currentUser && !immediatelySavedAlbum && albumSelection.catalogueAutoAddStarted !== sessionSnapshot.generation) {
        albumSelection.catalogueAutoAddStarted = sessionSnapshot.generation;
        albumSelection.catalogueAutoAddStatus = "pending";
        void autoSaveSelectedAlbum().then((createdAlbum) => {
          if (selectedItem !== albumSelection || !isPrivateSessionCurrent(sessionSnapshot)) return;
          if (!createdAlbum && albumSelection.catalogueAutoAddStatus === "pending") {
            albumSelection.catalogueAutoAddStatus = "failed";
          }
          window.setTimeout(() => { void renderSelectedItem(); }, 0);
        }).catch((error) => {
          console.warn("Album auto-add during render skipped", error?.message || error);
          if (selectedItem !== albumSelection || !isPrivateSessionCurrent(sessionSnapshot)) return;
          albumSelection.catalogueAutoAddStatus = "failed";
          albumSelection.catalogueAutoAddReason = "catalogue_request_failed";
          albumSelection.catalogueAutoAddRetryable = true;
          window.setTimeout(() => { void renderSelectedItem(); }, 0);
        });
      }

      const albumLookupId = albumSelection.externalId || albumSelection.releaseGroupId || "";

      // The same reveal stays mounted through release resolution and track loading.
      if (!isStageOnePresentation()) {
        selectedItemDetail.innerHTML = `<div class="glass-card">
          <h3>${escapeHtml(albumSelection.title)}</h3><p>Loading tracks...</p>
        </div>`;
      }

let detail = { media: [] };

if (albumLookupId) {

  if (albumTrackCache[albumLookupId]) {

    detail = albumTrackCache[albumLookupId];

  } else {

    const storedDetail =
      getStoredAlbumDetail(
        albumLookupId
      );

    if (storedDetail) {
      detail = storedDetail;
      albumTrackCache[albumLookupId] =
        storedDetail;
    } else {
      detail =
        await fetchAlbumDetail(
          albumLookupId
        );
    }

  }

}

      if (!isCurrentAlbumRender()) return;
      if (!immediatelySavedAlbum && albumSelection.catalogueAutoAddStatus === "ready") return;
      const releaseGroupId = detail?.["release-group"]?.id || "";

      let releaseGroupCover = "";

// The selected artwork already takes precedence; avoid a blocking, redundant HEAD.
if (releaseGroupId && !albumSelection.coverUrl && !getAlbumArtworkUrl(immediatelySavedAlbum)) {
  if (releaseGroupCoverCache[releaseGroupId]) {
    releaseGroupCover = releaseGroupCoverCache[releaseGroupId];
  } else if (typeof fetchReleaseGroupCover === "function") {
    releaseGroupCover = await fetchReleaseGroupCover(releaseGroupId);
    releaseGroupCoverCache[releaseGroupId] = releaseGroupCover || "";
  }
}



      if (!isCurrentAlbumRender() || (!immediatelySavedAlbum && albumSelection.catalogueAutoAddStatus === "ready")) return;
      let savedAlbum =

        getSavedAlbumByExternalId(albumSelection.externalId) ||

        (albumSelection.savedAlbumId

          ? allAlbums.find((row) => Number(row.id) === Number(albumSelection.savedAlbumId))

          : null);







    //  if (savedAlbum && typeof ensureTrackSongs === "function") {

      //  try {

        //  await ensureTrackSongs(detail, savedAlbum.id);

          //await loadLibrary();

        //} catch (error) {

          //console.warn("Track auto-save during render skipped", error?.message || error);

        //}

      //}



      if (!isCurrentAlbumRender()) return;
      const refreshedSavedAlbum =

        getSavedAlbumByExternalId(albumSelection.externalId) ||

        (savedAlbum ? allAlbums.find((row) => Number(row.id) === Number(savedAlbum.id)) || savedAlbum : null);



      const albumId =
  refreshedSavedAlbum?.id ||
  albumSelection.savedAlbumId ||
  albumSelection.id ||
  albumSelection.album_id ||
  null;
  
  const albumReviews = isStageOnePresentation()
  ? []
  : (albumId ? await loadAlbumReviews(albumId) : []);

const albumReviewCount = albumReviews.length;

      const refreshedAvg = albumId ? getAlbumAverage(albumId) : null;

      const refreshedYourRating = albumId ? getYourAlbumRating(albumId) : null;

const trackListHtml = isStageOnePresentation() ? "" : buildTrackListHtml(detail, albumId);

      const displayArtist = detail?.["artist-credit"]?.map((credit) => credit.name).join(", ") || albumSelection.artist;
      const displayArtistId = detail?.["artist-credit"]?.[0]?.artist?.id || albumSelection.artistId || "";
      if (displayArtistId) albumSelection.artistId = displayArtistId;

      const coverUrl =

        getAlbumArtworkUrl(refreshedSavedAlbum) ||

        albumSelection.coverUrl ||

        releaseGroupCover ||

        "";

      const releaseDate = detail?.date || albumSelection.releaseDate || "";

      if (isStageOnePresentation()) {
        await renderStageOneAlbum(buildStageOneAlbumModel({
          album: refreshedSavedAlbum || albumSelection,
          detail,
          albumId,
          artworkUrl: coverUrl,
          artist: displayArtist,
          community: refreshedAvg,
          personal: refreshedYourRating,
          releaseDate,
          releaseDateSource: detail?.date ? "external" : "stored"
        }), { isCurrent: isCurrentAlbumRender });
        return;
      }
	  
	  const chartPosition = await getChartPosition(
  albumSelection.type,
  albumSelection.id || albumSelection.externalId
);



      selectedItemDetail.innerHTML = `
	  
	  

        <div class="detail-panel">

          ${buildSelectedBackButton()}

          <div class="detail-hero">

            <div>${getLargeCoverMarkup(coverUrl, `${albumSelection.title} cover`)}</div>

            <div class="detail-info-panel">

              <div class="media-title">${escapeHtml(detail?.title || albumSelection.title)}</div>
			  
			  <div class="album-activity-line">

  ${refreshedAvg ? `⭐ ${refreshedAvg.avg.toFixed(1)} / 10` : albumId ? "Awaiting more community ratings" : "Community rating unavailable"}

  ${albumReviewCount ? ` · 📝 ${albumReviewCount} review${albumReviewCount === 1 ? "" : "s"}` : " · No reviews yet"}

</div>

              <div class="media-subtitle">
  ${renderClickableArtistName(displayArtist)}
</div>

              ${renderFollowControls(displayArtist)}

              <div class="detail-meta-grid">

                <div class="detail-meta-label">Release date</div>

                <div class="detail-meta-value">${releaseDate ? escapeHtml(releaseDate) : "Unknown"}</div>

                <div class="detail-meta-label">Average rating</div>

                <div class="detail-meta-value">${refreshedAvg ? `⭐ ${refreshedAvg.avg.toFixed(1)} / 10 (${formatCommunityRatingBand(refreshedAvg.band)})` : albumId ? "Awaiting more community ratings" : "Community rating unavailable"}</div>

                <div class="detail-meta-label">Your rating</div>

                <div class="detail-meta-value">${refreshedYourRating !== null ? `${refreshedYourRating}/10` : "Not rated"}</div>

              </div>

              <div class="detail-actions">

                ${albumId

                  ? renderStarSelector(`album-rating-${albumId}`, refreshedYourRating)

                  : (isAdmin && albumSelection.catalogueAutoAddStatus === "needs_correction"
                      ? `<button type="button" data-open-admin-catalogue>Add through Admin Catalogue</button>`
                      : renderRemoteAlbumCatalogueStatus(albumSelection))}

                ${buildSelectedSharePanel(albumSelection)}

              </div>

              ${buildMusicProviderPanel({
                type: "album",
                title: detail?.title || albumSelection.title || "",
                artist: displayArtist
              })}

              ${typeof renderSelectedAdminControls === "function" ? renderSelectedAdminControls({ albumId }) : ""}

            </div>

          </div>

          ${trackListHtml}

${albumId
  ? renderAlbumReviewsSection(
      albumId,
      albumReviews
    )
  : ""}

		  ${(() => {
  const moreAlbums = allAlbums
  .filter((album) =>
    album.library_type === "album" &&
    normaliseCompare(album.artist) === normaliseCompare(albumSelection.artist) &&
    normaliseCompare(album.title) !== normaliseCompare(albumSelection.title)
  )
  .slice(0, 4);

  if (!moreAlbums.length) {
    return `
      <div class="keep-listening-panel">
        <h3>More from this artist</h3>
        <p class="small">Search for more albums by this artist.</p>
      </div>
    `;
  }

  return `
    <div class="keep-listening-panel">
      <h3>More from this artist</h3>
      <div class="album-grid">
        ${moreAlbums.map((album) => `
          <div class="album-card" data-library-type="album" data-album-id="${album.id}">
            ${getAlbumCoverMarkup(album.cover_art_url || album.coverUrl || "")}
            <div class="album-card-body">
              <strong>${escapeHtml(album.title)}</strong>
              <span>${escapeHtml(album.artist)}</span>
            </div>
          </div>
        `).join("")}
      </div>
    </div>
  `;
})()}


      `;
      updateStickyPlayer(albumSelection);
      requestAnimationFrame(() => activateCarousels(selectedItemDetail));

	  

    } catch (err) {
      if (!isCurrentAlbumRender()) return;

      console.warn("Album detail unavailable", err?.message || err);

      if (isStageOnePresentation() && window.BOMUI && window.BOMAlbumUI) {
        const candidateAlbumId = Number(albumSelection.savedAlbumId || albumSelection.albumId || 0);
        const fallbackAlbumId = Number.isSafeInteger(candidateAlbumId) && candidateAlbumId > 0 ? candidateAlbumId : null;
        const fallbackDetail = {
          title: albumSelection.title || "Unknown album",
          date: albumSelection.releaseDate || "",
          "artist-credit": [{ name: albumSelection.artist || "Unknown artist" }],
          media: []
        };
        await renderStageOneAlbum(buildStageOneAlbumModel({
          album: albumSelection,
          detail: fallbackDetail,
          albumId: fallbackAlbumId,
          artworkUrl: albumSelection.coverUrl || "",
          artist: albumSelection.artist || "Unknown artist",
          community: fallbackAlbumId ? getAlbumAverage(fallbackAlbumId) : null,
          personal: fallbackAlbumId ? getYourAlbumRating(fallbackAlbumId) : null,
          releaseDate: albumSelection.releaseDate || "",
          releaseDateSource: "external"
        }), { isCurrent: isCurrentAlbumRender });
        if (!isCurrentAlbumRender()) return;
        selectedItemDetail.insertAdjacentHTML("afterbegin", `<div class="bom-v1-album-error">${window.BOMUI.SectionState({ title: "Track list temporarily unavailable", message: "The album identity is preserved. Try loading its MusicBrainz tracks again.", actionLabel: "Retry", action: "retry-album" })}</div>`);
        return;
      }

      if (currentUser) {
        const albumId = Number(albumSelection.savedAlbumId || albumSelection.albumId);
        selectedItemDetail.innerHTML = `
          <div class="empty-state">
            <h3>${escapeHtml(albumSelection.title || "Album")}</h3>
            <p class="small">${escapeHtml(albumSelection.artist || "")}</p>
            <p class="small">The track list is temporarily unavailable.</p>
            ${albumId > 0
              ? renderStarSelector(`album-rating-${albumId}`, getYourAlbumRating(albumId))
              : renderRemoteAlbumCatalogueStatus(albumSelection)}
            <button type="button" class="secondary-btn" data-bom-action="retry-album">Retry tracks</button>
          </div>`;
        return;
      }

      selectedItemDetail.innerHTML = isStageOnePresentation() && window.BOMUI
        ? `<div class="bom-v1-album bom-v1-album-error">${window.BOMUI.SectionState({ title: "Album details unavailable", message: "We could not load this album right now.", actionLabel: "Retry", action: "retry-album" })}</div>`
        : `
  <div class="empty-state">
    <h3>Album details unavailable</h3>
    <p class="small">We found the album, but could not load a full track list from MusicBrainz yet.</p>
    <button class="secondary-btn" type="button" onclick="document.querySelector('[data-target=&quot;searchSection&quot;]').click()">← Back to search</button>
  </div>
`;

    }

    return;

  }



  if (selectedItem.type === "song") {

    let savedSong = await autoSaveSelectedSong();



    if (!savedSong) {

      savedSong = selectedItem.externalId

        ? getSavedSongByExternalId(selectedItem.externalId, {
            songId: selectedItem.savedSongId || selectedItem.songId || selectedItem.id,
            albumId: selectedItem.albumId || selectedItem.album_id
          })

        : getSavedSongByTitleArtist(selectedItem.title, selectedItem.artist, {
            albumId: selectedItem.albumId || selectedItem.album_id
          });

    }



    const avgData = savedSong ? getSongAverage(savedSong.id) : null;

    const yourRating = savedSong ? getYourSongRating(savedSong.id) : null;

    const linkedAlbum = savedSong?.album_id

      ? allAlbums.find((album) => Number(album.id) === Number(savedSong.album_id))

      : null;

    const coverUrl = linkedAlbum ? getAlbumArtworkUrl(linkedAlbum) : "";



    selectedItemDetail.innerHTML = `

      <div class="detail-panel">

        ${buildSelectedBackButton()}

        <div class="detail-hero">

          <div>${getLargeCoverMarkup(coverUrl, `${selectedItem.title} artwork`)}</div>

          <div class="detail-info-panel">

            <div class="media-title">${escapeHtml(song.title || selectedItem.title || "Unknown song")}</div>

${renderArtistCreditLinks(song.artist || selectedItem.artist || "Unknown artist")}

            ${renderFollowControls(selectedItem.artist)}

            <div class="detail-meta-grid">

              <div class="detail-meta-label">Album</div>

<div class="detail-meta-value">
  ${
    song.album_id
      ? `<button class="open-album-btn song-album-link" data-album-id="${song.album_id}">
          ${escapeHtml(getAlbumNameById(song.album_id))}
        </button>`
      : "Unknown"
  }
</div>

              <div class="detail-meta-label">Average rating</div>

              <div class="detail-meta-value">${avgData ? `⭐ ${avgData.avg.toFixed(1)} / 10 (${formatCommunityRatingBand(avgData.band)})` : savedSong ? "Awaiting more community ratings" : "Community rating unavailable"}</div>

              <div class="detail-meta-label">Your rating</div>

              <div class="detail-meta-value">${yourRating !== null ? `${yourRating}/10` : "Not rated"}</div>

            </div>

            <div class="detail-actions">

              ${savedSong

                ? renderStarSelector(`track-rating-${savedSong.id}`, yourRating)

                : `<button id="importSelectedSongBtn">Save song</button>`}

              ${buildSelectedSharePanel(selectedItem)}

            </div>

            ${typeof renderSelectedAdminControls === "function"
  ? renderSelectedAdminControls({
      albumId: savedAlbumId
    })
  : ""
}

<div class="keep-listening-panel">
  <h3>More from this artist</h3>
  <p class="small">Use Search to find more albums by this artist.</p>
</div>

</div>

`;
    updateStickyPlayer(selectedItem);
    requestAnimationFrame(() => activateCarousels(selectedItemDetail));
	

    return;

  }



}

function getSavedAlbumByTitleArtist(title, artist) {
  return allAlbums.find((album) => albumIdentityMatches(album, { title, artist })) || null;
}


async function autoSaveSelectedSong() {

  if (!currentUser) return null;

  if (!selectedItem || selectedItem.type !== "song") return null;



  let savedSong =

    (selectedItem.savedSongId

      ? allSongs.find((row) => Number(row.id) === Number(selectedItem.savedSongId))

      : null) ||

    (selectedItem.externalId ? getSavedSongByExternalId(selectedItem.externalId, {
      songId: selectedItem.songId || selectedItem.id,
      albumId: selectedItem.albumId || selectedItem.album_id
    }) : null) ||

    getSavedSongByTitleArtist(selectedItem.title, selectedItem.artist, {
      albumId: selectedItem.albumId || selectedItem.album_id
    });

  // Opening remote metadata is read-only. New tracks enter BOM only through
  // an administrator-approved album transaction.
  return savedSong || null;



  if (!savedSong) {

    const payload = {

      title: normaliseText(selectedItem.title),

      artist: normaliseText(selectedItem.artist),

      album_id: selectedItem.albumId ? Number(selectedItem.albumId) : null,
	  
	  track_position: selectedItem.trackPosition || selectedItem.track_position || null,

      external_source: selectedItem.externalId ? "musicbrainz" : null,

      external_id: selectedItem.externalId || null

    };



    let response;



    if (payload.external_source && payload.external_id) {

      response = await supabaseClient

        .from("songs")

        .upsert([payload], { onConflict: "album_id,track_position" })

        .select();

    } else {

      response = await supabaseClient

        .from("songs")

        .insert([payload])

        .select();

    } 



    if (response.error) {

      console.warn("Selected song auto-save skipped", response.error?.message || response.error);

      setMessage(globalSearchMessage, "Song opened, but could not be auto-saved for rating. Check the songs table RLS policy.");

      return null;

    }



    await loadLibrary();



    savedSong =

      (selectedItem.externalId ? getSavedSongByExternalId(selectedItem.externalId, {
        songId: selectedItem.savedSongId || selectedItem.songId || selectedItem.id,
        albumId: selectedItem.albumId || selectedItem.album_id
      }) : null) ||

      (Array.isArray(response.data) && response.data[0] ? response.data[0] : null) ||

      getSavedSongByTitleArtist(selectedItem.title, selectedItem.artist, {
        albumId: selectedItem.albumId || selectedItem.album_id
      });

  }



  if (savedSong) {

    selectedItem = {

      ...selectedItem,

      type: "song",

      title: savedSong.title || selectedItem.title,

      artist: savedSong.artist || selectedItem.artist,

      externalId: savedSong.external_id || selectedItem.externalId || "",

      albumId: savedSong.album_id || selectedItem.albumId || "",

      savedSongId: savedSong.id

    };

  }



  renderLibrary();

  renderRecommendations();



  return savedSong;

}



// Coalesce repeated selections without introducing another catalogue write path.
const albumAutoSaveInFlight = new Map();

async function readFunctionErrorPayload(error) {
  const response = error?.context;
  if (!response || typeof response.clone !== "function") return null;
  try {
    return await response.clone().json();
  } catch {
    return null;
  }
}

function isCatalogueDeferral(status) {
  return ["rate_limited", "import_in_progress", "temporarily_busy"].includes(status);
}

async function invokeMemberCatalogue(body, { signal, maxRetries = 0, isWanted = () => true } = {}) {
  const session = capturePrivateSession();
  const wanted = () => !signal?.aborted && isPrivateSessionCurrent(session) && isWanted();
  for (let attempt = 0; ; attempt += 1) {
    const { data, error } = await supabaseClient.functions.invoke("remote-album-catalogue", { body, signal });
    let result = error ? await readFunctionErrorPayload(error) : data;
    // Gateway 429/503 responses can precede the function's own error handler.
    const httpStatus = error?.context?.status;
    if (error && !result?.status && [429, 502, 503, 504].includes(httpStatus)) {
      const header = error.context.headers?.get("Retry-After") || "";
      const delay = /^\d+$/.test(header) ? Number(header) : (Date.parse(header) - Date.now()) / 1000;
      result = { status: "temporarily_busy", retry_after_seconds: Number.isFinite(delay) ? Math.max(1, delay) : 3 };
    }
    if (!isCatalogueDeferral(result?.status)) return result || { status: "failed", retryable: true };

    const seconds = Math.max(1, Number(result.retry_after_seconds) || 3);
    const wait = Math.ceil(seconds * 1000) + 100 + Math.floor(Math.random() * 250);
    const deferred = { ...result, retryAt: Date.now() + wait };
    const retries = result.reason === "musicbrainz_temporarily_unavailable" ? Math.min(maxRetries, 1) : maxRetries;
    if (!wanted() || attempt >= retries || seconds > 10) return deferred;
    await new Promise(resolve => window.setTimeout(resolve, wait));
    if (!wanted()) return deferred;
  }
}

async function autoSaveSelectedAlbum() {
  if (!currentUser) return null;
  if (selectedItem?.type !== "album") return null;
  const item = selectedItem;
  const session = capturePrivateSession();
  const releaseId = String(item.externalId || "").toLowerCase();
  const groupId = String(item.releaseGroupId || "").toLowerCase();
  const keyFor = selection => `${String(selection?.externalId || "").toLowerCase()}:${String(selection?.releaseGroupId || "").toLowerCase()}`;
  const releaseKey = keyFor(item);
  const requestKey = `${session.generation}:${session.userId}:${releaseKey}`;
  const bindCreatedAlbum = (album) => {
    if (!album || selectedItem !== item || !isPrivateSessionCurrent(session)) return album;
    item.savedAlbumId = album.id;
    item.albumId = album.id;
    item.title = album.title;
    item.artist = album.artist;
    item.externalId = album.musicbrainz_release_id || album.external_id || item.externalId;
    item.releaseGroupId = album.musicbrainz_release_group_id || item.releaseGroupId;
    item.coverUrl = getAlbumArtworkUrl(album) || item.coverUrl || "";
    item.releaseDate = album.original_release_date || album.release_date || item.releaseDate || "";
    item.catalogueAutoAddStatus = "ready";
    return album;
  };

  const existing = allAlbums.find(album => !album.is_deleted && albumIdentityMatches(album, item));
  if (existing) return bindCreatedAlbum(existing);
  if (!releaseId) {
    item.catalogueAutoAddStatus = "needs_correction";
    return null;
  }

  let creation = albumAutoSaveInFlight.get(requestKey);
  if (!creation) {
    creation = (async () => {
      const outcome = await invokeMemberCatalogue({ release_id: releaseId, release_group_id: groupId }, {
        maxRetries: 2,
        isWanted: () => selectedItem?.type === "album" && keyFor(selectedItem) === releaseKey
      });
      if (!isPrivateSessionCurrent(session) || !["added", "already_exists"].includes(outcome.status)) return { outcome };
      const result = await loadAlbumDetailData({ type: "album", savedAlbumId: outcome.album_id }, { force: true });
      if (!result?.album || result.album.is_deleted) {
        return { outcome: { status: "failed", reason: "catalogue_read_after_write_failed", retryable: true } };
      }
      invalidatePredictiveCatalogue();
      renderLibrary();
      renderRecommendations();
      return { album: result.album, outcome };
    })().finally(() => albumAutoSaveInFlight.delete(requestKey));
    albumAutoSaveInFlight.set(requestKey, creation);
  }
  const { album, outcome } = await creation;
  if (!isPrivateSessionCurrent(session) || selectedItem !== item) return null;
  if (album) return bindCreatedAlbum(album);
  item.catalogueAutoAddStatus = outcome.status || "failed";
  item.catalogueAutoAddReason = outcome.reason || "catalogue_request_failed";
  item.catalogueAutoAddRetryable = outcome.retryable !== false;
  item.catalogueAutoAddRetryAt = outcome.retryAt;
  return null;
}

async function importSelectedAlbum() {

  // Legacy direct import is intentionally retired. The Admin Catalogue
  // performs previewed, revalidated and atomic album creation.
  if (isAdmin) {
    showOnlySection("adminSection");
    window.BOMAdminCatalogue?.render();
  }
  return;



  let detail = null;

  let releaseGroupCover = "";

  try {

    detail = await fetchAlbumDetail(selectedItem.externalId);

    const releaseGroupId = detail["release-group"]?.id || "";

    releaseGroupCover = await fetchReleaseGroupCover(releaseGroupId);

  } catch {}



  const { data, error } = await supabaseClient

    .from("albums")

    .upsert(

      [{

        title: normaliseText(detail?.title || selectedItem.title),

        artist: normaliseText(detail?.["artist-credit"]?.map((credit) => credit.name).join(", ") || selectedItem.artist),

        external_source: "musicbrainz",

        external_id: selectedItem.externalId,

        cover_art_url: selectedItem.coverUrl || releaseGroupCover || null,

        release_date: normaliseReleaseDate(detail?.date || selectedItem.releaseDate)

      }],

      { onConflict: "external_source,external_id" }

    )

    .select();



  if (error) {

    setMessage(globalSearchMessage, error.message);

    return;

  }



  await loadLibrary();

  const importedAlbum = getSavedAlbumByExternalId(selectedItem.externalId) || (Array.isArray(data) && data[0] ? data[0] : null);

  if (importedAlbum) {

    selectedItem = {

      type: "album",

      title: importedAlbum.title,

      artist: importedAlbum.artist,

      externalId: importedAlbum.external_id || selectedItem.externalId,

      releaseDate: importedAlbum.original_release_date || importedAlbum.release_date || selectedItem.releaseDate || "",

      coverUrl: importedAlbum.cover_art_url || selectedItem.coverUrl || "",

      savedAlbumId: importedAlbum.id

    };

  }



  renderLibrary();

  renderRecommendations(); 

  await renderSelectedItem();

  setMessage(globalSearchMessage, "Album saved.");

}




async function importSelectedSong() {

  const savedSong = await autoSaveSelectedSong();

  await loadLibrary();

  renderLibrary();

  renderRecommendations();

  await renderSelectedItem();



  if (savedSong) {

    setMessage(globalSearchMessage, "Song saved. You can now rate it.");

  }

}



// Phase 1 chart data is deliberately small and read-only. It is shaped like the
// eventual licensed import so the UI and matching code do not need to change.
const QUICK_RATE_UK_SINGLES = Object.freeze({
  1994: [
    { artist: "Oasis", title: "Live Forever" },
    { artist: "Blur", title: "Parklife" },
    { artist: "Pulp", title: "Do You Remember the First Time?" },
    { artist: "Whigfield", title: "Saturday Night" },
    { artist: "East 17", title: "Stay Another Day" }
  ],
  1995: [
    { artist: "Pulp", title: "Common People" },
    { artist: "Oasis", title: "Wonderwall" },
    { artist: "Blur", title: "Country House" },
    { artist: "Edwyn Collins", title: "A Girl Like You" },
    { artist: "Everything but the Girl", title: "Missing" }
  ],
  1996: [
    { artist: "Oasis", title: "Don't Look Back in Anger" },
    { artist: "Spice Girls", title: "Wannabe" },
    { artist: "The Prodigy", title: "Firestarter" },
    { artist: "Underworld", title: "Born Slippy .NUXX" },
    { artist: "The Chemical Brothers", title: "Setting Sun" }
  ],
  1997: [
    { artist: "The Verve", title: "Bitter Sweet Symphony" },
    { artist: "Blur", title: "Song 2" },
    { artist: "Radiohead", title: "Paranoid Android" },
    { artist: "Chumbawamba", title: "Tubthumping" },
    { artist: "No Doubt", title: "Don't Speak" }
  ],
  1998: [
    { artist: "Massive Attack", title: "Teardrop" },
    { artist: "Brandy & Monica", title: "The Boy Is Mine" },
    { artist: "Cornershop", title: "Brimful of Asha" },
    { artist: "Stardust", title: "Music Sounds Better with You" },
    { artist: "Radiohead", title: "No Surprises" }
  ]
});

function resolveQuickRateChartEntry(entry, songs) {
  const available = songs.filter(song => song?.id && !song.is_deleted);
  const recordingId = String(entry?.musicbrainz_recording_id || "").trim().toLowerCase();
  let matches = recordingId
    ? available.filter(song => getConfirmedMusicBrainzRecordingId(song) === recordingId)
    : [];
  let matchMethod = matches.length ? "musicbrainz" : "";
  if (!recordingId && !matches.length) {
    matches = available.filter(song =>
      normaliseCompare(song.title) === normaliseCompare(entry?.title) &&
      normaliseCompare(song.artist) === normaliseCompare(entry?.artist)
    );
    matchMethod = matches.length ? "title_artist" : "";
  }
  const identities = new Set(matches.map(getSongRatingIdentity));
  if (!matches.length) return { ...entry, status: "unmatched", song: null, matchMethod: "" };
  if (identities.size !== 1) return { ...entry, status: "ambiguous", song: null, matchMethod };
  return { ...entry, status: "matched", song: getPreferredSongOccurrence(matches), matchMethod };
}

function buildQuickRateYearModel(entries, songs) {
  return (entries || []).map(entry => resolveQuickRateChartEntry(entry, songs));
}

function buildImportedQuickRateYearModel(rows, songs, canonicalRecordings, year = null) {
  return (rows || []).filter(row => year === null || Number(row.chart_year) === Number(year)).map(row => {
    const matchStatus = String(row.match_status || "").toLowerCase();
    const isAmbiguous = matchStatus === "ambiguous";
    const isUnresolved = matchStatus === "unresolved";
    const directSong = !isAmbiguous && !isUnresolved && row.song_id ? songs.find(candidate => Number(candidate.id) === Number(row.song_id) && !candidate.is_deleted) : null;
    const canonicalSongs = !directSong && row.canonical_song_id
      ? songs.filter(candidate => !candidate.is_deleted && getCanonicalSongId(candidate) === row.canonical_song_id)
      : [];
    const song = isAmbiguous || isUnresolved ? null : directSong || getPreferredSongOccurrence(canonicalSongs);
    const canonicalRecording = !isAmbiguous && !isUnresolved && row.canonical_song_id
      ? canonicalRecordings.find(candidate => candidate.id === row.canonical_song_id)
      : null;
    return {
      ...row,
      status: isAmbiguous ? "ambiguous" : isUnresolved ? "unmatched" : canonicalRecording || song ? "matched" : "unmatched",
      song: song || null,
      canonicalRecording: canonicalRecording || null,
      matchMethod: row.match_method || ""
    };
  });
}

function getQuickRateEntryIdentity(entry) {
  return entry?.canonical_song_id
    ? `canonical:${entry.canonical_song_id}`
    : entry?.song ? getSongRatingIdentity(entry.song) : "";
}

function getQuickRateEntryRating(entry) {
  return entry?.canonical_song_id
    ? getYourCanonicalRecordingRating(entry.canonical_song_id)
    : entry?.song ? getYourSongRating(entry.song.id) : null;
}

function getQuickRateProgress(entries, userId) {
  const rateable = entries.filter(entry => entry.status === "matched" && (entry.song || entry.canonical_song_id));
  const rateableIdentities = new Set(rateable.map(getQuickRateEntryIdentity));
  const ratedIdentities = new Set();
  rateable.forEach(entry => {
    if (getQuickRateEntryRating(entry) !== null) ratedIdentities.add(getQuickRateEntryIdentity(entry));
  });
  const total = rateableIdentities.size;
  const rated = ratedIdentities.size;
  const pending = entries.filter(entry => entry.status === "unmatched" || entry.status === "ambiguous").length;
  return { rated, total, pending, percentage: total ? Math.round((rated / total) * 100) : 0 };
}

function getQuickRateDecades(years) {
  return [...new Set((years || []).map(year => Math.floor(Number(year) / 10) * 10).filter(Number.isFinite))]
    .sort((a, b) => a - b);
}

function getQuickRateAvailableYears(collection, importedEntries) {
  return collection === "uk-number-ones" || collection === "bom-tracks"
    ? [...new Set((importedEntries || [])
      .filter(row => row.collection_key === collection)
      .map(row => Number(row.chart_year))
      .filter(Number.isInteger))].sort((a, b) => b - a)
    : Object.keys(QUICK_RATE_UK_SINGLES).map(Number).filter(Number.isInteger).sort((a, b) => b - a);
}

function getValidQuickRateYear(years, selectedYear) {
  const availableYears = (years || []).map(Number).filter(Number.isInteger);
  const selected = Number(selectedYear);
  return availableYears.includes(selected) ? selected : availableYears[0] ?? null;
}

function getQuickRateYearNavigation(years, selectedYear) {
  const chronological = [...(years || [])].map(Number).filter(Number.isFinite).sort((a, b) => a - b);
  const index = chronological.indexOf(Number(selectedYear));
  return {
    previous: index > 0 ? chronological[index - 1] : null,
    next: index >= 0 && index < chronological.length - 1 ? chronological[index + 1] : null
  };
}

function getQuickRateDecadeYear(years, decade) {
  return [...(years || [])].map(Number).filter(year => year >= decade && year < decade + 10).sort((a, b) => b - a)[0] || null;
}

function getQuickRateYearsInDecade(years, decade) {
  return [...(years || [])].map(Number).filter(year => year >= decade && year < decade + 10).sort((a, b) => a - b);
}

function getQuickRateCollectionYearState(collection, importedEntries, requestedYear = null) {
  const years = getQuickRateAvailableYears(collection, importedEntries);
  const selectedYear = getValidQuickRateYear(years, requestedYear);
  return {
    years,
    selectedYear,
    pickerDecade: selectedYear === null ? null : Math.floor(selectedYear / 10) * 10
  };
}

function formatQuickRateChartDate(value) {
  if (!value) return "";
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function isQuickRateEntryRated(entry) {
  return Boolean(entry?.status === "matched" && (entry.song || entry.canonical_song_id) && getQuickRateEntryRating(entry) !== null);
}

function filterQuickRateEntries(entries, filter = "all") {
  return filter === "unrated"
    ? entries.filter(entry => entry?.status === "matched" && (entry.song || entry.canonical_song_id) && !isQuickRateEntryRated(entry))
    : [...entries];
}

function getNextUnratedQuickRateEntry(entries, currentIdentity = "") {
  const candidates = entries.filter(entry =>
    entry?.status === "matched" && (entry.song || entry.canonical_song_id) && !isQuickRateEntryRated(entry)
  );
  if (!candidates.length) return null;
  const currentIndex = candidates.findIndex(entry =>
    getQuickRateEntryIdentity(entry) === currentIdentity || Number(entry.song?.id) === Number(currentIdentity)
  );
  return candidates[(currentIndex + 1) % candidates.length];
}

function getQuickRateArtistDestination(song, album, fallbackArtist = "", artistIdentities = []) {
  const artist = normaliseText(song?.artist || album?.artist || fallbackArtist);
  if (!artist) return null;
  const resolveArtist = name => {
    const artistKey = normaliseCompare(name);
    const matches = (artistIdentities || [])
      .filter(candidate => candidate?.musicbrainz_artist_id && normaliseCompare(candidate.artist_name) === artistKey);
    const identities = new Set(matches.map(candidate => String(candidate.musicbrainz_artist_id)));
    if (identities.size !== 1) return null;
    const hero = matches.find(candidate => candidate.imageUrl) || null;
    return { artist: normaliseText(matches[0]?.artist_name || name), artistId: [...identities][0], imageUrl: hero?.imageUrl || "", imageAttribution: hero };
  };
  const exact = resolveArtist(artist);
  if (exact) return exact;
  const collaborators = artist.split(/\s+(?:&|and|with|feat\.?|featuring|x)\s+|,\s*/i).map(normaliseText).filter(Boolean);
  if (collaborators.length < 2) return null;
  return collaborators.map(resolveArtist).find(Boolean) || null;
}

// The original random queue remains available for existing callers and tests.
function buildQuickRateQueue(songs, ratings, userId, random = Math.random) {
  const rated = new Set(ratings.filter(row => row.user_id === userId).map(row => Number(row.song_id)));
  const getTrackKey = song => {
    const canonicalId = getCanonicalSongId(song);
    if (canonicalId) return `canonical:${canonicalId}`;
    const recordingId = getConfirmedMusicBrainzRecordingId(song);
    return recordingId ? `musicbrainz:${recordingId}` : `song:${Number(song.id)}`;
  };
  const ratedKeys = new Set(songs.filter(song => rated.has(Number(song.id))).map(getTrackKey));
  const seen = new Set();
  const queue = songs.filter(song => {
    if (!song?.id || Number(song.is_deleted || 0) === 1) return false;
    const key = getTrackKey(song);
    if (rated.has(Number(song.id)) || ratedKeys.has(key) || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  for (let i = queue.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [queue[i], queue[j]] = [queue[j], queue[i]];
  }
  for (let i = 1; i < queue.length; i++) {
    if (normaliseCompare(queue[i].artist) !== normaliseCompare(queue[i - 1].artist)) continue;
    const replacement = queue.findIndex((song, candidateIndex) =>
      candidateIndex > i && normaliseCompare(song.artist) !== normaliseCompare(queue[i - 1].artist)
    );
    if (replacement > i) [queue[i], queue[replacement]] = [queue[replacement], queue[i]];
  }
  return queue;
}

function getQuickRateSpotifyItem(song, album) {
  if (song?.spotify_track_id) {
    return {
      id: song.spotify_track_id,
      uri: `spotify:track:${song.spotify_track_id}`,
      externalUrl: `https://open.spotify.com/track/${song.spotify_track_id}`
    };
  }
  const uri = song?.spotify_uri || (song?.external_source === "spotify" ? `spotify:track:${song.external_id}` : "");
  const id = song?.spotify_track_id || (uri ? uri.split(":").pop() : "");
  if (id) return { id, uri };
  return getCachedSpotifyMatch({ title: song?.title, artist: song?.artist, album: album?.title || "" });
}

async function resolveQuickRateSpotifyTrack(song) {
  const cooldown = getSpotifyResolverCooldown();
  if (cooldown) throw createSpotifyResolverCooldownError(cooldown);

  const { data: { session }, error: sessionError } = await supabaseClient.auth.getSession();
  if (sessionError || !session?.access_token) {
    throw new Error("Your Bank of Music session has expired. Please log in again.");
  }

  const response = await fetch(SPOTIFY_TOKEN_FUNCTION_URL, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      apikey: window.SUPABASE_ANON_KEY,
      Authorization: `Bearer ${session.access_token}`
    },
    body: JSON.stringify({ action: "resolve_track", song_id: Number(song.id) })
  });

  let data = {};
  try {
    data = await response.json();
  } catch {
    data = {};
  }

  if (response.status === 429) {
    const retryAfter = Number(response.headers.get("Retry-After") || data.retry_after || 1);
    const fallbackExpiry = Date.now() + (Number.isFinite(retryAfter) ? retryAfter : 1) * 1000;
    const cooldown = {
      expiresAt: Date.parse(data.cooldown_expires_at || "") || fallbackExpiry,
      reason: String(data.reason || "")
    };
    localStorage.setItem(SPOTIFY_RESOLVER_COOLDOWN_KEY, JSON.stringify(cooldown));
    throw createSpotifyResolverCooldownError(cooldown);
  }

  if (!response.ok) {
    throw new Error(data.error || `Spotify resolver failed with HTTP ${response.status}.`);
  }

  if (data.status !== "matched" || !data.spotify_track_id) return null;

  song.spotify_track_id = data.spotify_track_id;
  song.spotify_matched_at = data.spotify_matched_at || new Date().toISOString();
  const spotifyItem = {
    id: data.spotify_track_id,
    uri: `spotify:track:${data.spotify_track_id}`,
    identitySource: data.identity_source || "spotify",
    external_urls: { spotify: `https://open.spotify.com/track/${data.spotify_track_id}` }
  };
  cacheSpotifyMatch(song, spotifyItem);
  return spotifyItem;
}

const SPOTIFY_RESOLVER_COOLDOWN_KEY = "bom_spotify_resolver_cooldown";

function getSpotifyResolverCooldown() {
  let cooldown = null;
  try {
    cooldown = JSON.parse(localStorage.getItem(SPOTIFY_RESOLVER_COOLDOWN_KEY) || "null");
  } catch {
    cooldown = null;
  }
  if (!Number.isFinite(Number(cooldown?.expiresAt)) || Number(cooldown.expiresAt) <= Date.now()) {
    localStorage.removeItem(SPOTIFY_RESOLVER_COOLDOWN_KEY);
    return null;
  }
  return cooldown;
}

function createSpotifyResolverCooldownError(cooldown) {
  const expiry = new Date(Number(cooldown.expiresAt));
  const time = expiry.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const error = new Error(
    `Spotify's API limit has been reached. New track matching is temporarily unavailable. ` +
    `Please try again after approximately ${time}. Already-matched Spotify tracks can still be played.`
  );
  error.status = 429;
  error.retryAfter = Math.max(1, Math.ceil((Number(cooldown.expiresAt) - Date.now()) / 1000));
  error.cooldownExpiresAt = Number(cooldown.expiresAt);
  error.reason = String(cooldown.reason || "");
  return error;
}

function renderQuickRateSpotifyFailure(target, song, error = null) {
  if (!target) return;
  const fallbackUrl = getSpotifySearchFallbackUrl(song);
  const rateLimited = Number(error?.status) === 429 || Number(error?.retryAfter) > 0;
  target.classList.remove("hidden");
  target.innerHTML = `<div class="spotify-embed-error">
    <strong>${rateLimited ? "Spotify's API limit has been reached." : "BoM could not find an exact Spotify match."}</strong>
    <span>${rateLimited ? escapeHtml(error.message) : "You can still search for it directly in Spotify."}</span>
    <a class="spotify-open-externally-btn" href="${escapeHtml(fallbackUrl)}" target="_blank" rel="noopener noreferrer">Search in Spotify</a>
  </div>`;
}

async function listenToQuickRateTrack({ song, album, target, button }) {
  if (!song || !target || !button) return false;
  const originalText = button.textContent;
  const originalHtml = typeof button.innerHTML === "string" ? button.innerHTML : "";
  button.disabled = true;
  button.textContent = "Finding on Spotify…";
  target.classList.remove("hidden");
  target.innerHTML = `<div class="spotify-embed-loading">Finding ${escapeHtml(song.title)} in Spotify…</div>`;

  try {
    await recordMusicProviderClick({
      provider: "spotify",
      type: "song",
      title: song.title,
      artist: song.artist,
      album: album?.title || ""
    });

    const spotifyItem = getQuickRateSpotifyItem(song, album) ||
      await resolveQuickRateSpotifyTrack(song);
    if (!spotifyItem) {
      renderQuickRateSpotifyFailure(target, song);
      return false;
    }

    const embedUrl = buildSpotifyEmbedUrl({ type: "song", spotifyItem });
    const externalUrl = spotifyItem.external_urls?.spotify || spotifyItem.externalUrl ||
      `https://open.spotify.com/track/${encodeURIComponent(getSpotifyEntityId(spotifyItem))}`;
    const rendered = await renderSpotifyEmbed({
      target,
      type: "song",
      title: song.title,
      artist: song.artist,
      embedUrl,
      externalUrl
    });
    if (!rendered) throw new Error("NO_PLAYABLE_SPOTIFY_EMBED");
    button.textContent = "Player loaded";
    return true;
  } catch (error) {
    console.error("Quick Rate Spotify player failed:", error);
    renderQuickRateSpotifyFailure(target, song, error);
    return false;
  } finally {
    button.disabled = false;
    if (button.textContent !== "Player loaded") {
      if (originalHtml) button.innerHTML = originalHtml;
      else button.textContent = originalText;
    }
  }
}

async function fetchQuickRateRows(table, columns, userId, sessionSnapshot = capturePrivateSession(userId)) {
  const ownerOnlyTable = table === "ratings" || table === "song_ratings";
  if (ownerOnlyTable && !userId) return [];
  if (ownerOnlyTable) assertPrivateSessionCurrent(sessionSnapshot);
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    let query = supabaseClient.from(table).select(columns).order("id", { ascending: true });
    if (ownerOnlyTable) query = query.eq("user_id", userId);
    const { data, error } = await query.range(offset, offset + 999);
    if (error) throw error;
    if (ownerOnlyTable) assertPrivateSessionCurrent(sessionSnapshot);
    rows.push(...(data || []));
    if (!data || data.length < 1000) return rows;
  }
}

async function fetchQuickRateArtistIdentities(artistNames = []) {
  const names = [...new Set((artistNames || []).map(normaliseText).filter(Boolean))];
  if (!names.length) return [];
  const [catalogue, heroes] = await Promise.all([
    supabaseClient.from("artist_catalog").select("artist_name,musicbrainz_artist_id").in("artist_name", names).not("musicbrainz_artist_id", "is", null),
    supabaseClient.from("artist_hero_overrides").select("artist_name,musicbrainz_artist_id,storage_path,updated_at,image_credit,image_source_url,image_license_name,image_license_url,image_modification_note").in("artist_name", names).not("musicbrainz_artist_id", "is", null)
  ]);
  if (catalogue.error) throw catalogue.error;
  if (heroes.error) throw heroes.error;
  return [...(catalogue.data || []), ...(heroes.data || []).map(row => ({
    ...row,
    imageUrl: getArtistHeroPublicUrl(row.storage_path, row.updated_at)
  }))];
}

function enrichQuickRateArtistIdentities(dialog, userId, onReady, artistNames = []) {
  return fetchQuickRateArtistIdentities(artistNames).then(identities => {
    if (!dialog.open || currentUser?.id !== userId) return;
    onReady(identities || []);
  }).catch(() => {});
}

let quickRateHistoryRestore = null;
let quickRateCoreCache = null;
let quickRateCorePromise = null;
let quickRateAlbumsCache = null;
let quickRateAlbumsPromise = null;
const quickRateYearCache = new Map();
const quickRateYearPromises = new Map();
let quickRateYearCacheGeneration = 0;

function invalidateQuickRateYearDataCache() {
  quickRateYearCacheGeneration += 1;
  quickRateYearCache.clear();
  quickRateYearPromises.clear();
}

function getQuickRateRatingRowIdentity(row) {
  if (row?.canonical_song_id) return `canonical:${row.canonical_song_id}`;
  const songId = Number(row?.song_id);
  return Number.isSafeInteger(songId) && songId > 0 ? `song:${songId}` : "";
}

function mergeQuickRateUserRatings(existingRows, loadedRatings, loadedEntries, userId) {
  const loadedIdentities = new Set((loadedEntries || []).map(row => getQuickRateRatingRowIdentity({
    canonical_song_id: row.canonical_song_id,
    song_id: row.resolved_song_id || row.song_id
  })).filter(Boolean));
  const retained = (existingRows || []).filter(row =>
    row.user_id !== userId || !loadedIdentities.has(getQuickRateRatingRowIdentity(row))
  );
  const merged = new Map();
  [...retained, ...(loadedRatings || [])].forEach((row, index) => {
    const identity = getQuickRateRatingRowIdentity(row);
    const key = row.user_id === userId && identity ? `${userId}:${identity}` : `row:${index}`;
    merged.set(key, row);
  });
  return [...merged.values()];
}

function mapQuickRateYearProjection(payload, userId) {
  const rows = Array.isArray(payload?.entries) ? payload.entries : [];
  const songs = rows.filter(row => row.resolved_song_id).map(row => ({
    id: row.resolved_song_id,
    title: row.song_title,
    artist: row.song_artist,
    album_id: row.album_id,
    external_source: row.song_external_source,
    external_id: row.song_external_id,
    canonical_song_id: row.canonical_song_id,
    spotify_track_id: row.spotify_track_id,
    community_rounded_average: row.community_rounded_average,
    community_rating_count_band: normaliseCommunityRatingCountBand(row.community_rating_count_band),
    weighted_score: row.weighted_score,
    is_deleted: false
  }));
  const canonicalRecordings = rows.filter(row => row.canonical_song_id).map(row => ({
    id: row.canonical_song_id,
    title: row.canonical_title || row.title,
    artist: row.canonical_artist || row.artist,
    preferred_spotify_track_id: row.preferred_spotify_track_id || ""
  }));
  const albums = rows.filter(row => row.album_id).map(row => ({
    id: row.album_id,
    title: row.album_title,
    artist: row.album_artist,
    custom_cover: row.custom_cover,
    cover_art_url: row.cover_art_url,
    is_deleted: false
  }));
  const ratings = rows.filter(row => row.personal_rating !== null && row.personal_rating !== undefined).map(row => ({
    user_id: userId,
    song_id: row.resolved_song_id || row.song_id,
    canonical_song_id: row.canonical_song_id,
    rating: row.personal_rating
  }));
  const total = Number(payload?.overall_total || 0);
  const rated = Number(payload?.overall_rated || 0);
  return {
    years: (payload?.years || []).map(Number).filter(Number.isInteger),
    selectedYear: Number(payload?.selected_year),
    importedEntries: rows,
    songs: mergeRowsById([], songs),
    canonicalRecordings: mergeRowsById([], canonicalRecordings),
    albums: mergeRowsById([], albums),
    ratings,
    overallProgress: { total, rated, pending: 0, percentage: total ? Math.round((rated / total) * 100) : 0 }
  };
}

async function loadQuickRateYearData(collection, year, userId) {
  const sessionSnapshot = capturePrivateSession(userId);
  assertPrivateSessionCurrent(sessionSnapshot);
  const requestedYear = Number(year) || 0;
  const key = `${userId}:${collection}:${requestedYear || "latest"}`;
  if (quickRateYearCache.has(key)) {
    return { ...quickRateYearCache.get(key) };
  }
  if (quickRateYearPromises.has(key)) return quickRateYearPromises.get(key);
  const cacheGeneration = quickRateYearCacheGeneration;
  const request = (async () => {
    if (collection === "uk-number-ones" || collection === "bom-tracks") {
      const { data, error } = await supabaseClient.rpc("get_quick_rate_year", {
        p_collection_key: collection,
        p_chart_year: requestedYear || null
      });
      if (error) throw error;
      assertPrivateSessionCurrent(sessionSnapshot);
      return mapQuickRateYearProjection(data, userId);
    }
    const selectedYear = getValidQuickRateYear(Object.keys(QUICK_RATE_UK_SINGLES).map(Number), requestedYear);
    const entries = QUICK_RATE_UK_SINGLES[selectedYear] || [];
    const [songs, ratings] = await Promise.all([
      fetchRowsInChunks("songs", "title", entries.map(entry => entry.title), "id,title,artist,album_id,external_source,external_id,canonical_song_id,is_deleted,spotify_track_id"),
      fetchQuickRateRows("song_ratings", "id,user_id,song_id,canonical_song_id,rating", userId, sessionSnapshot)
    ]);
    const visibleSongs = songs.filter(song => !song.is_deleted);
    const [albums, canonicalRecordings] = await Promise.all([
      fetchRowsInChunks("albums", "id", visibleSongs.map(song => song.album_id), "*"),
      fetchRowsInChunks("canonical_recordings", "id", visibleSongs.map(song => song.canonical_song_id), "id,title,artist,preferred_spotify_track_id")
    ]);
    return {
      years: Object.keys(QUICK_RATE_UK_SINGLES).map(Number).sort((a, b) => b - a),
      selectedYear,
      importedEntries: [], songs: visibleSongs, albums, canonicalRecordings, ratings, overallProgress: null
    };
  })();
  const promise = (async () => {
    let result;
    try {
      result = await request;
    } catch (error) {
      if (isStalePrivateSessionError(error)) throw error;
      if (cacheGeneration !== quickRateYearCacheGeneration) {
        assertPrivateSessionCurrent(sessionSnapshot);
        return loadQuickRateYearData(collection, requestedYear, userId);
      }
      throw error;
    }
    assertPrivateSessionCurrent(sessionSnapshot);
    if (cacheGeneration !== quickRateYearCacheGeneration) {
      return loadQuickRateYearData(collection, requestedYear, userId);
    }
    quickRateYearCache.set(key, result);
    return result;
  })();
  quickRateYearPromises.set(key, promise);
  try {
    return await promise;
  } finally {
    if (quickRateYearPromises.get(key) === promise) quickRateYearPromises.delete(key);
  }
}

async function loadQuickRateCore(userId) {
  const sessionSnapshot = capturePrivateSession(userId);
  assertPrivateSessionCurrent(sessionSnapshot);
  if (quickRateCoreCache?.userId === userId) {
    return { ...quickRateCoreCache, ratings: allSongRatings.filter(row => row.user_id === userId) };
  }
  if (quickRateCorePromise?.userId === userId) return quickRateCorePromise.promise;
  const promise = Promise.all([
    fetchQuickRateRows("songs", "id,title,artist,album_id,external_source,external_id,canonical_song_id,is_deleted,spotify_track_id"),
    fetchQuickRateRows("canonical_recordings", "id,title,artist,preferred_spotify_track_id"),
    fetchQuickRateRows("song_ratings", "id,user_id,song_id,canonical_song_id,rating", userId, sessionSnapshot),
    fetchQuickRateRows("quick_rate_collection_tracks", "*")
  ]).then(([songs, canonicalRecordings, ratings, importedEntries]) => {
    assertPrivateSessionCurrent(sessionSnapshot);
    quickRateCoreCache = { userId, songs, canonicalRecordings, ratings, importedEntries };
    return quickRateCoreCache;
  });
  quickRateCorePromise = { userId, promise };
  try {
    return await promise;
  } finally {
    if (quickRateCorePromise?.promise === promise) quickRateCorePromise = null;
  }
}

async function loadQuickRateAlbums() {
  if (quickRateAlbumsCache) return quickRateAlbumsCache;
  if (quickRateAlbumsPromise) return quickRateAlbumsPromise;
  quickRateAlbumsPromise = fetchQuickRateRows("albums", "*").then(albums => {
    quickRateAlbumsCache = albums;
    return albums;
  });
  try {
    return await quickRateAlbumsPromise;
  } finally {
    quickRateAlbumsPromise = null;
  }
}

function bindQuickRateCloseNavigation(dialog, { collectionHistoryOwned = false } = {}) {
  let returnToCollectionOrigin = false;
  let preserveRestorationState = false;
  const requestClose = () => {
    returnToCollectionOrigin = collectionHistoryOwned;
    dialog.close();
  };
  dialog.replaceQuickRateState = () => {
    preserveRestorationState = true;
    dialog.close();
  };
  dialog.addEventListener("cancel", () => {
    returnToCollectionOrigin = collectionHistoryOwned;
  });
  dialog.addEventListener("close", () => {
    if (!preserveRestorationState && window.history.state?.bomQuickRate) {
      window.history.replaceState({ ...window.history.state, bomQuickRate: null }, "", window.location.href);
    }
    dialog.remove();
    if (returnToCollectionOrigin) window.history.back();
  });
  dialog.querySelector("[data-quick-exit]").onclick = requestClose;
}

function prepareQuickRateDialog(restoredState = null) {
  const existingDialog = document.getElementById("bomQuickRate");
  if (existingDialog?.open) {
    if (!restoredState) return false;
    if (typeof existingDialog.replaceQuickRateState === "function") existingDialog.replaceQuickRateState();
    else existingDialog.close();
  }
  existingDialog?.remove();
  return true;
}

async function openQuickRate(restoredState = null, { collectionHistoryOwned = false } = {}) {
  if (!currentUser || !prepareQuickRateDialog(restoredState)) return;
  const userId = currentUser.id;
  const dialog = document.createElement("dialog");
  dialog.id = "bomQuickRate";
  dialog.className = "bom-v1-quick-rate bom-v1-album";
  dialog.setAttribute("aria-labelledby", "bomQuickRateTitle");
  dialog.innerHTML = `<header><div><p class="bom-v1-quick-kicker">Quick Rate</p><h1 id="bomQuickRateTitle">UK No.1s</h1><p class="bom-v1-quick-subtitle" data-quick-subtitle>Browse every UK chart-topper from 1952 to today and rate verified recordings</p></div><button type="button" data-quick-exit>Exit</button></header>
    <div data-quick-collections role="group" aria-label="Choose a Quick Rate collection"><button type="button" data-quick-collection="bom-tracks" aria-pressed="false">BOM Tracks by Year</button><button type="button" data-quick-collection="uk-number-ones" aria-pressed="true">UK No.1s</button></div>
    <nav data-quick-years aria-label="Choose a UK singles year"></nav>
    <div data-quick-card></div><p data-quick-status role="status">Loading UK No.1s…</p>`;
  document.body.append(dialog);
  const card = dialog.querySelector("[data-quick-card]");
  const status = dialog.querySelector("[data-quick-status]");
  let selectedCollection = restoredState?.selectedCollection === "uk-singles"
    ? "bom-tracks"
    : restoredState?.selectedCollection || "uk-number-ones";
  let years = [], selectedYear = restoredState?.selectedYear ?? null;
  let selectedFilter = restoredState?.selectedFilter === "unrated" ? "unrated" : "all";
  let pickerDecade = restoredState?.pickerDecade ?? null;
  let expandedIdentity = restoredState?.expandedIdentity || "";
  let songs = [], albums = [], artistIdentities = [], canonicalRecordings = [], importedEntries = [], yearEntries = [], availableYears = [], overallProgressOverride = null, historicalCovers = new Map(), busy = false;
  let lastNavigatedIdentity = restoredState?.lastNavigatedIdentity || null;
  let restorePositionPending = Boolean(restoredState);
  let loadSequence = 0;
  bindQuickRateCloseNavigation(dialog, { collectionHistoryOwned });
  dialog.showModal();

  function render(focus = false) {
    if (!dialog.open) return;
    if (currentUser?.id !== userId) { dialog.close(); return; }
    const isNumberOnes = selectedCollection === "uk-number-ones";
    const isBomTracks = selectedCollection === "bom-tracks";
    const selection = availableYears.length
      ? { years: availableYears, selectedYear: getValidQuickRateYear(availableYears, selectedYear), pickerDecade }
      : getQuickRateCollectionYearState(selectedCollection, importedEntries, selectedYear);
    years = selection.years;
    if (selection.selectedYear !== selectedYear) {
      selectedYear = selection.selectedYear;
      pickerDecade = selection.pickerDecade;
    }
    dialog.querySelectorAll("[data-quick-collection]").forEach(button => button.setAttribute("aria-pressed", String(button.dataset.quickCollection === selectedCollection)));
    dialog.querySelector("#bomQuickRateTitle").textContent = isNumberOnes ? "UK No.1s" : "BOM Tracks by Year";
    dialog.querySelector("[data-quick-subtitle]").textContent = isNumberOnes
      ? "Browse every UK chart-topper from 1952 to today and rate verified recordings"
      : "Explore and rate the BOM catalogue by original release year";
    if (selectedYear === null) {
      dialog.querySelector("[data-quick-years]").innerHTML = '<p class="bom-v1-quick-years-loading">Loading available years…</p>';
      card.innerHTML = '<p class="bom-v1-quick-empty">Loading this collection…</p>';
      status.textContent = "Loading available years…";
      return;
    }
    yearEntries = isNumberOnes || isBomTracks
      ? buildImportedQuickRateYearModel(importedEntries, songs, canonicalRecordings, selectedYear)
      : buildQuickRateYearModel(QUICK_RATE_UK_SINGLES[selectedYear], songs);
    const progress = getQuickRateProgress(yearEntries, userId);
    const visibleEntries = filterQuickRateEntries(yearEntries, selectedFilter);
    const nextUnrated = getNextUnratedQuickRateEntry(yearEntries);
    const yearNavigation = getQuickRateYearNavigation(years, selectedYear);
    const decades = getQuickRateDecades(years);
    if (!decades.includes(pickerDecade)) pickerDecade = Math.floor(selectedYear / 10) * 10;
    const pickerYears = getQuickRateYearsInDecade(years, pickerDecade);
    const overallProgress = isNumberOnes || isBomTracks
      ? overallProgressOverride || getQuickRateProgress(buildImportedQuickRateYearModel(importedEntries.filter(row => row.collection_key === "uk-number-ones"), songs, canonicalRecordings), userId)
      : null;
    const newestYear = years.length ? Math.max(...years) : null;
    const latestChartDate = isNumberOnes && selectedYear === newestYear
      ? importedEntries.filter(row => row.collection_key === "uk-number-ones" && Number(row.chart_year) === selectedYear && row.first_number_one_date)
        .map(row => row.first_number_one_date).sort().at(-1)
      : "";
    dialog.querySelector("[data-quick-years]").innerHTML = `<div class="bom-v1-quick-year-picker">
      <button type="button" data-quick-year="${yearNavigation.previous || ""}" aria-label="Previous available year"${yearNavigation.previous ? "" : " disabled"}>← <span>${yearNavigation.previous || "Previous"}</span></button>
      <details class="bom-v1-quick-year-control"><summary aria-label="Choose year, currently ${selectedYear}">${selectedYear} <span aria-hidden="true">▾</span></summary><div class="bom-v1-quick-year-panel"><strong>Choose year</strong><div class="bom-v1-quick-picker-decades">${decades.map(decade => `<button type="button" data-quick-picker-decade="${decade}" aria-pressed="${pickerDecade === decade}">${decade}s</button>`).join("")}</div><strong>${pickerDecade}s</strong><div class="bom-v1-quick-picker-years">${pickerYears.map(year => `<button type="button" data-quick-picker-year="${year}" aria-pressed="${selectedYear === year}">${year}</button>`).join("")}</div></div></details>
      <button type="button" data-quick-year="${yearNavigation.next || ""}" aria-label="Next available year"${yearNavigation.next ? "" : " disabled"}><span>${yearNavigation.next || "Next"}</span> →</button>
    </div>`;
    card.innerHTML = `<section class="bom-v1-quick-year" aria-labelledby="bomQuickYearTitle">
      <div class="bom-v1-quick-summary"><div><h2 id="bomQuickYearTitle">${selectedYear} <span>· ${yearEntries.length} ${isNumberOnes ? "No.1s" : isBomTracks ? "BOM tracks" : "singles"}</span></h2><small><strong data-quick-progress-count>${progress.rated} rated</strong>${progress.pending ? ` · ${progress.pending} pending` : ""}${latestChartDate ? ` · Updated through ${escapeHtml(formatQuickRateChartDate(latestChartDate))}` : ""}</small></div>${overallProgress ? `<span class="bom-v1-quick-overall">Overall ${overallProgress.rated.toLocaleString("en-GB")} / ${overallProgress.total.toLocaleString("en-GB")} · ${overallProgress.percentage}%</span>` : `<span class="bom-v1-quick-overall">${progress.rated} / ${progress.total} rated</span>`}</div>
      <div class="bom-v1-quick-progress-track" role="progressbar" aria-label="${progress.rated} of ${progress.total} tracks rated" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${progress.percentage}"><span style="width:${progress.percentage}%"></span></div>
      <div class="bom-v1-quick-tools"><div class="bom-v1-quick-filter" role="group" aria-label="Filter tracks"><button type="button" data-quick-filter="all" aria-pressed="${selectedFilter === "all"}">All</button><button type="button" data-quick-filter="unrated" aria-pressed="${selectedFilter === "unrated"}">Unrated</button></div><button type="button" data-quick-next${nextUnrated ? "" : " disabled"}>Next unrated →</button></div>
      <div class="bom-v1-quick-list">${visibleEntries.length ? visibleEntries.map((entry, entryIndex) => {
        if (entry.status !== "matched" || (!entry.song && !entry.canonicalRecording)) {
          const reason = entry.status === "ambiguous"
            ? (isNumberOnes ? "Recording identity needs review" : "Catalogue match needs review")
            : (isNumberOnes ? "Recording not yet resolved in BOM" : "Not yet in the BOM catalogue");
          const chartDate = formatQuickRateChartDate(entry.first_number_one_date);
          const content = `<strong>${escapeHtml(entry.title)}</strong><span>${escapeHtml(entry.artist)}${chartDate ? ` · ${escapeHtml(chartDate)}` : ""}</span><small>${reason}</small>`;
          const destination = isNumberOnes
            ? `<button type="button" class="bom-v1-quick-track" data-quick-historical-id="${escapeHtml(entry.id)}" aria-label="Open historical details for ${escapeHtml(entry.title)} by ${escapeHtml(entry.artist)}">${content}</button>`
            : `<div class="bom-v1-quick-track">${content}</div>`;
          const historicalArtwork = historicalCovers.get(Number(entry.id)) || "";
          return `<article class="bom-v1-quick-row is-unavailable"><span class="bom-v1-quick-index">${yearEntries.indexOf(entry) + 1}</span><div class="bom-v1-quick-thumb">${historicalArtwork ? `<img src="${escapeHtml(historicalArtwork)}" alt="" loading="lazy" decoding="async" onerror="this.style.display='none'">` : ""}<span aria-hidden="true">♪</span></div>${destination}</article>`;
        }
        const song = entry.song;
        const recording = entry.canonicalRecording;
        const album = song ? albums.find(row => Number(row.id) === Number(song.album_id)) : null;
        const artwork = getAlbumArtworkUrl(album);
        const rating = getQuickRateEntryRating(entry);
        const control = entry.canonical_song_id
          ? buildCompactCanonicalRatingControl(entry.canonical_song_id, rating)
          : buildCompactTrackRatingControl(song.id, rating)
            .replaceAll('handleStarOptionClick(event, this)', 'handleQuickRateClick(event, this)');
        const identity = getQuickRateEntryIdentity(entry);
        const title = song ? song.title : recording?.title || entry.title;
        const artist = song ? song.artist : recording?.artist || entry.artist;
        const canonicalSpotify = recording?.preferred_spotify_track_id || "";
        const chartDate = formatQuickRateChartDate(entry.first_number_one_date);
        const artistDestination = getQuickRateArtistDestination(song, album, artist, artistIdentities);
        const artistCreditHtml = renderArtistCreditLinks(artist,artistIdentities,{quickRate:true});
        const hasArtistDestination = artistCreditHtml.includes("data-quick-artist=");
        const trackDestination = song?.id ? { songId: song.id, title: song.title || title } : null;
        const usesArtistHero = !artwork && Boolean(artistDestination?.imageUrl);
        const expanded = expandedIdentity === identity;
        const listen = song
          ? `<button type="button" class="bom-v1-quick-listen" data-quick-listen="${song.id}" aria-label="Listen to ${escapeHtml(title)} on Spotify" onclick="return handleQuickRateListen(event,this)"><span aria-hidden="true">▶</span><span class="bom-v1-quick-listen-label">Listen</span></button>`
          : canonicalSpotify
            ? `<button type="button" class="bom-v1-quick-listen" data-quick-canonical-listen="${recording.id}" aria-label="Listen to ${escapeHtml(title)} on Spotify" onclick="return handleQuickRateListen(event,this)"><span aria-hidden="true">▶</span><span class="bom-v1-quick-listen-label">Listen</span></button>`
            : "";
        const discoveryListen = listen
          ? listen.replace('class="bom-v1-quick-listen"', 'class="bom-v1-quick-discovery-listen"').replace(/<span class="bom-v1-quick-listen-label">Listen<\/span>/, '<span>Listen on Spotify</span>')
          : "";
        const discovery = expanded ? `<div class="bom-v1-quick-discovery" data-quick-discovery>
          <div><span>Artists</span><div class="bom-v1-quick-artist-credit">${artistCreditHtml}</div>${usesArtistHero ? window.BOMUI.ImageCredit(artistDestination.imageAttribution) : ""}</div>
          ${trackDestination ? `<div><span>Track</span><button type="button" data-quick-track="${escapeHtml(trackDestination.songId)}">Open ${escapeHtml(trackDestination.title)} on BOM <span aria-hidden="true">→</span></button></div>` : !hasArtistDestination ? `<div><span>Catalogue</span><small>No BOM artist or track page is available for this historical entry yet.</small></div>` : ""}
          ${discoveryListen}
          <div class="bom-quick-spotify hidden" data-quick-player></div>
        </div>` : "";
        const communityCountBand = normaliseCommunityRatingCountBand(entry.community_rating_count_band || song?.community_rating_count_band);
        const communityAverage = Number(entry.community_rounded_average ?? song?.community_rounded_average);
        const startsCommunitySection = isBomTracks && entryIndex === 0;
        const startsUnratedSection = isBomTracks && !communityCountBand && (entryIndex === 0 || Boolean(visibleEntries[entryIndex - 1]?.community_rating_count_band));
        const sectionHeading = startsUnratedSection
          ? `<h3 class="bom-v1-quick-section-title">Awaiting More Ratings <span>Community scores need more ratings</span></h3>`
          : startsCommunitySection
            ? `<h3 class="bom-v1-quick-section-title">Community ranking <span>Using rounded scores and rating-count bands</span></h3>`
            : "";
        const communityMeta = isBomTracks
          ? communityCountBand && Number.isFinite(communityAverage)
            ? `<small class="bom-v1-quick-community">Community ${communityAverage.toFixed(1)} / 10 · ${escapeHtml(formatCommunityRatingBand(communityCountBand))}</small>`
            : `<small class="bom-v1-quick-community">Awaiting more community ratings</small>`
          : "";
        return `${sectionHeading}<article class="bom-v1-quick-row${expanded ? " is-expanded" : ""}" data-quick-entry="${entryIndex}" data-quick-identity="${escapeHtml(identity)}" tabindex="-1">
          <span class="bom-v1-quick-index">${yearEntries.indexOf(entry) + 1}</span>
          <div class="bom-v1-quick-thumb">${artwork || artistDestination?.imageUrl ? `<img src="${escapeHtml(artwork || artistDestination.imageUrl)}" alt="" loading="lazy" decoding="async" onerror="this.hidden=true">` : ""}<span aria-hidden="true">♪</span></div>
          <button type="button" class="bom-v1-quick-track" data-quick-expand aria-expanded="${expanded}" aria-label="${expanded ? "Collapse" : "Explore"} ${escapeHtml(title)} by ${escapeHtml(artist)}"><strong>${escapeHtml(title)}</strong><span>${escapeHtml(artist)}${chartDate ? ` · ${escapeHtml(chartDate)}` : ""}</span>${album ? `<small>${escapeHtml(album.title)}</small>` : ""}${communityMeta}</button>
          <div class="bom-v1-quick-actions">${listen}<div class="bom-v1-quick-rating"><span class="bom-v1-quick-sr-only">Your rating${rating !== null ? `, ${rating} out of 10` : ""}</span>${control}</div></div>
          ${discovery}
        </article>`;
      }).join("") : `<p class="bom-v1-quick-empty">${yearEntries.length ? `Everything rateable in ${selectedYear} has a rating.` : `No BOM catalogue tracks have an original release year of ${selectedYear}.`}</p>`}</div>${isNumberOnes ? '<p class="bom-v1-quick-source">Source: Wikimedia / Wikidata</p>' : ""}</section>`;
    status.textContent = yearEntries.some(entry => entry.status === "matched") ? "Ratings save to the same recording everywhere in BOM." : isBomTracks ? `No BOM catalogue tracks found for ${selectedYear}.` : "No entries for this sample year currently match the BOM catalogue.";
    if (focus) card.querySelector(".bom-v1-track-rating-trigger")?.focus();
    if (restorePositionPending) {
      restorePositionPending = false;
      window.requestAnimationFrame(() => {
        const originRow = restoredState?.originIdentity
          ? card.querySelector(`[data-quick-identity="${CSS.escape(restoredState.originIdentity)}"]`)
          : null;
        if (Number.isFinite(restoredState?.scrollTop)) dialog.scrollTop = restoredState.scrollTop;
        if (originRow) {
          const rowBounds = originRow.getBoundingClientRect();
          const dialogBounds = dialog.getBoundingClientRect();
          if (rowBounds.bottom < dialogBounds.top || rowBounds.top > dialogBounds.bottom) {
            originRow.scrollIntoView({ block: "center" });
          }
        }
      });
    }
  }

  dialog.saveRating = async (button) => {
    const target = String(button.dataset.targetInput || "");
    const canonicalSongId = target.startsWith("canonical-rating-") ? target.replace("canonical-rating-", "") : "";
    const songId = target.startsWith("track-rating-") ? Number(target.replace("track-rating-", "")) : 0;
    if (busy || currentUser?.id !== userId || (!songId && !canonicalSongId)) return;
    busy = true;
    const previousRating = canonicalSongId
      ? getYourCanonicalRecordingRating(canonicalSongId)
      : getYourSongRating(songId);
    button.closest(".bom-v1-quick-row")?.querySelectorAll("button").forEach(item => item.disabled = true);
    status.textContent = "Saving…";
    try {
      const saved = canonicalSongId
        ? await saveCanonicalRecordingRating(canonicalSongId, Number(button.dataset.rating))
        : await saveTrackRating(songId, Number(button.dataset.rating));
      if (!dialog.open || currentUser?.id !== userId) return;
      if (!saved) throw new Error("Rating not saved");
      if (previousRating === null && overallProgressOverride) {
        overallProgressOverride.rated = Math.min(overallProgressOverride.total, overallProgressOverride.rated + 1);
        overallProgressOverride.percentage = overallProgressOverride.total
          ? Math.round((overallProgressOverride.rated / overallProgressOverride.total) * 100)
          : 0;
      }
      status.textContent = `Saved ${button.dataset.rating} / 10`;
      render();
    } catch (error) {
      status.textContent = "Couldn’t save your rating. Please try again.";
    } finally {
      busy = false;
      card.querySelectorAll("button").forEach(item => item.disabled = false);
    }
  };

  dialog.querySelector("[data-quick-collections]").addEventListener("click", event => {
    const collection = event.target.closest("[data-quick-collection]")?.dataset.quickCollection;
    if (!collection || busy || collection === selectedCollection) return;
    selectedCollection = collection;
    selectedYear = null;
    pickerDecade = null;
    selectedFilter = "all";
    expandedIdentity = "";
    lastNavigatedIdentity = null;
    availableYears = [];
    importedEntries = [];
    render(true);
    void loadSelectedQuickRateYear(null, true);
  });

  dialog.querySelector("[data-quick-years]").addEventListener("click", event => {
    const decade = Number(event.target.closest("[data-quick-picker-decade]")?.dataset.quickPickerDecade);
    if (decade) {
      pickerDecade = decade;
      render();
      dialog.querySelector(".bom-v1-quick-year-control")?.setAttribute("open", "");
      return;
    }
    const year = Number(event.target.closest("[data-quick-picker-year]")?.dataset.quickPickerYear || event.target.closest("[data-quick-year]")?.dataset.quickYear);
    if (!year || busy || year === selectedYear) return;
    selectedYear = year;
    pickerDecade = Math.floor(selectedYear / 10) * 10;
    expandedIdentity = "";
    lastNavigatedIdentity = null;
    status.textContent = `Showing UK singles for ${year}.`;
    card.innerHTML = '<p class="bom-v1-quick-empty">Loading this year…</p>';
    void loadSelectedQuickRateYear(year, true);
  });

  card.addEventListener("click", async event => {
    const historicalButton = event.target.closest("[data-quick-historical-id]");
    if (historicalButton) {
      const entry = yearEntries.find(row => String(row.id) === historicalButton.dataset.quickHistoricalId);
      if (!entry || busy) return;
      const restoreState = {selectedCollection,selectedYear,selectedFilter,pickerDecade,expandedIdentity,lastNavigatedIdentity,scrollTop:dialog.scrollTop};
      window.history.replaceState({...(window.history.state||{}),bomQuickRate:restoreState},"",window.location.href);
      window.BOMDiscoverUI?.openHistoricalDetail?.(entry,{origin:"quick-rate"});
      dialog.close();
      return;
    }
    const expandButton = event.target.closest("[data-quick-expand]");
    if (expandButton) {
      const identity = expandButton.closest("[data-quick-identity]")?.dataset.quickIdentity || "";
      expandedIdentity = identity && expandedIdentity !== identity ? identity : "";
      render();
      card.querySelector(`[data-quick-identity="${CSS.escape(identity)}"] [data-quick-expand]`)?.focus();
      return;
    }
    const trackButton = event.target.closest("[data-quick-track]");
    if (trackButton) {
      const songId = Number(trackButton.dataset.quickTrack);
      if (!Number.isSafeInteger(songId) || songId <= 0) return;
      const originRow = trackButton.closest("[data-quick-identity]");
      const restoreState = {selectedCollection,selectedYear,selectedFilter,pickerDecade,expandedIdentity,lastNavigatedIdentity,scrollTop:dialog.scrollTop,originIdentity:originRow?.dataset.quickIdentity || expandedIdentity};
      const restoreToken = `quick-rate-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      quickRateHistoryRestore = {token:restoreToken,data:{songs,albums,artistIdentities,canonicalRecordings,importedEntries}};
      window.history.replaceState({...(window.history.state||{}),bomQuickRate:{...restoreState,restoreToken}},"",window.location.href);
      window.history.pushState({bomQuickRateTrack:true,bomQuickRateCollection:selectedCollection,bomQuickRateSongId:songId},"",window.location.href);
      dialog.close();
      await window.BOMPresentationBridge?.openTrackById(songId,trackButton);
      return;
    }
    const artistButton = event.target.closest("[data-quick-artist]");
    if (artistButton) {
      const artistName = artistButton.dataset.quickArtistName || "";
      const artistId = artistButton.dataset.quickArtist || "";
      if (!artistName) return;
      const originRow = artistButton.closest("[data-quick-identity]");
      const restoreState = {
        selectedCollection,
        selectedYear,
        selectedFilter,
        pickerDecade,
        expandedIdentity,
        lastNavigatedIdentity,
        scrollTop: dialog.scrollTop,
        originIdentity: originRow?.dataset.quickIdentity || expandedIdentity
      };
      const restoreToken = `quick-rate-${Date.now()}-${Math.random().toString(36).slice(2)}`;
      quickRateHistoryRestore = {
        token: restoreToken,
        data: { songs, albums, artistIdentities, canonicalRecordings, importedEntries }
      };
      window.history.replaceState({ ...(window.history.state || {}), bomQuickRate: { ...restoreState, restoreToken } }, "", window.location.href);
      const artistDestination = {
        type: "artist",
        title: artistName,
        name: artistName,
        artist: artistName,
        externalId: artistId,
        artistId
      };
      window.history.pushState({
        bomQuickRateArtist: true,
        bomQuickRateCollection: selectedCollection,
        bomQuickRateArtistName: artistName,
        bomQuickRateArtistId: artistId,
        bomQuickRateArtistToken: restoreToken
      }, "", getItemDeepLinkUrl(artistDestination));
      dialog.close();
      await window.openArtistPage(artistName, artistId);
      return;
    }
    const filterButton = event.target.closest("[data-quick-filter]");
    if (filterButton) {
      selectedFilter = filterButton.dataset.quickFilter === "unrated" ? "unrated" : "all";
      expandedIdentity = "";
      render();
      card.querySelector(`[data-quick-filter="${selectedFilter}"]`)?.focus();
      return;
    }
    const nextButton = event.target.closest("[data-quick-next]");
    if (nextButton) {
      expandedIdentity = "";
      const nextEntry = getNextUnratedQuickRateEntry(yearEntries, lastNavigatedIdentity);
      const identity = nextEntry ? getQuickRateEntryIdentity(nextEntry) : "";
      render();
      const row = identity ? [...card.querySelectorAll("[data-quick-identity]")].find(item => item.dataset.quickIdentity === identity) : null;
      if (!row) return;
      lastNavigatedIdentity = identity;
      row.scrollIntoView({ behavior: "smooth", block: "center" });
      row.querySelector(".bom-v1-track-rating-trigger")?.focus({ preventScroll: true });
      return;
    }
    const clearButton = event.target.closest("[data-clear-track-rating]");
    const clearCanonicalButton = event.target.closest("[data-clear-canonical-rating]");
    if ((!clearButton && !clearCanonicalButton) || busy) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    busy = true;
    status.textContent = "Removing rating…";
    const hadRating = clearCanonicalButton
      ? getYourCanonicalRecordingRating(clearCanonicalButton.dataset.clearCanonicalRating) !== null
      : getYourSongRating(clearButton.dataset.clearTrackRating) !== null;
    const removed = clearCanonicalButton
      ? await deleteCanonicalRecordingRating(clearCanonicalButton.dataset.clearCanonicalRating)
      : await deleteTrackRating(clearButton.dataset.clearTrackRating);
    busy = false;
    if (dialog.open) {
      if (removed && hadRating && overallProgressOverride) {
        overallProgressOverride.rated = Math.max(0, overallProgressOverride.rated - 1);
        overallProgressOverride.percentage = overallProgressOverride.total
          ? Math.round((overallProgressOverride.rated / overallProgressOverride.total) * 100)
          : 0;
      }
      render();
      status.textContent = removed ? "Rating removed." : "Couldn’t remove your rating. Please try again.";
    }
  });

  async function loadSelectedQuickRateYear(requestedYear = null, focus = false) {
    const sequence = ++loadSequence;
    status.textContent = "Loading tracks…";
    try {
      const loaded = await loadQuickRateYearData(selectedCollection, requestedYear, userId);
      if (sequence !== loadSequence || !dialog.open || currentUser?.id !== userId) return;
      selectedYear = loaded.selectedYear;
      availableYears = loaded.years;
      songs = loaded.songs;
      albums = loaded.albums;
      canonicalRecordings = loaded.canonicalRecordings;
      importedEntries = loaded.importedEntries.map(entry => ({
        ...entry,
        artworkUrl: entry.artworkUrl || historicalCovers.get(Number(entry.id)) || ""
      }));
      overallProgressOverride = loaded.overallProgress;
      allSongs = mergeRowsById(allSongs, songs);
      allAlbums = mergeRowsById(allAlbums, albums);
      allCanonicalRecordings = mergeRowsById(allCanonicalRecordings, canonicalRecordings);
      allSongRatings = mergeQuickRateUserRatings(
        allSongRatings,
        loaded.ratings,
        loaded.importedEntries,
        userId
      );
      render(focus);
      const artistLookupNames = getArtistCreditLookupNames(yearEntries.map(entry => entry.song?.artist || entry.canonicalRecording?.artist || entry.artist));
      enrichQuickRateArtistIdentities(dialog, userId, identities => {
        if (sequence !== loadSequence || !dialog.open || currentUser?.id !== userId) return;
        const scrollTop = dialog.scrollTop;
        artistIdentities = identities;
        loadedArtistIdentities = identities;
        render();
        dialog.scrollTop = scrollTop;
      }, artistLookupNames);
    } catch (error) {
      if (sequence === loadSequence) status.textContent = "Couldn’t load tracks. Choose the year again to retry.";
    }
  }

  void loadHistoricalCoverAllowlist().then(covers => {
    if (!dialog.open || currentUser?.id !== userId) return;
    historicalCovers = covers;
    const scrollTop = dialog.scrollTop;
    render();
    dialog.scrollTop = scrollTop;
  }).catch(() => {});
  await loadSelectedQuickRateYear(selectedYear);
}

window.handleQuickRateClick = function (event, button) {
  event.preventDefault();
  event.stopImmediatePropagation();
  void document.getElementById("bomQuickRate")?.saveRating(button);
  return false;
};

window.handleQuickRateListen = function (event, button) {
  event.preventDefault();
  event.stopImmediatePropagation();
  let song = allSongs.find(candidate => Number(candidate.id) === Number(button.dataset.quickListen));
  if (!song && button.dataset.quickCanonicalListen) {
    const recording = allCanonicalRecordings.find(candidate => candidate.id === button.dataset.quickCanonicalListen);
    if (recording?.preferred_spotify_track_id) song = {
      id: `canonical:${recording.id}`,
      title: recording.title,
      artist: recording.artist,
      spotify_track_id: recording.preferred_spotify_track_id
    };
  }
  const album = song ? allAlbums.find(candidate => Number(candidate.id) === Number(song.album_id)) : null;
  const target = button.closest(".bom-v1-quick-row")?.querySelector("[data-quick-player]");
  void listenToQuickRateTrack({ song, album, target, button });
  return false;
};

async function saveAlbumRating(albumId, ratingValue = null) {

  if (!currentUser) {

    setMessage(globalSearchMessage, "You must be logged in first.");

    return;

  }

  const sessionSnapshot = capturePrivateSession();



  const input = document.getElementById(`album-rating-${albumId}`);

  if (!input && ratingValue === null) return;



  const rating = ratingValue === null ? parseFloat(input.value) : ratingValue;

  if (isNaN(rating) || rating < 0 || rating > 10) {

    setMessage(globalSearchMessage, "Album rating must be between 0 and 10.");

    return;

  }



  const { error } = await supabaseClient

    .from("ratings")

    .upsert(

      [{ user_id: sessionSnapshot.userId, album_id: Number(albumId), rating }],

      { onConflict: "user_id,album_id" }

    );



  if (error) {

    setMessage(globalSearchMessage, error.message);

    return;

  }

  if (!isPrivateSessionCurrent(sessionSnapshot)) return false;



  upsertLocalAlbumRating(albumId, rating);
  globalThis.window?.BOMAchievements?.activity();

  if (ratingValue === null) updateStageOneAlbumRatingUi(albumId);

  renderLibrary();

  renderRecommendations();

  setMessage(globalSearchMessage, "Album rating saved.");

  return true;

}

async function deleteAlbumRating(albumId) {
  if (!currentUser) {
    setMessage(globalSearchMessage, "You must be logged in first.");
    return;
  }
  const sessionSnapshot = capturePrivateSession();

  const { error } = await supabaseClient
    .from("ratings")
    .delete()
    .eq("user_id", sessionSnapshot.userId)
    .eq("album_id", Number(albumId));

  if (error) {
    setMessage(globalSearchMessage, error.message);
    return;
  }

  if (!isPrivateSessionCurrent(sessionSnapshot)) return false;

  removeLocalAlbumRating(albumId);
  globalThis.window?.BOMAchievements?.activity();
  updateStageOneAlbumRatingUi(albumId);
  renderLibrary();
  renderRecommendations();
  setMessage(globalSearchMessage, "Album rating deleted.");
}



async function saveTrackRating(songId, ratingValue = null) {

  if (!currentUser) {
    setMessage(
      globalSearchMessage,
      "You must be logged in first."
    );
    return;
  }
  const sessionSnapshot = capturePrivateSession();

  const input =
    document.getElementById(
      `track-rating-${songId}`
    ) ||
    document.getElementById(
      `song-rating-${songId}`
    );

  if (!input && ratingValue === null) return;

  const rating = ratingValue === null ? parseFloat(input.value) : ratingValue;

  if (
    isNaN(rating) ||
    rating < 0 ||
    rating > 10
  ) {
    setMessage(
      globalSearchMessage,
      "Track rating must be between 0 and 10."
    );
    return;
  }

  const selectedSong = allSongs.find(
    (song) =>
      Number(song.id) === Number(songId)
  );

  if (!selectedSong) {
    setMessage(
      globalSearchMessage,
      "BoM could not identify this track to save the rating."
    );
    return;
  }

  const ratingSongIds = getSongRatingOccurrenceIds(selectedSong.id);
  const canonicalSongId = getCanonicalSongId(selectedSong);
  const ratingRows = canonicalSongId
    ? [{ user_id: sessionSnapshot.userId, song_id: null, canonical_song_id: canonicalSongId, rating }]
    : ratingSongIds.map((ratingSongId) => ({
      user_id: sessionSnapshot.userId,
      song_id: ratingSongId,
      rating
    }));

  const { error } = await supabaseClient
    .from("song_ratings")
    .upsert(ratingRows, {
      onConflict: canonicalSongId ? "user_id,canonical_song_id" : "user_id,song_id"
    });

  if (error) {
    setMessage(
      globalSearchMessage,
      error.message
    );
    return;
  }

  if (!isPrivateSessionCurrent(sessionSnapshot)) return false;

  globalThis.window?.BOMAchievements?.activity();
  if (canonicalSongId) upsertLocalSongRating(null, rating, canonicalSongId);
  ratingSongIds.forEach((ratingSongId) => {
    if (!canonicalSongId) upsertLocalSongRating(ratingSongId, rating);
    updateTrackRowUi(ratingSongId);
  });

  /*
    Re-read this user's saved rows in the background so every
    route (album, song detail and charts) uses the same source.
  */
  void supabaseClient
    .from("song_ratings")
    .select("*")
    .eq("user_id", sessionSnapshot.userId)
    .then(({ data, error }) => {
      if (!error && Array.isArray(data) && isPrivateSessionCurrent(sessionSnapshot)) {
        const otherUsersRows =
          allSongRatings.filter(
            (row) =>
              row.user_id !== sessionSnapshot.userId
          );

        allSongRatings = [
          ...otherUsersRows,
          ...data
        ];
      }
    });

  /*
    Keep both possible selector IDs in sync. This prevents one
    song-detail route showing the old value after a successful save.
  */
  ratingSongIds.forEach((ratingSongId) => {
    updateStarSelector(`track-rating-${ratingSongId}`, rating);
    updateStarSelector(`song-rating-${ratingSongId}`, rating);
  });

  const currentDetailRating =
    selectedItemDetail?.querySelector(
      ".detail-meta-grid .detail-meta-value:last-child"
    );

  const selectedDetailSongId =
    selectedItem?.savedSongId ||
    selectedItem?.songId ||
    selectedItem?.id;

  const selectedDetailMatchesSong = selectedDetailSongId
    ? ratingSongIds.includes(Number(selectedDetailSongId))
    : false;

  if (
    selectedItem?.type === "song" &&
    selectedDetailMatchesSong &&
    currentDetailRating
  ) {
    currentDetailRating.textContent =
      `${rating}/10`;
  }

  renderLibrary();

  setMessage(
    globalSearchMessage,
    "Track rating saved."
  );

  return true;
}

async function saveCanonicalRecordingRating(canonicalSongId, rating) {
  if (!currentUser || !canonicalSongId || !Number.isFinite(Number(rating)) || rating < 0 || rating > 10) return false;
  const sessionSnapshot = capturePrivateSession();
  const { error } = await supabaseClient.from("song_ratings").upsert([{
    user_id: sessionSnapshot.userId,
    song_id: null,
    canonical_song_id: canonicalSongId,
    rating: Number(rating)
  }], { onConflict: "user_id,canonical_song_id" });
  if (error) {
    setMessage(globalSearchMessage, error.message);
    return false;
  }
  if (!isPrivateSessionCurrent(sessionSnapshot)) return false;
  upsertLocalSongRating(null, Number(rating), canonicalSongId);
  globalThis.window?.BOMAchievements?.activity();
  getSongRatingOccurrenceIdsForCanonical(canonicalSongId).forEach(updateTrackRowUi);
  renderLibrary();
  return true;
}

function getSongRatingOccurrenceIdsForCanonical(canonicalSongId) {
  return allSongs.filter(song => getCanonicalSongId(song) === canonicalSongId).map(song => Number(song.id));
}

async function deleteCanonicalRecordingRating(canonicalSongId) {
  if (!currentUser || !canonicalSongId) return false;
  const sessionSnapshot = capturePrivateSession();
  const occurrenceIds = getSongRatingOccurrenceIdsForCanonical(canonicalSongId);
  const { error } = await supabaseClient.from("song_ratings").delete()
    .eq("user_id", sessionSnapshot.userId).eq("canonical_song_id", canonicalSongId);
  if (error) return false;
  if (!isPrivateSessionCurrent(sessionSnapshot)) return false;
  if (occurrenceIds.length) {
    const legacy = await supabaseClient.from("song_ratings").delete()
      .eq("user_id", sessionSnapshot.userId).in("song_id", occurrenceIds);
    if (legacy.error) return false;
    if (!isPrivateSessionCurrent(sessionSnapshot)) return false;
  }
  removeLocalCanonicalRating(canonicalSongId);
  occurrenceIds.forEach(updateTrackRowUi);
  renderLibrary();
  return true;
}

async function deleteTrackRating(songId) {

  if (!currentUser) {

    setMessage(globalSearchMessage, "You must be logged in first.");

    return false;

  }

  const sessionSnapshot = capturePrivateSession();



  const selectedSong = allSongs.find(song => Number(song.id) === Number(songId));
  const canonicalSongId = getCanonicalSongId(selectedSong);
  const ratingSongIds = getSongRatingOccurrenceIds(songId);
  const query = supabaseClient

    .from("song_ratings")

    .delete()

    .eq("user_id", sessionSnapshot.userId);
  const { error } = canonicalSongId
    ? await query.eq("canonical_song_id", canonicalSongId)
    : await query.in("song_id", ratingSongIds);



  if (error) {

    setMessage(globalSearchMessage, error.message);

    return false;

  }

  if (!isPrivateSessionCurrent(sessionSnapshot)) return false;



  if (canonicalSongId) {
    const legacyDelete = await supabaseClient.from("song_ratings").delete()
      .eq("user_id", sessionSnapshot.userId).in("song_id", ratingSongIds);
    if (legacyDelete.error) {
      setMessage(globalSearchMessage, legacyDelete.error.message);
      return false;
    }
    if (!isPrivateSessionCurrent(sessionSnapshot)) return false;
    removeLocalCanonicalRating(canonicalSongId);
  }
  ratingSongIds.forEach((ratingSongId) => {
    if (!canonicalSongId) removeLocalSongRating(ratingSongId);
    updateTrackRowUi(ratingSongId);
  });

  renderLibrary();

  setMessage(globalSearchMessage, "Track rating deleted.");

  return true;

}


/* PASTE NEW FUNCTION HERE */

window.handleStarOptionClick = async function (event, button) {

  lastTrackRatingInteractionAt = Date.now();

  event.preventDefault();

  event.stopPropagation();

  event.stopImmediatePropagation();

  const targetId = button.dataset.targetInput;

  const rating = Number(button.dataset.rating);

  updateStarSelector(targetId, rating);

  if (
    targetId.startsWith("track-rating-") ||
    targetId.startsWith("song-rating-")
  ) {

    const songId = targetId
      .replace("track-rating-", "")
      .replace("song-rating-", "");

    await saveTrackRating(songId);

    return false;

  }

  if (targetId.startsWith("album-rating-")) {

    const albumId = targetId.replace("album-rating-", "");

    await saveAlbumRating(albumId);

    return false;

  }

  return false;

};

/* YOUR EXISTING EVENT LISTENER */



function getAlbumRatingCount(albumId) {
  if (isAdmin) return adminAlbumRatingCountsById.get(Number(albumId)) || 0;
  return 0;

}



function getSongRatingCount(songId) {
  if (isAdmin) return adminSongRatingCountsById.get(Number(songId)) || 0;
  return 0;

}



function renderAdminTrackListingRow(song, fallbackArtist = "", position = "") {
  return `<div class="admin-track-listing-row" data-admin-track-row data-song-id="${song?.id || ""}">
    <input class="admin-track-listing-position" data-admin-track-position type="number" min="1" value="${escapeHtml(song?.track_position || position || "")}" aria-label="Track position">
    <input data-admin-track-title value="${escapeHtml(song?.title || "")}" placeholder="Track title" aria-label="Track title">
    <input data-admin-track-artist value="${escapeHtml(song?.artist || fallbackArtist)}" placeholder="Track artist" aria-label="Track artist">
    <button type="button" class="admin-track-listing-remove danger-btn">Remove</button>
  </div>`;
}

function renderAdminTrackListingEditor() {
  const album = allAlbums.find((item) => Number(item.id) === Number(adminEditingTrackAlbumId));
  if (!album) return "";
  const tracks = allSongs
    .filter((song) => Number(song.album_id) === Number(album.id))
    .sort((a, b) => Number(a.track_position || 9999) - Number(b.track_position || 9999) || Number(a.id) - Number(b.id));
  return `<div class="admin-panel admin-track-listing-editor" data-admin-track-listing-editor data-album-id="${album.id}">
    <div class="admin-track-listing-header">
      <div><h3>Edit track listing</h3><p class="small">${escapeHtml(album.artist)} — ${escapeHtml(album.title)}</p></div>
      <button type="button" class="admin-track-listing-cancel secondary-btn">Cancel</button>
    </div>
    <div class="admin-track-listing-labels" aria-hidden="true"><span>#</span><span>Title</span><span>Artist</span><span></span></div>
    <div data-admin-track-rows>${tracks.map((song) => renderAdminTrackListingRow(song, album.artist)).join("")}</div>
    <div class="admin-track-listing-actions">
      <button type="button" class="admin-track-listing-add secondary-btn">Add track</button>
      <button type="button" class="admin-track-listing-save">Save complete listing</button>
    </div>
    <p class="small">Removing a track detaches it from this album without deleting its ratings or external identity.</p>
  </div>`;
}

async function saveAdminTrackListing(editor) {
  if (!isAdmin || !editor) return;
  const albumId = Number(editor.dataset.albumId || 0);
  const tracks = [...editor.querySelectorAll("[data-admin-track-row]")].map((row) => ({
    id: row.dataset.songId ? Number(row.dataset.songId) : null,
    position: Number(row.querySelector("[data-admin-track-position]")?.value || 0),
    title: normaliseText(row.querySelector("[data-admin-track-title]")?.value || ""),
    artist: normaliseText(row.querySelector("[data-admin-track-artist]")?.value || "")
  }));
  if (tracks.some((track) => !track.position || !track.title || !track.artist)) {
    setMessage(adminMessage, "Every track needs a positive position, title and artist.");
    return;
  }
  const { error } = await supabaseClient.rpc("admin_update_album_track_listing", {
    p_album_id: albumId,
    p_tracks: tracks
  });
  if (error) {
    setMessage(adminMessage, error.message);
    return;
  }
  adminEditingTrackAlbumId = null;
  setMessage(adminMessage, "Track listing updated.");
  await refreshAdminDashboard();
}

function buildMissingArtistArtworkRows(identities, heroes, songs, albums, ukRows) {
  const heroMbids = new Set(heroes.map(row => row.musicbrainz_artist_id).filter(Boolean));
  const heroKeys = new Set(heroes.map(row => normaliseCompare(row.artist_key || row.artist_name)).filter(Boolean));
  const albumsById = new Map(albums.map(album => [Number(album.id), album]));
  const seen = new Set();
  return identities.flatMap(identity => {
    const mbid = identity.musicbrainz_artist_id;
    const artist = normaliseText(identity.artist_name);
    const key = normaliseCompare(artist);
    if (!mbid || !artist || seen.has(mbid) || heroMbids.has(mbid) || heroKeys.has(key)) return [];
    seen.add(mbid);
    const bomTracks = songs.filter(song => normaliseCompare(song.artist) === key);
    const numberOnes = ukRows.filter(row => row.collection_key === "uk-number-ones" && normaliseCompare(row.artist) === key);
    const releaseArtwork = numberOnes.filter(row => {
      const song = songs.find(item => Number(item.id) === Number(row.song_id));
      return Boolean(song && getAlbumArtworkUrl(albumsById.get(Number(song.album_id)) || {}));
    }).length;
    return [{ artist, mbid, bomCount: bomTracks.length, ukCount: numberOnes.length, releaseArtwork }];
  }).sort((a, b) => b.ukCount - a.ukCount || b.bomCount - a.bomCount || a.artist.localeCompare(b.artist));
}

async function loadMissingArtistArtwork() {
  if (!isAdmin) return;
  try {
    const [identities, heroes, ukRows] = await Promise.all([
      supabaseClient.from("artist_catalog").select("artist_name,musicbrainz_artist_id").not("musicbrainz_artist_id", "is", null),
      supabaseClient.from("artist_hero_overrides").select("artist_key,artist_name,musicbrainz_artist_id"),
      fetchQuickRateRows("quick_rate_collection_tracks", "id,collection_key,artist,song_id")
    ]);
    const error = identities.error || heroes.error;
    if (error) throw error;
    missingArtistArtworkRows = buildMissingArtistArtworkRows(identities.data || [], heroes.data || [], allSongs, allAlbums, ukRows);
    renderAdminDashboard();
  } catch (error) { setMessage(adminMessage, error?.message || "Missing artwork could not be loaded."); }
}

function renderMissingArtistArtwork() {
  if (!missingArtistArtworkRows) return "";
  const query = normaliseCompare(adminSearchInput?.value || "");
  const rows = missingArtistArtworkRows.filter(row =>
    (missingArtistArtworkFilter === "all" || row.ukCount > 0) && (!query || normaliseCompare(row.artist).includes(query))
  );
  return `<div class="admin-panel" data-missing-artist-artwork><h3>Missing Artist Artwork</h3>
    <p class="small">Trusted artist identities without an applicable hero, ordered by UK No.1 impact then wider BOM impact.</p>
    <div class="admin-actions"><button data-missing-art-filter="all" aria-pressed="${missingArtistArtworkFilter === "all"}">All</button><button data-missing-art-filter="uk" aria-pressed="${missingArtistArtworkFilter === "uk"}">UK No.1s</button></div>
    <div class="admin-list">${rows.length ? rows.map(row => `<div class="admin-row" data-missing-artist-mbid="${escapeHtml(row.mbid)}"><div class="admin-song-icon">♪</div><div class="admin-main"><div class="admin-title">${escapeHtml(row.artist)}</div><div class="admin-meta">${row.bomCount} BOM track${row.bomCount === 1 ? "" : "s"} · ${row.ukCount} UK No.1 track${row.ukCount === 1 ? "" : "s"}${row.ukCount ? ` · ${row.releaseArtwork}/${row.ukCount} with release artwork` : ""}</div></div><div class="admin-actions"><button data-add-missing-artist-image data-artist="${escapeHtml(row.artist)}" data-mbid="${escapeHtml(row.mbid)}">Add image</button></div></div>`).join("") : `<p class="small">No matching missing artist artwork.</p>`}</div></div>`;
}

function renderAdminDashboard() {

  if (!adminDashboard) return;

  if (!currentUser) {

    adminDashboard.innerHTML = `<p class="small">Log in to use admin tools.</p>`;

    return;

  }

  if (!isAdmin) {

    adminDashboard.innerHTML = `<p class="small">Admin tools are only available to admin users.</p>`;

    return;

  }

  const query = normaliseCompare(adminSearchInput?.value || "");

  const matchingAlbums = query
    ? allAlbums
        .filter((album) => normaliseCompare(`${album.title} ${album.artist}`).includes(query))
        .slice(0, 24)
    : [];

  const matchingSongs = query
    ? allSongs
        .filter((song) => {
          const albumName = song.album_id ? getAlbumNameById(song.album_id) : "";
          return normaliseCompare(`${song.title} ${song.artist} ${albumName}`).includes(query);
        })
        .slice(0, 24)
    : [];

  adminDashboard.innerHTML = `
  
  <div class="admin-panel">
  <h3>Members</h3>

  <div class="admin-summary-grid">
    <div class="admin-stat-card">
      <div class="admin-stat-number" id="adminTotalUsers">0</div>
      <div>Total users</div>
    </div>
  </div>

  <div class="admin-stat-card" style="margin-top: 16px; max-width: 520px;">
    <h4>Latest members</h4>
    <div id="latestMembers">
      <p class="small">Loading members...</p>
    </div>
  </div>
</div>

    <div class="admin-summary-grid">

      <div class="admin-stat-card"><div class="admin-stat-number">${allAlbums.length}</div><div>Albums</div></div>

      <div class="admin-stat-card"><div class="admin-stat-number">${allSongs.length}</div><div>Songs</div></div>

      <div class="admin-stat-card"><div class="admin-stat-number">${[...adminAlbumRatingCountsById.values()].reduce((sum, count) => sum + count, 0)}</div><div>Album ratings</div></div>

      <div class="admin-stat-card"><div class="admin-stat-number">${[...adminSongRatingCountsById.values()].reduce((sum, count) => sum + count, 0)}</div><div>Track ratings</div></div>

    </div>

    ${renderMissingArtistArtwork()}

    ${renderAdminTrackListingEditor()}

    <div class="admin-panel">

      <h3>Albums</h3>

      <p class="small">Fix album artwork, open an album, or remove a bad album entry.</p>

      <div class="admin-list">

        ${matchingAlbums.length ? matchingAlbums.map((album) => `

          <div class="admin-row" data-admin-album-id="${album.id}">

            <div class="admin-cover-wrap">${getAlbumCoverMarkup(getAlbumArtworkUrl(album), `${album.title} cover`)}</div>

            <div class="admin-main">
 
              <div class="admin-title">${escapeHtml(album.title)}</div>

              <div class="admin-meta">${escapeHtml(album.artist || "Unknown artist")}</div>

              <div class="admin-meta">${getAlbumRatingCount(album.id)} album rating${getAlbumRatingCount(album.id) === 1 ? "" : "s"}</div>

            </div>

            <div class="admin-actions">

              <button class="admin-open-album-btn" data-album-id="${album.id}">Open</button>

              <button class="admin-edit-track-listing-btn secondary-btn" data-album-id="${album.id}">Edit track listing</button>

              <button class="admin-edit-title-btn secondary-btn" data-album-id="${album.id}">Edit title</button>

              <button class="admin-edit-release-date-btn secondary-btn" data-album-id="${album.id}">Edit release date</button>

              <button class="admin-edit-cover-btn" data-album-id="${album.id}">Edit cover</button>

              <button class="admin-delete-album-btn danger-btn" data-album-id="${album.id}">Delete</button>

            </div>

          </div>

        `).join("") : `<p class="small">${query ? "No albums found." : "Search to find an album."}</p>`}

      </div>

    </div>

    <div class="admin-panel">

      <h3>Songs / tracks</h3>

      <p class="small">Delete bad duplicate tracks or open the linked album.</p>

      <div class="admin-list">

        ${matchingSongs.length ? matchingSongs.map((song) => `

          <div class="admin-row" data-admin-song-id="${song.id}">

            <div class="admin-song-icon">♪</div>

            <div class="admin-main">

              <div class="admin-title">${escapeHtml(song.title)}</div>

              <div class="admin-meta">${escapeHtml(song.artist || "Unknown artist")}${song.album_id ? ` · ${escapeHtml(getAlbumNameById(song.album_id))}` : ""}</div>

              <div class="admin-meta">${getSongRatingCount(song.id)} track rating${getSongRatingCount(song.id) === 1 ? "" : "s"}${song.track_position ? ` · Position ${song.track_position}` : ""}</div>

            </div>

            <div class="admin-actions">

              ${song.album_id ? `<button class="admin-open-album-btn" data-album-id="${song.album_id}">Open album</button>` : ""}

              <button class="admin-edit-song-btn secondary-btn" data-song-id="${song.id}">Edit track</button>

              <button class="admin-delete-song-btn danger-btn" data-song-id="${song.id}">Delete</button>

            </div>

          </div>

        `).join("") : `<p class="small">${query ? "No songs found." : "Search to find a song or track."}</p>`}

      </div>

    </div>

  `;

loadAdminStats();
if (window.BOM_DISABLE_OPTIONAL_EDGE_ADMIN_TOOLS !== true) {
  window.BOMEarlyAccess?.loadAdmin(supabaseClient);
}
}

async function loadAdminStats() {
  if (!currentUser || !isAdmin) return;
  const sessionSnapshot = capturePrivateSession();
  const totalUsers = document.getElementById("adminTotalUsers");
  const totalRatings = document.getElementById("adminTotalRatings");
  const totalAlbums = document.getElementById("adminTotalAlbums");
  const totalSongs = document.getElementById("adminTotalSongs");
  const latestMembers = document.getElementById("latestMembers");

  if (!latestMembers) return;

  latestMembers.innerHTML = `<p class="small">Loading members...</p>`;

  const { data: members, error: membersError } = await supabaseClient
    .from("profiles")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(10);

  if (!isPrivateSessionCurrent(sessionSnapshot) || !isAdmin) return;

  if (membersError) {
    latestMembers.innerHTML = `<p class="small">Could not load members: ${escapeHtml(membersError.message)}</p>`;
  } else {
    latestMembers.innerHTML = (members || []).length
      ? members.map((member) => `
          <div class="member-row">
            <strong>#${member.member_number || "-"}</strong>
            &nbsp;
            <strong>@${escapeHtml(member.handle || "unknown")}</strong>
            &nbsp;
            <span>${member.birth_year || ""}</span>
          </div>
        `).join("")
      : `<p class="small">No members yet.</p>`;
  }

  const { count: userCount } = await supabaseClient
    .from("profiles")
    .select("*", { count: "exact", head: true });

  const { count: albumRatingCount } = await supabaseClient
    .from("ratings")
    .select("*", { count: "exact", head: true });

  const { count: songRatingCount } = await supabaseClient
    .from("song_ratings")
    .select("*", { count: "exact", head: true });

  const { count: albumCount } = await supabaseClient
    .from("albums")
    .select("*", { count: "exact", head: true });

  const { count: songCount } = await supabaseClient
    .from("songs")
    .select("*", { count: "exact", head: true });

  if (!isPrivateSessionCurrent(sessionSnapshot) || !isAdmin) return;

  if (totalUsers) totalUsers.textContent = userCount || 0;
  if (totalRatings) totalRatings.textContent = (albumRatingCount || 0) + (songRatingCount || 0);
  if (totalAlbums) totalAlbums.textContent = albumCount || 0;
  if (totalSongs) totalSongs.textContent = songCount || 0;
}

async function refreshAdminDashboard() {

  await loadLibrary();

  renderLibrary();

  renderRecommendations();

  renderAdminDashboard();

}



async function adminOpenAlbum(albumId) {

  const album = allAlbums.find((row) => Number(row.id) === Number(albumId));

  if (!album) return;

  selectedItem = {

    type: "album",

    title: album.title,

    artist: album.artist,

    externalId: album.external_id || "",

    releaseDate: album.original_release_date || album.release_date || "",

    coverUrl: getAlbumArtworkUrl(album),

    savedAlbumId: album.id

  };

  showOnlySection("detailSection");

  await renderSelectedItem();

}



async function adminEditAlbumCover(albumId) {

  if (!isAdmin) return;

  const album = allAlbums.find((row) => Number(row.id) === Number(albumId));

  if (!album) return;

  const currentUrl = album.cover_art_url || "";

  const newUrl = prompt(`Paste a new cover image URL for ${album.title}:`, currentUrl);

  if (newUrl === null) return;

  const cleanUrl = normaliseText(newUrl);

  const { error } = await supabaseClient

    .from("albums")

    .update({ cover_art_url: cleanUrl || null })

    .eq("id", Number(albumId));

  if (error) {

    setMessage(adminMessage, error.message);

    return;

  }

  setMessage(adminMessage, "Album cover updated.");

  await refreshAdminDashboard();

  if (selectedItem?.savedAlbumId && Number(selectedItem.savedAlbumId) === Number(albumId)) {

    await renderSelectedItem();

  }

}



async function adminDeleteSong(songId) {
  if (!isAdmin) return;

  const confirmDelete = confirm("Delete this track from the album?");
  if (!confirmDelete) return;

  const { data: song, error: findError } = await supabaseClient
    .from("songs")
    .select("id, title, album_id")
    .eq("id", Number(songId))
    .single();

  if (findError || !song) {
    alert("Could not find this track.");
    return;
  }

  const { error } = await supabaseClient
    .from("songs")
    .delete()
    .eq("id", Number(songId));

  if (error) {
    alert("Could not delete track: " + error.message);
    return;
  }

  alert(`Deleted track: ${song.title}`);

  await loadLibrary();
  await refreshAdminDashboard();

  if (selectedItem?.savedAlbumId && Number(selectedItem.savedAlbumId) === Number(song.album_id)) {
    await renderSelectedItem();
  }
}



async function adminDeleteAlbum(albumId) {

  if (!isAdmin) return;

  const album = allAlbums.find((row) => Number(row.id) === Number(albumId));

  if (!album) return;

  const linkedSongs = allSongs.filter((song) => Number(song.album_id) === Number(albumId));

  if (!confirm(`Delete album: ${album.title}? This also removes ${linkedSongs.length} linked tracks and related ratings.`)) return;

  for (const song of linkedSongs) {

    await supabaseClient.from("song_ratings").delete().eq("song_id", Number(song.id));

  }

  await supabaseClient.from("songs").delete().eq("album_id", Number(albumId));

  await supabaseClient.from("ratings").delete().eq("album_id", Number(albumId));

  const { error } = await supabaseClient.from("albums").delete().eq("id", Number(albumId));

  if (error) {

    setMessage(adminMessage, error.message);

    return;

  }

  setMessage(adminMessage, "Album deleted.");

  if (selectedItem?.savedAlbumId && Number(selectedItem.savedAlbumId) === Number(albumId)) {

    selectedItem = null;

  }

  await refreshAdminDashboard();

  await renderSelectedItem();

}


if (signupBtn) signupBtn.addEventListener("click", signUp);

if (loginBtn) loginBtn.addEventListener("click", logIn);

if (logoutBtn) logoutBtn.addEventListener("click", logOut);

if (forgotPasswordBtn) forgotPasswordBtn.addEventListener("click", resetPassword);

if (globalSearchBtn) {
  globalSearchBtn.addEventListener("click", () => runGlobalSearch(false));
}

if (globalSearchInput) {

  globalSearchInput.addEventListener("input", () => {

    clearTimeout(searchDebounceTimer);

    searchDebounceTimer = setTimeout(() => {

      runGlobalSearch(false);

    }, 350);

  });

  globalSearchInput.addEventListener("keydown", (event) => {

    if (event.key === "Enter") {

      event.preventDefault();

      clearTimeout(searchDebounceTimer);

      runGlobalSearch(false);

    }

  });

}





if (albumsList) {
  albumsList.addEventListener("click", async function(event) {

    const card = event.target.closest("[data-library-type='album']");
    if (!card) return;

    const albumId = Number(card.dataset.albumId);
    const album = allAlbums.find((row) => Number(row.id) === albumId);

    if (!album) return;

    selectedItem = {
      type: "album",
      title: album.title,
      artist: album.artist,
      externalId: album.external_id || "",
      releaseDate: album.original_release_date || album.release_date || "",
      coverUrl: album.cover_art_url || "",
      savedAlbumId: album.id
    };

    triggerSelectedArtistEasterEgg(selectedItem);
    showOnlySection("detailSection");
    await renderSelectedItem();

  });
}



songsList?.addEventListener("click", async (event) => {

  const card = event.target.closest("[data-library-type='song']");

  if (!card) return;



  const songId = Number(card.dataset.songId);

  const song = allSongs.find((row) => Number(row.id) === songId);

  if (!song) return;



  await openSongDetail(song, card);

});



if (refreshLibraryBtn) {

  refreshLibraryBtn.addEventListener("click", async () => {

    await loadLibrary();

    renderLibrary();

    renderRecommendations();

    renderAdminDashboard();

    await renderSelectedItem();

    renderAdminDashboard();

  });

}



if (adminRefreshBtn) {

  adminRefreshBtn.addEventListener("click", refreshAdminDashboard);

}

if (missingArtistArtworkBtn) {
  missingArtistArtworkBtn.addEventListener("click", loadMissingArtistArtwork);
}



if (adminSearchInput) {

  adminSearchInput.addEventListener("input", renderAdminDashboard);

}



if (adminDashboard) {

  adminDashboard.addEventListener("click", async (event) => {

    const missingFilter = event.target.closest("[data-missing-art-filter]");
    if (missingFilter) {
      missingArtistArtworkFilter = missingFilter.dataset.missingArtFilter;
      renderAdminDashboard();
      return;
    }

    const addMissingArtistImage = event.target.closest("[data-add-missing-artist-image]");
    if (addMissingArtistImage) {
      await window.openArtistPage(addMissingArtistImage.dataset.artist, addMissingArtistImage.dataset.mbid, true);
      return;
    }

    const editTrackListingButton = event.target.closest(".admin-edit-track-listing-btn");

    if (editTrackListingButton) {

      adminEditingTrackAlbumId = Number(editTrackListingButton.dataset.albumId);

      renderAdminDashboard();

      adminDashboard.querySelector("[data-admin-track-listing-editor]")?.scrollIntoView({ behavior: "smooth", block: "start" });

      return;

    }

    const trackListingEditor = event.target.closest("[data-admin-track-listing-editor]");

    if (trackListingEditor && event.target.closest(".admin-track-listing-add")) {

      const album = allAlbums.find((item) => Number(item.id) === Number(trackListingEditor.dataset.albumId));

      const rows = trackListingEditor.querySelector("[data-admin-track-rows]");

      const nextPosition = Math.max(0, ...[...rows.querySelectorAll("[data-admin-track-position]")].map((input) => Number(input.value || 0))) + 1;

      rows.insertAdjacentHTML("beforeend", renderAdminTrackListingRow(null, album?.artist || "", nextPosition));

      return;

    }

    if (trackListingEditor && event.target.closest(".admin-track-listing-remove")) {

      event.target.closest("[data-admin-track-row]")?.remove();

      return;

    }

    if (trackListingEditor && event.target.closest(".admin-track-listing-cancel")) {

      adminEditingTrackAlbumId = null;

      renderAdminDashboard();

      return;

    }

    if (trackListingEditor && event.target.closest(".admin-track-listing-save")) {

      await saveAdminTrackListing(trackListingEditor);

      return;

    }

    const openAlbumButton = event.target.closest(".admin-open-album-btn");

    if (openAlbumButton) {

      await adminOpenAlbum(openAlbumButton.dataset.albumId);

      return;

    }

    const editTitleButton = event.target.closest(".admin-edit-title-btn, .admin-selected-edit-title-btn");

    if (editTitleButton) {

      const album = allAlbums.find((item) => Number(item.id) === Number(editTitleButton.dataset.albumId));

      await window.BOMAdminCatalogue?.editAlbumTitle(album);

      return;

    }

    const editCoverButton = event.target.closest(".admin-edit-cover-btn");

    const editReleaseDateButton = event.target.closest(".admin-edit-release-date-btn");

    if (editReleaseDateButton) {

      const album = allAlbums.find((item) => Number(item.id) === Number(editReleaseDateButton.dataset.albumId));

      await window.BOMAdminCatalogue?.editAlbumDate(album);

      return;

    }

    if (editCoverButton) {

      await adminEditAlbumCover(editCoverButton.dataset.albumId);

      return;

    }

    const editSongButton = event.target.closest(".admin-edit-song-btn");

    if (editSongButton) {

      await adminEditSong(editSongButton.dataset.songId);

      return;

    }

    const deleteSongButton = event.target.closest(".admin-delete-song-btn");

    if (deleteSongButton) {

      await adminDeleteSong(deleteSongButton.dataset.songId);

      return;

    }

    const deleteAlbumButton = event.target.closest(".admin-delete-album-btn");

    if (deleteAlbumButton) {

      await adminDeleteAlbum(deleteAlbumButton.dataset.albumId);

    }

  });

}



topNavButtons.forEach((button) => {

  button.addEventListener("click", () => {

    showOnlySection(button.dataset.target);

  });

});

loadChartsBtn?.addEventListener("click", loadCharts);

document.querySelector(".nav-left")?.addEventListener("click", () => {
  showOnlySection("searchSection");
  requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
});

selectedItemDetail?.addEventListener("click", async (event) => {

  const editTitleButton = event.target.closest(".admin-selected-edit-title-btn");

  if (editTitleButton) {
    event.preventDefault();
    event.stopPropagation();
    const album = allAlbums.find((item) => Number(item.id) === Number(editTitleButton.dataset.albumId));
    await window.BOMAdminCatalogue?.editAlbumTitle(album);
    return;
  }

  const ratingClick = event.target.closest(
    ".star, .rating-star, .star-selector, .track-rating, .album-rating, .star-rating-button"
  );

  if (ratingClick) {
    event.stopPropagation();
  }

  const backButton = event.target.closest("[data-back-to-previous]");

  if (backButton) {
    event.preventDefault();
    event.stopPropagation();

    if (window.history.length > 1) {
      window.history.back();
    } else {
      showOnlySection(previousSectionId || "searchSection");
    }

    return;
  }

  const deleteTrackButton = event.target.closest(".admin-delete-track-btn");

  if (deleteTrackButton) {
    event.preventDefault();
    event.stopPropagation();
    await adminDeleteSong(deleteTrackButton.dataset.songId);
    return;
  }
});



if (globalSearchResults) {

  globalSearchResults.addEventListener("click", async (event) => {
	  
	  const tabButton = event.target.closest(".search-tab");

if (tabButton) {
  const filter = tabButton.dataset.searchFilter;

  globalSearchResults.querySelectorAll(".search-tab").forEach((button) => {
    button.classList.toggle("active-search-tab", button === tabButton);
  });

  const memberAlbums = globalSearchResults.querySelector("[data-member-album-results]");
  memberAlbums?.classList.toggle("hidden", filter !== "all" && filter !== "albums");

  globalSearchResults.querySelectorAll("[data-result-group]").forEach((item) => {
    if (memberAlbums?.contains(item)) return;
    item.classList.toggle(
      "hidden",
      filter !== "all" && item.dataset.resultGroup !== filter
    );
  });

  globalSearchResults.querySelectorAll(".section-divider[data-group]").forEach((heading) => {
    heading.classList.toggle(
      "hidden",
      filter !== "all" && heading.dataset.group !== filter
    );
  });

  globalSearchResults.querySelectorAll(".show-more-row").forEach((row) => {
    if (memberAlbums?.contains(row)) return;
    row.classList.toggle("hidden", filter !== "all");
  });

  return;
}

    if (event.target.closest("[data-load-more-albums]")) {
      await loadMoreMemberAlbums();
      return;
    }

    const moreButton = event.target.closest(".show-more-results-btn");

    if (moreButton) {

      const group = moreButton.dataset.group;

      if (!group) return;



      const hiddenItems = Array.from(

        globalSearchResults.querySelectorAll(`.extra-result[data-result-group="${group}"].hidden`)

      );



      hiddenItems.slice(0, 10).forEach((item) => item.classList.remove("hidden"));



      const remainingHidden = globalSearchResults.querySelectorAll(`.extra-result[data-result-group="${group}"].hidden`).length;

      const matchingButtons = globalSearchResults.querySelectorAll(`.show-more-results-btn[data-group="${group}"]`);



      matchingButtons.forEach((button) => {

        if (!button.classList.contains("section-divider")) {

          if (remainingHidden === 0) {

            button.closest(".show-more-row")?.classList.add("hidden");

          } else {

            button.textContent = `Show more ${group} (${remainingHidden} more)`;

          }

        } else {

          const moreText = button.querySelector(".result-heading-more");

          if (moreText) {

            moreText.textContent = remainingHidden === 0 ? "— all shown" : "— tap for more";

          }

        }

      });



      return;

    }



    const button = event.target.closest(".select-result-btn");

    if (!button) return;
    event.preventDefault();
    event.stopPropagation();



    const groupedResults = JSON.parse(globalSearchResults.dataset.results || "{}");

    const group = button.dataset.group;

    const index = Number(button.dataset.index);

    if (!groupedResults[group] || !groupedResults[group][index]) return;



    selectedItem = groupedResults[group][index];
    if (group === "albums" && isCurrentMemberAlbumSearch(memberAlbumSearch)) {
      const state = memberAlbumSearch;
      state.scrollY = window.scrollY;
      state.openedIndex = index;
      window.history.replaceState({ ...window.history.state, bomStageOneRoute: "search",
        query: state.query, bomMemberAlbumSearch: state.generation }, "", window.location.href);
      window.history.pushState({}, "", window.location.href);
      updateRealShareLinkState(selectedItem);
    }
    triggerSelectedArtistEasterEgg(selectedItem);



    showOnlySection("detailSection");
    scrollSelectedDetailToTop();



    if (typeof renderLoadingSkeleton === "function") {

      renderLoadingSkeleton(selectedItemDetail, "detail");

    }



    try {
      const renderPromise = renderSelectedItem();
      selectedItemDetail.querySelector("h1")?.focus({ preventScroll: true });
      scrollSelectedDetailToTop();
      await renderPromise;

    } catch (error) {

      console.error("Open selected failed");

      console.error("selectedItem =", selectedItem);

      console.error("error =", error);

      console.error("error message =", error?.message);

      console.error("error stack =", error?.stack);



      if (selectedItemDetail) {

        selectedItemDetail.innerHTML = `

          <p class="small">Could not open selection.</p>

          <p class="small">Type: ${selectedItem?.type || "unknown"}</p>

          <p class="small">Title: ${selectedItem?.title || "unknown"}</p>

          <p class="small">Artist: ${selectedItem?.artist || "unknown"}</p>

        `;

      }

    }

  });

}

document.addEventListener("click", async function (event) {
  const starButton = event.target.closest(".star-option");

  if (!starButton) return;

  event.preventDefault();
  event.stopPropagation();
  event.stopImmediatePropagation();

  await window.handleStarOptionClick(event, starButton);

  return false;
}, true);

/*
  Capture provider and external-track actions before the main
  selected-item navigation listener sees them. This is especially
  important in iOS Safari/Textastic preview where a synthetic
  second click can land on the surrounding album card.
*/
document.addEventListener(
  "pointerdown",
  (event) => {
    if (
      event.target.closest(
        "[data-music-provider-panel='true']"
      ) ||
      event.target.closest(
        "[data-spotify-track-action='external']"
      )
    ) {
      lastMusicProviderInteractionAt =
        Date.now();

      event.stopPropagation();
    }
  },
  true
);

document.addEventListener("click", async (event) => {
  const chartCard = event.target.closest(".chart-card");
  if (!chartCard) return;

  event.preventDefault();

  const itemType = chartCard.dataset.chartType;
  const itemId = Number(chartCard.dataset.chartId);

  if (itemType === "album") {
    const album = allAlbums.find((row) => Number(row.id) === itemId);
    if (!album) return;

    selectedItem = {
      type: "album",
      title: album.title,
      artist: album.artist,
      externalId: album.external_id || "",
      releaseDate: album.original_release_date || album.release_date || "",
      coverUrl: getAlbumArtworkUrl(album),
      savedAlbumId: album.id
    };
  }

  if (itemType === "song") {
    const song = allSongs.find((row) => Number(row.id) === itemId);
    if (!song) return;

    selectedItem = {
      type: "song",
      title: song.title,
      artist: song.artist,
      externalId: song.external_id || "",
      savedSongId: song.id
    };
  }

  showOnlySection("detailSection");
  await renderSelectedItem();
});

function bindCardClicks(container) {
  if (!container) return;

  container.addEventListener("click", async (event) => {
if (
  event.target.closest(".star-option") ||
  event.target.closest(".delete-track-rating-btn") ||
  event.target.closest(".admin-edit-track-btn") ||
  event.target.closest(".admin-delete-track-btn")
) {
  return;
}

    const musicProviderButton =
      event.target.closest(
        ".music-provider-play-btn"
      );

    if (musicProviderButton) {
      lastMusicProviderInteractionAt = Date.now();

      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();

      const providerAction = musicProviderButton.dataset.musicService === "apple"
        ? openWithAppleMusic
        : musicProviderButton.dataset.musicService === "amazon"
          ? openWithAmazonMusic
          : openWithMusicProvider;

      await providerAction({
        type:
          musicProviderButton.dataset
            .providerType || "song",
        title:
          musicProviderButton.dataset
            .providerTitle || "",
        artist:
          musicProviderButton.dataset
            .providerArtist || "",
        album:
          musicProviderButton.dataset
            .providerAlbum || "",
        button: musicProviderButton,
        playerTarget:
          musicProviderButton.dataset
            .playerTarget || ""
      });

      return;
    }

    const spotifyExternalLink =
      event.target.closest(
        ".spotify-open-externally-btn"
      );

    if (spotifyExternalLink) {
      lastMusicProviderInteractionAt = Date.now();

      event.stopPropagation();
      event.stopImmediatePropagation();

      return;
    }

    const providerPanel =
      event.target.closest(
        "[data-music-provider-panel='true']"
      );

    if (providerPanel) {
      lastMusicProviderInteractionAt = Date.now();

      /*
        Controls inside this panel must never be interpreted as
        clicks on the surrounding BoM album card.
      */
      event.stopPropagation();
      event.stopImmediatePropagation();

      return;
    }

    const libraryAlbumCard = event.target.closest('[data-library-type="album"][data-album-id]');

    if (
      libraryAlbumCard &&
      (
        Date.now() - lastTrackRatingInteractionAt < 1200 ||
        Date.now() - lastMusicProviderInteractionAt < 1500
      )
    ) {
      event.preventDefault();
      event.stopPropagation();
      console.log("Ignored album ghost click after track rating");
      return;
    }

    if (libraryAlbumCard) {
      event.preventDefault();
      event.stopPropagation();

      const albumId = Number(libraryAlbumCard.dataset.albumId);
      const album = allAlbums.find((row) => Number(row.id) === albumId);

      if (!album) return;

      selectedItem = {
        type: "album",
        title: album.title,
        artist: album.artist,
        externalId: album.external_id || "",
        releaseDate: album.original_release_date || album.release_date || "",
        coverUrl: getAlbumArtworkUrl(album),
        savedAlbumId: album.id,
        albumId: album.id
      };

      triggerSelectedArtistEasterEgg(selectedItem);
      showOnlySection("detailSection");
      scrollSelectedDetailToTop();
      await renderSelectedItem();
      return;
    }

    if (event.target.closest("[data-bom-exclude-remote-album]")) return;

    const artistAlbumCard = event.target.closest("[data-artist-album-index]");

    if (
      artistAlbumCard &&
      (
        Date.now() - lastTrackRatingInteractionAt < 1200 ||
        Date.now() - lastMusicProviderInteractionAt < 1500
      )
    ) {
      event.preventDefault();
      event.stopPropagation();
      console.log("Ignored artist-album ghost click after track rating");
      return;
    }

    if (artistAlbumCard && selectedItemDetail.dataset.artistAlbums) {
      event.preventDefault();
      event.stopPropagation();

      const index = Number(artistAlbumCard.getAttribute("data-artist-album-index"));
      const artistAlbums = JSON.parse(selectedItemDetail.dataset.artistAlbums || "[]");
      const artistAlbum = artistAlbums[index];

      if (!artistAlbum) return;

      selectedItem = buildArtistAlbumSelection(artistAlbum, selectedItem?.artist || selectedItem?.name || "");

      triggerSelectedArtistEasterEgg(selectedItem);
      showOnlySection("detailSection");
      scrollSelectedDetailToTop();
      await renderSelectedItem();
      return;
    }

    const similarArtistCard = event.target.closest(".similar-artist-card");

    if (similarArtistCard && selectedItemDetail.dataset.similarArtists) {
      event.preventDefault();
      event.stopPropagation();

      const similarArtists = JSON.parse(selectedItemDetail.dataset.similarArtists || "[]");
      const artist = similarArtists[Number(similarArtistCard.dataset.similarArtistIndex)];

      if (!artist?.name) return;

      selectedItem = {
        type: "artist",
        name: artist.name,
        title: artist.name,
        artist: artist.name,
        externalId: artist.id || ""
      };

      showOnlySection("detailSection");
      await renderSelectedItem();
      return;
    }
	
	const openAlbumBtn = event.target.closest(".open-album-btn");

if (openAlbumBtn) {
  if (
    Date.now() -
      lastMusicProviderInteractionAt <
    2200
  ) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }

  event.preventDefault();

  const albumId = Number(openAlbumBtn.dataset.albumId);
  const album = allAlbums.find((a) => Number(a.id) === albumId);

  if (!album) return;

  selectedItem = {
    type: "album",
    title: album.title,
    artist: album.artist,
    externalId: album.external_id || "",
    releaseDate: album.original_release_date || album.release_date || "",
    coverUrl: getAlbumArtworkUrl(album),
    savedAlbumId: album.id,
    albumId: album.id
  };

  triggerSelectedArtistEasterEgg(selectedItem);
  showOnlySection("detailSection");
  scrollSelectedDetailToTop();
  await renderSelectedItem();
  return;
}


const songAlbumLink = event.target.closest("[data-open-song-album-id]");

if (songAlbumLink) {
  if (
    Date.now() -
      lastMusicProviderInteractionAt <
    2200
  ) {
    event.preventDefault();
    event.stopPropagation();
    return;
  }

  event.preventDefault();
  event.stopPropagation();

  const albumId = Number(songAlbumLink.dataset.openSongAlbumId);
  const album = allAlbums.find((a) => Number(a.id) === albumId);

  if (!album) return;

  selectedItem = {
    type: "album",
    title: album.title,
    artist: album.artist,
    externalId: album.external_id || "",
    releaseDate: album.original_release_date || album.release_date || "",
    coverUrl: getAlbumArtworkUrl(album),
    savedAlbumId: album.id,
    albumId: album.id
  };

  triggerSelectedArtistEasterEgg(selectedItem);
  showOnlySection("detailSection");
  scrollSelectedDetailToTop();
  await renderSelectedItem();
  return;
}

    const songCard = event.target.closest("[data-library-type='song']");

    if (songCard) {
      if (
        Date.now() -
          lastMusicProviderInteractionAt <
        2200
      ) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      event.preventDefault();
      event.stopPropagation();

      const songId = Number(songCard.dataset.songId);
      const song = allSongs.find((row) => Number(row.id) === songId);

      if (!song) return;

      await openSongDetail(song, songCard);
      return;
    }
	
	const artistCreditLink = event.target.closest(".bom-artist-credit-link:not([data-quick-artist])");

if (artistCreditLink) {
  event.preventDefault();
  event.stopPropagation();
  await window.openArtistPage(artistCreditLink.dataset.artistName || "", artistCreditLink.dataset.artistId || "");
  return;
}

	const songArtistLink = event.target.closest(".song-artist-link");

if (songArtistLink) {
  event.preventDefault();
  event.stopPropagation();

  const artistName =
    songArtistLink.dataset.artistName || "";

  await window.openArtistPage(artistName);

  return;
}
  });
}

bindCardClicks(recommendationsList);
bindCardClicks(albumsList);
bindCardClicks(songsList);
bindCardClicks(selectedItemDetail);

if (sessionStatus) {
  sessionStatus.addEventListener("click", async (event) => {
    const profileButton = event.target.closest(".session-profile-btn");
    if (!profileButton) return;

    showUserAccountMenu();
  });
}



if (profileModal) {
  profileModal.addEventListener("click", async (event) => {
    const closeButton = event.target.closest("[data-profile-close='true']");

    if (closeButton) {
      event.preventDefault();
      event.stopPropagation();

      hideUserProfile();
      return;
    }

    const albumRow = event.target.closest("[data-profile-album-id]");

    if (!albumRow) return;

    event.preventDefault();
    event.stopPropagation();

    /*
      Ignore any ghost click created by the original tap that
      opened the profile.

      A genuine second tap on an album will work normally.
    */
    const millisecondsSinceProfileOpened =
      Date.now() - profileOpenedAt;

    if (millisecondsSinceProfileOpened < 900) {
      console.log("Ignored profile ghost click");
      return;
    }

    const albumId = Number(albumRow.dataset.profileAlbumId);

    if (!albumId) return;

    const album = allAlbums.find(
      (row) => Number(row.id) === albumId
    );

    if (!album) return;

    selectedItem = {
      type: "album",
      title: album.title,
      artist: album.artist,
      externalId: album.external_id || "",
      releaseDate: album.original_release_date || album.release_date || "",
      coverUrl: getAlbumArtworkUrl(album),
      savedAlbumId: album.id,
      albumId: album.id
    };

    hideUserProfile();
    triggerSelectedArtistEasterEgg(selectedItem);
    showOnlySection("detailSection");

    await renderSelectedItem();
  });
}



document.addEventListener("keydown", (event) => {

  if (event.key === "Escape") {

    hideUserProfile();

  }

});


document.addEventListener("click", async (event) => {
	
	

  const carouselArrow = event.target.closest(".carousel-arrow");
  if (carouselArrow) {
    scrollCarouselByButton(carouselArrow);
    return;
  }

  if (event.target.closest("#shareSelectedItemBtn")) {
    event.preventDefault();
    await shareSelectedItem();
    return;
  }
  
  if (event.target.closest("#editHandleBtn")) {
  event.preventDefault();
  await updateCurrentUserHandle();
  return;
}

if (event.target.closest("#logoutProfileBtn")) {
    event.preventDefault();

	await logOut();
	showOnlySection("searchSection");

    profileModal.classList.add("hidden");

    return;
}

  if (event.target.closest("#stickyPlayerOpenBtn")) {
    if (selectedItem) {
      showOnlySection("detailSection");
      await renderSelectedItem();
    }
  }

});

/* ============================================================
   SPOTIFY CONNECTION — PKCE
   Connects BoM to Spotify without exposing a client secret.
   ============================================================ */

const SPOTIFY_CLIENT_ID = window.SPOTIFY_CLIENT_ID || "";

const SPOTIFY_REDIRECT_URI =
  window.SPOTIFY_REDIRECT_URI ||
  "https://thebankofmusic.com/";
  
const SPOTIFY_TOKEN_FUNCTION_URL =
  `${window.SUPABASE_URL}/functions/v1/rapid-processor`;

const SPOTIFY_SCOPES = [
  "user-read-private",
  "playlist-read-private",
  "playlist-modify-private",
  "playlist-modify-public"
];

const SPOTIFY_STORAGE_KEYS = {
  accessToken: "bom_spotify_access_token",
  refreshToken: "bom_spotify_refresh_token",
  expiresAt: "bom_spotify_expires_at",
  verifier: "bom_spotify_code_verifier",
  state: "bom_spotify_auth_state"
};

const SPOTIFY_ACCOUNT_CACHE_KEY = "bom_spotify_current_user";

let spotifyConnectionState = false;
let spotifyRefreshPromise = null;

function publishSpotifyConnectionState(connected) {
  spotifyConnectionState = Boolean(connected);
  window.dispatchEvent(new CustomEvent("bom:spotify-connection", {
    detail: { connected: spotifyConnectionState }
  }));
}

function getSpotifyElement(id) {
  return document.getElementById(id);
}

function setSpotifyMessage(message) {
  const element = getSpotifyElement("spotifyMessage");

  if (element) {
    element.textContent = message || "";
  }
}

function generateSpotifyRandomString(length = 64) {
  const characters =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";

  const randomValues = new Uint8Array(length);

  window.crypto.getRandomValues(randomValues);

  return Array.from(randomValues)
    .map((value) => characters[value % characters.length])
    .join("");
}

function spotifyBase64UrlEncode(arrayBuffer) {
  const bytes = new Uint8Array(arrayBuffer);

  let binary = "";

  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });

  return window
    .btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

async function createSpotifyCodeChallenge(verifier) {
  const encodedVerifier = new TextEncoder().encode(verifier);

  const digest = await window.crypto.subtle.digest(
    "SHA-256",
    encodedVerifier
  );

  return spotifyBase64UrlEncode(digest);
}

function saveSpotifyTokens(tokenData) {
  if (tokenData.access_token) {
    if (tokenData.access_token !== getStoredSpotifyAccessToken()) {
      clearSpotifyAccountCache();
    }

    localStorage.setItem(
      SPOTIFY_STORAGE_KEYS.accessToken,
      tokenData.access_token
    );
  }

  if (tokenData.refresh_token) {
    localStorage.setItem(
      SPOTIFY_STORAGE_KEYS.refreshToken,
      tokenData.refresh_token
    );
  }

  const expiresInSeconds = Number(tokenData.expires_in || 3600);

  const expiresAt =
    Date.now() + expiresInSeconds * 1000 - 60000;

  localStorage.setItem(
    SPOTIFY_STORAGE_KEYS.expiresAt,
    String(expiresAt)
  );
}

function clearSpotifyTokens() {
  clearSpotifyAccountCache();

  Object.values(SPOTIFY_STORAGE_KEYS).forEach((key) => {
    localStorage.removeItem(key);
  });
}

function getStoredSpotifyAccessToken() {
  return localStorage.getItem(
    SPOTIFY_STORAGE_KEYS.accessToken
  );
}

function getStoredSpotifyRefreshToken() {
  return localStorage.getItem(
    SPOTIFY_STORAGE_KEYS.refreshToken
  );
}

function spotifyTokenHasExpired() {
  const expiresAt = Number(
    localStorage.getItem(SPOTIFY_STORAGE_KEYS.expiresAt) || 0
  );

  return !expiresAt || Date.now() >= expiresAt;
}

async function connectSpotify() {
  if (!currentUser) {
    setSpotifyMessage(
      "Please log into Bank of Music before connecting Spotify."
    );
    return;
  }

  if (!SPOTIFY_CLIENT_ID) {
    setSpotifyMessage(
      "Spotify Client ID is missing from config.js."
    );
    return;
  }

  try {
    setSpotifyMessage("Opening Spotify…");
    preserveContextualMusicSettingsForSpotify();

    const state =
      generateSpotifyRandomString(32);

    localStorage.setItem(
      SPOTIFY_STORAGE_KEYS.state,
      state
    );

    const authorizationUrl =
      new URL(
        "https://accounts.spotify.com/authorize"
      );

    authorizationUrl.search =
      new URLSearchParams({
        client_id: SPOTIFY_CLIENT_ID,
        response_type: "code",
        redirect_uri:
          SPOTIFY_REDIRECT_URI,
        scope: SPOTIFY_SCOPES.join(" "),
        state,
        show_dialog: "true"
      }).toString();

    window.location.href =
      authorizationUrl.toString();
  } catch (error) {
    console.error(
      "Spotify connection failed",
      error
    );

    setSpotifyMessage(
      "Could not start the Spotify connection."
    );
  }
}

async function exchangeSpotifyCodeForTokens(code) {
  const {
    data: { session },
    error: sessionError
  } = await supabaseClient.auth.getSession();

  if (sessionError || !session?.access_token) {
    throw new Error(
      "Your Bank of Music session has expired. Please log in again."
    );
  }

  const response = await fetch(
    SPOTIFY_TOKEN_FUNCTION_URL,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: window.SUPABASE_ANON_KEY,
        Authorization: `Bearer ${session.access_token}`
      },
      body: JSON.stringify({
        action: "exchange",
        code,
        redirect_uri: SPOTIFY_REDIRECT_URI
      })
    }
  );

  let data = {};

  try {
    data = await response.json();
  } catch {
    throw new Error(
      `Spotify server returned HTTP ${response.status}.`
    );
  }

  if (!response.ok) {
    console.error(
      "Spotify Edge Function response:",
      data
    );

    throw new Error(
      data?.error ||
      `Spotify token exchange failed with HTTP ${response.status}.`
    );
  }

  if (!data.access_token) {
    throw new Error(
      "Spotify did not return an access token."
    );
  }

  saveSpotifyTokens(data);

  localStorage.removeItem(
    SPOTIFY_STORAGE_KEYS.verifier
  );

  localStorage.removeItem(
    SPOTIFY_STORAGE_KEYS.state
  );

  return data.access_token;
}

async function requestSpotifyAccessTokenRefresh() {
  const refreshToken = getStoredSpotifyRefreshToken();

  if (!refreshToken) {
    return null;
  }

  const {
    data: { session },
    error: sessionError
  } = await supabaseClient.auth.getSession();

  if (sessionError || !session?.access_token) {
    return null;
  }

  const response = await fetch(
    SPOTIFY_TOKEN_FUNCTION_URL,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: window.SUPABASE_ANON_KEY,
        Authorization: `Bearer ${session.access_token}`
      },
      body: JSON.stringify({
        action: "refresh",
        refresh_token: refreshToken
      })
    }
  );

  let data = {};

  try {
    data = await response.json();
  } catch {
    return null;
  }

  if (!response.ok) {
    console.error("Spotify refresh failed", data);

    if (response.status === 400 || response.status === 401) {
      clearSpotifyTokens();
      publishSpotifyConnectionState(false);
    }

    return null;
  }

  saveSpotifyTokens(data);

  return data.access_token;
}

async function refreshSpotifyAccessToken() {
  if (!spotifyRefreshPromise) {
    spotifyRefreshPromise = requestSpotifyAccessTokenRefresh()
      .finally(() => {
        spotifyRefreshPromise = null;
      });
  }

  return spotifyRefreshPromise;
}

async function getValidSpotifyAccessToken() {
  let accessToken = getStoredSpotifyAccessToken();

  if (!accessToken) {
    return null;
  }

  if (spotifyTokenHasExpired()) {
    accessToken = await refreshSpotifyAccessToken();
  }

  return accessToken;
}

async function spotifyApiRequest(path, options = {}, retryState = {}) {
  const accessToken =
    await getValidSpotifyAccessToken();

  if (!accessToken) {
    throw new Error("Spotify is not connected.");
  }

  const response = await fetch(
    `https://api.spotify.com/v1${path}`,
    {
      ...options,

      headers: {
  Authorization: `Bearer ${accessToken}`,
  ...(options.body
    ? { "Content-Type": "application/json" }
    : {}),
  ...(options.headers || {})
}
    }
  );

  if (response.status === 401) {
    const refreshedToken =
      await refreshSpotifyAccessToken();

    if (!refreshedToken) {
      throw new Error(
        "Spotify connection expired. Please reconnect."
      );
    }

    if (retryState.authRetried) {
      throw new Error("Spotify connection expired. Please reconnect.");
    }

    return spotifyApiRequest(path, options, {
      ...retryState,
      authRetried: true
    });
  }

  if (response.status === 204) {
    return null;
  }

  let data = null;

try {
  data = await response.json();
} catch {
  data = null;
}

if (response.status === 429) {
  const retryAfter = Number(response.headers.get("Retry-After") || 1);
  const safeRetryAfter = Number.isFinite(retryAfter) && retryAfter >= 0
    ? retryAfter
    : 1;
  const rateLimitRetries = Number(retryState.rateLimitRetries || 0);
  const maximumRetries = window.BOMSpotifyPlaylistSync?.MAX_RATE_LIMIT_RETRIES ?? 2;
  const maximumWait = window.BOMSpotifyPlaylistSync?.MAX_RETRY_AFTER_SECONDS ?? 60;

  if (rateLimitRetries < maximumRetries && safeRetryAfter <= maximumWait) {
    await new Promise((resolve) => setTimeout(resolve, safeRetryAfter * 1000));
    return spotifyApiRequest(path, options, {
      ...retryState,
      rateLimitRetries: rateLimitRetries + 1
    });
  }

  const error = new Error(
    data?.error?.message ||
    `Spotify rate limit exceeded. Try again after ${safeRetryAfter} second${safeRetryAfter === 1 ? "" : "s"}.`
  );
  error.status = 429;
  error.retryAfter = safeRetryAfter;
  throw error;
}

if (!response.ok) {
  console.error(
    "Spotify API error:",
    response.status,
    data
  );

  throw new Error(
    data?.error?.message ||
    `Spotify API request failed with HTTP ${response.status}.`
  );
}

  return data;
}

async function getSpotifyCurrentUser() {
  const cachedUser = getCachedSpotifyCurrentUser();
  if (cachedUser) return cachedUser;

  const spotifyUser = await spotifyApiRequest("/me");
  cacheSpotifyCurrentUser(spotifyUser);
  return spotifyUser;
}

function getCachedSpotifyCurrentUser() {
  try {
    const cached = JSON.parse(
      sessionStorage.getItem(SPOTIFY_ACCOUNT_CACHE_KEY) || "null"
    );
    return cached?.id ? cached : null;
  } catch {
    return null;
  }
}

function cacheSpotifyCurrentUser(spotifyUser) {
  if (!spotifyUser?.id) return;

  try {
    sessionStorage.setItem(
      SPOTIFY_ACCOUNT_CACHE_KEY,
      JSON.stringify(spotifyUser)
    );
  } catch {
    // A blocked session store should not prevent Spotify connection checks.
  }
}

function clearSpotifyAccountCache() {
  try {
    sessionStorage.removeItem(SPOTIFY_ACCOUNT_CACHE_KEY);
  } catch {
    // A blocked session store should not prevent token cleanup.
  }
}

/* ============================================================
   SPOTIFY PLAYLIST SYNCHRONISATION — v2
   Creates or updates the user's 7+, 8+, 9+, Perfect 10s and
   the community Global Top 100 playlists.
   ============================================================ */

const SPOTIFY_MATCH_CACHE_PREFIX = "bom_spotify_match_";

function normaliseSpotifyMatchText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\([^)]*(remaster|remastered|live|edit|version)[^)]*\)/gi, "")
    .replace(/\[[^\]]*(remaster|remastered|live|edit|version)[^\]]*\]/gi, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function getSpotifyTrackKey(track) {
  return [
    normaliseSpotifyMatchText(track?.artist),
    normaliseSpotifyMatchText(track?.title)
  ].join("|");
}

function getSpotifyExportElements() {
  return {
    buttons: Array.from(
      document.querySelectorAll(".spotify-sync-playlist-btn")
    ),
    progress: getSpotifyElement("spotifyExportProgress"),
    progressBar: getSpotifyElement("spotifyProgressBar"),
    progressText: getSpotifyElement("spotifyProgressText"),
    result: getSpotifyElement("spotifyExportResult")
  };
}

function updateSpotifyExportProgress(completed, total, message) {
  const elements = getSpotifyExportElements();
  const percentage = total
    ? Math.round((completed / total) * 100)
    : 0;

  elements.progress?.classList.remove("hidden");

  if (elements.progressBar) {
    elements.progressBar.style.width = `${Math.min(100, percentage)}%`;
  }

  if (elements.progressText) {
    elements.progressText.textContent =
      message || `${completed} of ${total}`;
  }
}

function resetSpotifyExportDisplay() {
  const elements = getSpotifyExportElements();

  elements.result?.classList.add("hidden");

  if (elements.result) {
    elements.result.innerHTML = "";
  }

  if (elements.progressBar) {
    elements.progressBar.style.width = "0%";
  }

  elements.progress?.classList.add("hidden");
}

function setSpotifySyncButtonsDisabled(disabled, activeButton = null) {
  getSpotifyExportElements().buttons.forEach((button) => {
    button.disabled = disabled;

    const statusText = button.querySelector(
      ".spotify-sync-button-text small"
    );

    if (!statusText) return;

    if (disabled && button === activeButton) {
      statusText.textContent = "Synchronising…";
      return;
    }

    statusText.textContent =
      button.dataset.playlistType === "global-top-100"
        ? "Highest-rated songs with at least 3 ratings"
        : "Create or sync playlist";
  });
}

function buildSpotifyTrack(song, extra = {}) {
  if (!song) return null;

  const album = allAlbums.find(
    (item) => Number(item.id) === Number(song.album_id)
  );

  const artist = song.artist || album?.artist || "";
  const title = song.title || "";

  if (!artist || !title) return null;

  return {
    id: song.id,
    title,
    artist,
    album: album?.title || "",
    spotify_track_id: song.spotify_track_id || "",
    recording_spotify_track_id: getSharedRecordingSpotifyTrackId(song),
    song,
    ...extra
  };
}

function getSharedRecordingSpotifyTrackId(song) {
  if (!song || song.spotify_track_id) return "";
  const canonicalId = getCanonicalSongId(song);
  const canonical = canonicalId
    ? allCanonicalRecordings.find(recording => recording.id === canonicalId)
    : null;
  if (/^[A-Za-z0-9]{22}$/.test(String(canonical?.preferred_spotify_track_id || ""))) {
    return canonical.preferred_spotify_track_id;
  }
  if (canonicalId) {
    const occurrence = allSongs.find(candidate =>
      Number(candidate.id) !== Number(song.id) &&
      getCanonicalSongId(candidate) === canonicalId &&
      /^[A-Za-z0-9]{22}$/.test(String(candidate.spotify_track_id || ""))
    );
    if (occurrence) return occurrence.spotify_track_id;
  }
  const recordingId = getConfirmedMusicBrainzRecordingId(song);
  if (!recordingId) return "";
  const occurrence = allSongs.find((candidate) => (
    Number(candidate.id) !== Number(song.id) &&
    getConfirmedMusicBrainzRecordingId(candidate) === recordingId &&
    /^[A-Za-z0-9]{22}$/.test(String(candidate.spotify_track_id || ""))
  ));
  return occurrence?.spotify_track_id || "";
}

function getCurrentUserRatedTracksForSpotify(minimumRating, userId = currentUser?.id) {
  if (!userId) return [];

  const tracksByKey = new Map();

  allSongRatings
    .filter((ratingRow) => (
      ratingRow.user_id === userId &&
      Number(ratingRow.rating) >= minimumRating
    ))
    .forEach((ratingRow) => {
      const song = window.BOMSpotifyPlaylistSync?.findSongForRating(
        ratingRow,
        allSongs,
        getCanonicalSongId
      );

      const track = buildSpotifyTrack(song, {
        rating: Number(ratingRow.rating)
      });

      if (!track) return;

      const key = getSpotifyTrackKey(track);
      const existing = tracksByKey.get(key);

      if (!existing || track.rating > existing.rating) {
        tracksByKey.set(key, track);
      }
    });

  return [...tracksByKey.values()].sort((a, b) => {
    if (b.rating !== a.rating) return b.rating - a.rating;

    const artistComparison = a.artist.localeCompare(b.artist);
    return artistComparison || a.title.localeCompare(b.title);
  });
}

async function refreshCurrentUserSpotifyRatings() {
  if (!currentUser) return;
  const sessionSnapshot = capturePrivateSession();
  await ensureFullCatalogue();
  assertPrivateSessionCurrent(sessionSnapshot);
  const ratings = await fetchQuickRateRows(
    "song_ratings",
    "id,user_id,song_id,canonical_song_id,rating",
    sessionSnapshot.userId,
    sessionSnapshot
  );
  assertPrivateSessionCurrent(sessionSnapshot);
  allSongRatings = [
    ...allSongRatings.filter((row) => row.user_id !== sessionSnapshot.userId),
    ...ratings
  ];
}

async function getGlobalTop100TracksForSpotify() {
  const sessionSnapshot = capturePrivateSession();
  const { data, error } = await supabaseClient.rpc("get_global_top_tracks", {
    p_limit: 100
  });
  if (error) throw error;
  assertPrivateSessionCurrent(sessionSnapshot);
  return (data || []).map((row) => {
    const song = {
      id: Number(row.song_id),
      canonical_song_id: row.canonical_song_id || null,
      title: row.title || "",
      artist: row.artist || "",
      album_id: row.album_id ? Number(row.album_id) : null,
      spotify_track_id: row.spotify_track_id || ""
    };
    return {
      id: song.id,
      title: song.title,
      artist: song.artist,
      album: row.album_title || "",
      spotify_track_id: song.spotify_track_id,
      recording_spotify_track_id: "",
      song,
      rating: Number(row.rounded_average),
      ratingCountBand: normaliseCommunityRatingCountBand(row.rating_count_band)
    };
  });
}

function getSpotifyMatchCacheKey(bomTrack) {
  return SPOTIFY_MATCH_CACHE_PREFIX + getSpotifyTrackKey(bomTrack);
}

function getCachedSpotifyMatch(bomTrack) {
  try {
    const cached = JSON.parse(
      localStorage.getItem(getSpotifyMatchCacheKey(bomTrack)) || "null"
    );

    return cached?.uri ? cached : null;
  } catch {
    return null;
  }
}

function cacheSpotifyMatch(bomTrack, spotifyTrack) {
  if (!spotifyTrack?.uri) return;

  localStorage.setItem(
    getSpotifyMatchCacheKey(bomTrack),
    JSON.stringify({
      id: spotifyTrack.id || "",
      uri: spotifyTrack.uri,
      name: spotifyTrack.name || "",
      externalUrl: spotifyTrack.external_urls?.spotify || "",
      matchedAt: new Date().toISOString()
    })
  );
}

async function searchSpotifyTrackForBoMTrack(bomTrack) {
  const storedTrackId = String(bomTrack?.spotify_track_id || "");
  if (/^[A-Za-z0-9]{22}$/.test(storedTrackId)) {
    return {
      id: storedTrackId,
      uri: `spotify:track:${storedTrackId}`,
      externalUrl: `https://open.spotify.com/track/${storedTrackId}`
    };
  }

  const cachedMatch = getCachedSpotifyMatch(bomTrack);
  if (cachedMatch) return cachedMatch;

  const searchQuery = [
    `track:${bomTrack.title}`,
    `artist:${bomTrack.artist}`
  ].join(" ");

  const searchData = await spotifyApiRequest(
    `/search?${new URLSearchParams({
      q: searchQuery,
      type: "track",
      limit: "10"
    }).toString()}`
  );

  const candidates = searchData?.tracks?.items || [];
  if (!candidates.length) return null;

  const wantedTitle = normaliseSpotifyMatchText(bomTrack.title);
  const wantedArtist = normaliseSpotifyMatchText(bomTrack.artist);
  const wantedAlbum = normaliseSpotifyMatchText(bomTrack.album);

  const scoredCandidates = candidates.map((candidate) => {
    const candidateTitle = normaliseSpotifyMatchText(candidate.name);
    const candidateArtists = (candidate.artists || [])
      .map((artist) => normaliseSpotifyMatchText(artist.name))
      .join(" ");
    const candidateAlbum = normaliseSpotifyMatchText(candidate.album?.name);

    let score = 0;

    if (candidateTitle === wantedTitle) score += 100;
    else if (
      candidateTitle.includes(wantedTitle) ||
      wantedTitle.includes(candidateTitle)
    ) score += 45;

    if (candidateArtists.includes(wantedArtist)) score += 90;
    else if (wantedArtist.includes(candidateArtists)) score += 50;

    if (
      wantedAlbum &&
      (candidateAlbum === wantedAlbum ||
        candidateAlbum.includes(wantedAlbum) ||
        wantedAlbum.includes(candidateAlbum))
    ) score += 20;

    return { candidate, score };
  }).sort((a, b) => b.score - a.score);

  const bestMatch = scoredCandidates[0];

  if (!bestMatch || bestMatch.score < 120) {
    return null;
  }

  cacheSpotifyMatch(bomTrack, bestMatch.candidate);
  return bestMatch.candidate;
}

async function findSpotifyPlaylistByName(playlistName) {
  let path = "/me/playlists?limit=50";

  while (path) {
    const data = await spotifyApiRequest(path);
    const match = (data?.items || []).find(
      (playlist) => playlist?.name === playlistName
    );

    if (match) return match;
    if (!data?.next) return null;

    const nextUrl = new URL(data.next);
    path = nextUrl.pathname.replace(/^\/v1/, "") + nextUrl.search;
  }

  return null;
}

async function createSpotifyPlaylist(playlistName, description) {
  return spotifyApiRequest("/me/playlists", {
    method: "POST",
    body: JSON.stringify({
      name: playlistName,
      description,
      public: false
    })
  });
}

async function getOrCreateSpotifyPlaylist({
  playlistName,
  description
}) {
  const existingPlaylist = await findSpotifyPlaylistByName(playlistName);

  if (existingPlaylist?.id) {
    return { playlist: existingPlaylist, created: false };
  }

  const playlist = await createSpotifyPlaylist(
    playlistName,
    description
  );

  if (!playlist?.id) {
    throw new Error("Spotify did not return a playlist ID.");
  }

  return { playlist, created: true };
}

function renderSpotifySyncResult({
  playlist,
  playlistName,
  matched,
  unmatched,
  created,
  sourceLabel
}) {
  const elements = getSpotifyExportElements();
  if (!elements.result) return;

  const playlistUrl = playlist?.external_urls?.spotify || "";

  elements.result.classList.remove("hidden");
  elements.result.innerHTML = `
    <div class="spotify-export-success">
      <div class="spotify-export-success-icon">✓</div>

      <div>
        <h3>${created ? "Playlist created" : "Playlist synchronised"}</h3>

        <p>
          <strong>${escapeHtml(playlistName)}</strong>
          now contains <strong>${matched.length}</strong>
          matched track${matched.length === 1 ? "" : "s"}
          from ${escapeHtml(sourceLabel)}.
        </p>

        ${unmatched.length ? `
          <p class="small">
            ${unmatched.length} track${unmatched.length === 1 ? "" : "s"}
            could not be matched automatically.
          </p>
        ` : ""}

        ${playlistUrl ? `
          <a
            class="spotify-open-playlist-btn"
            href="${escapeHtml(playlistUrl)}"
            target="_blank"
            rel="noopener noreferrer"
          >
            Open playlist in Spotify
          </a>
        ` : ""}
      </div>
    </div>

    ${unmatched.length ? `
      <details class="spotify-unmatched-details">
        <summary>View unmatched tracks</summary>

        <div class="spotify-unmatched-list">
          ${unmatched.map((track) => `
            <div class="spotify-unmatched-row">
              <strong>${escapeHtml(track.title)}</strong>
              <span>${escapeHtml(track.artist)} · BOM song ${escapeHtml(track.songId ?? "unknown")}</span>
            </div>
          `).join("")}
        </div>
      </details>
    ` : ""}
  `;
}

async function synchroniseSpotifyPlaylist({
  button,
  playlistName,
  playlistType,
  minimumRating
}) {
  if (!currentUser) {
    setSpotifyMessage("Please log into Bank of Music first.");
    return;
  }
  const sessionSnapshot = capturePrivateSession();

  const accessToken = await getValidSpotifyAccessToken();
  if (!isPrivateSessionCurrent(sessionSnapshot)) return;

  if (!accessToken) {
    renderSpotifyDisconnected(
      "Please connect Spotify before synchronising playlists."
    );
    return;
  }

  resetSpotifyExportDisplay();
  setSpotifySyncButtonsDisabled(true, button);

  try {
    if (!window.BOMSpotifyPlaylistSync) {
      throw new Error("Spotify playlist synchronisation is unavailable.");
    }

    const isTop100 = playlistType === "global-top-100";
    if (!isTop100) await refreshCurrentUserSpotifyRatings();
    assertPrivateSessionCurrent(sessionSnapshot);
    const tracks = isTop100
      ? await getGlobalTop100TracksForSpotify()
      : getCurrentUserRatedTracksForSpotify(minimumRating, sessionSnapshot.userId);
    assertPrivateSessionCurrent(sessionSnapshot);
    const sourceLabel = isTop100
      ? "the BoM Global Top 100"
      : `your ${minimumRating}+ ratings`;

    setSpotifyMessage(`Reading "${playlistName}"…`);
    const existingPlaylist = await findSpotifyPlaylistByName(playlistName);
    assertPrivateSessionCurrent(sessionSnapshot);
    const existingTrackIds = existingPlaylist?.id
      ? await window.BOMSpotifyPlaylistSync.fetchSpotifyPlaylistTrackIds(
          spotifyApiRequest,
          existingPlaylist.id
        )
      : [];
    assertPrivateSessionCurrent(sessionSnapshot);

    const requiringMatch = tracks.filter(
      (track) => !window.BOMSpotifyPlaylistSync.isValidSpotifyTrackId(track.spotify_track_id)
    ).length;
    setSpotifyMessage(
      requiringMatch
        ? `Reusing ${tracks.length - requiringMatch} Spotify IDs; matching ${requiringMatch}…`
        : `Reusing all ${tracks.length} Spotify IDs…`
    );

    const resolution = await window.BOMSpotifyPlaylistSync.resolveDesiredTracks({
      tracks,
      getRecordingMatch: async (track) => {
        if (!window.BOMSpotifyPlaylistSync.isValidSpotifyTrackId(track.recording_spotify_track_id)) {
          return null;
        }
        const confirmed = await resolveQuickRateSpotifyTrack(track.song);
        assertPrivateSessionCurrent(sessionSnapshot);
        return confirmed?.identitySource === "recording" ? confirmed : null;
      },
      getCachedMatch: getCachedSpotifyMatch,
      resolveMissing: async (track) => {
        const spotifyTrack = await resolveQuickRateSpotifyTrack(track.song);
        assertPrivateSessionCurrent(sessionSnapshot);
        if (spotifyTrack?.uri) cacheSpotifyMatch(track, spotifyTrack);
        return spotifyTrack;
      },
      onProgress: (progress) => {
        if (!isPrivateSessionCurrent(sessionSnapshot)) return;
        if (progress.phase === "rate-limit") {
          updateSpotifyExportProgress(
            progress.index,
            progress.total,
            `Spotify is busy; resuming this track in ${progress.retryAfter}s…`
          );
          return;
        }
        updateSpotifyExportProgress(
          progress.completed,
          progress.total,
            `Resolved ${progress.completed} of ${progress.total} ` +
            `(${progress.storedTotal} stored, ${progress.recordingReused} recording reuse, ` +
            `${progress.cached} cached, ${progress.newlyMatched} new, ` +
            `${progress.unresolved} unresolved)`
        );
      }
    });
    assertPrivateSessionCurrent(sessionSnapshot);

    const matched = resolution.tracks.map((bomTrack) => ({
      bomTrack,
      spotifyTrack: { id: bomTrack.spotify_track_id, uri: bomTrack.uri }
    }));
    const unmatched = resolution.unresolved;

    setSpotifyMessage(`Comparing "${playlistName}"…`);

    const description = isTop100
      ? "The 100 highest-rated songs on Bank of Music with a community score."
      : `Tracks you rated ${minimumRating}/10 or higher in Bank of Music.`;

    const delta = window.BOMSpotifyPlaylistSync.calculateSpotifyPlaylistDelta(
      resolution.tracks.map((track) => track.spotify_track_id),
      existingTrackIds,
      { preserveExisting: unmatched.length > 0 }
    );

    if (!existingPlaylist?.id && !delta.desired.length) {
      updateSpotifyExportProgress(0, 0, "Already up to date: no qualifying tracks.");
      setSpotifyMessage(`"${playlistName}" is already up to date; no playlist changes were needed.`);
      return;
    }

    assertPrivateSessionCurrent(sessionSnapshot);
    const created = !existingPlaylist?.id;
    const playlist = existingPlaylist || await createSpotifyPlaylist(
      playlistName,
      description
    );
    assertPrivateSessionCurrent(sessionSnapshot);
    if (!playlist?.id) throw new Error("Spotify did not return a playlist ID.");

    assertPrivateSessionCurrent(sessionSnapshot);
    const writes = await window.BOMSpotifyPlaylistSync.applySpotifyPlaylistDelta(
      spotifyApiRequest,
      playlist.id,
      delta
    );
    assertPrivateSessionCurrent(sessionSnapshot);

    updateSpotifyExportProgress(
      tracks.length,
      tracks.length,
      writes
        ? `Added ${delta.additions.length}; removed ${delta.removals.length}; ` +
          `${unmatched.length} unresolved.`
        : `Already up to date: ${delta.alreadyPresent.length} tracks; ` +
          `${unmatched.length} unresolved.`
    );

    renderSpotifySyncResult({
      playlist,
      playlistName,
      matched,
      unmatched,
      created,
      sourceLabel
    });

    setSpotifyMessage(
      writes
        ? `${created ? "Created" : "Synchronised"} "${playlistName}": ` +
          `${delta.additions.length} added, ${delta.removals.length} removed, ` +
          `${delta.alreadyPresent.length} already present, ${unmatched.length} unresolved.`
        : `"${playlistName}" is already up to date; no playlist changes were needed. ` +
          `${unmatched.length} unresolved.`
    );
  } catch (error) {
    if (isStalePrivateSessionError(error) || !isPrivateSessionCurrent(sessionSnapshot)) return;
    console.error("Spotify playlist synchronisation failed:", error);

    const errorMessage =
      error?.message ||
      "The Spotify playlist could not be synchronised.";

    setSpotifyMessage(errorMessage);
    alert("Spotify playlist synchronisation failed: " + errorMessage);
  } finally {
    if (isPrivateSessionCurrent(sessionSnapshot)) setSpotifySyncButtonsDisabled(false);
  }
}

document
  .querySelectorAll(".spotify-sync-playlist-btn")
  .forEach((button) => {
    button.addEventListener("click", () => {
      const playlistType = button.dataset.playlistType || "personal";
      const minimumRating = Number(
        button.dataset.minimumRating || 0
      );
      const playlistName = String(
        button.dataset.playlistName || "BoM Playlist"
      );

      synchroniseSpotifyPlaylist({
        button,
        playlistName,
        playlistType,
        minimumRating
      });
    });
  });

/* ============================================================
   APPLE MUSIC PLAYLIST LINKS
   Bank of Music keeps direct Apple Music search links as a
   fallback and can create temporary Soundiiz handoff links.
   The listener reviews and completes every transfer in Soundiiz.
   ============================================================ */

let currentAppleMusicPlaylist = null;
let currentAppleMusicPlaylistSession = null;

function getAppleMusicExportElements() {
  return {
    buttons: Array.from(document.querySelectorAll(".apple-playlist-link-btn")),
    progress: document.getElementById("appleMusicExportProgress"),
    progressBar: document.getElementById("appleMusicProgressBar"),
    progressText: document.getElementById("appleMusicProgressText"),
    result: document.getElementById("appleMusicExportResult")
  };
}

function setAppleMusicMessage(message) {
  const element = document.getElementById("appleMusicMessage");
  if (element) element.textContent = message || "";
}

function resetAppleMusicExportDisplay() {
  const elements = getAppleMusicExportElements();
  currentAppleMusicPlaylist = null;
  currentAppleMusicPlaylistSession = null;
  elements.result?.classList.add("hidden");
  if (elements.result) elements.result.innerHTML = "";
  if (elements.progressBar) elements.progressBar.style.width = "0%";
  elements.progress?.classList.add("hidden");
}

function updateAppleMusicExportProgress(completed, total, message) {
  const elements = getAppleMusicExportElements();
  const percentage = total ? Math.round((completed / total) * 100) : 0;
  elements.progress?.classList.remove("hidden");
  if (elements.progressBar) {
    elements.progressBar.style.width = `${Math.min(100, percentage)}%`;
  }
  if (elements.progressText) {
    elements.progressText.textContent = message || `${completed} of ${total}`;
  }
}

function setAppleMusicPlaylistButtonsDisabled(disabled, activeButton = null) {
  getAppleMusicExportElements().buttons.forEach((button) => {
    button.disabled = disabled;
    const statusText = button.querySelector(".apple-playlist-button-text small");
    if (!statusText) return;
    if (disabled && button === activeButton) {
      statusText.textContent = "Preparing links…";
      return;
    }
    statusText.textContent = button.dataset.playlistType === "global-top-100"
      ? "Highest-rated songs with at least 3 ratings"
      : "Prepare Apple Music links";
  });
}

function renderAppleMusicPlaylistLinks({ prepared, sourceLabel, sessionSnapshot }) {
  assertPrivateSessionCurrent(sessionSnapshot);
  const elements = getAppleMusicExportElements();
  if (!elements.result) return;
  currentAppleMusicPlaylist = { ...prepared, sourceLabel };
  currentAppleMusicPlaylistSession = sessionSnapshot;
  const count = prepared.tracks.length;

  elements.result.classList.remove("hidden");
  elements.result.innerHTML = `
    <div class="apple-export-success">
      <div class="apple-export-success-icon">♪</div>
      <div>
        <h3>Apple Music links ready</h3>
        <p>
          <strong>${escapeHtml(prepared.playlistName)}</strong> has
          <strong>${count}</strong> track link${count === 1 ? "" : "s"}
          from ${escapeHtml(sourceLabel)}.
        </p>
        <p class="small">
          These links open Apple Music searches. Bank of Music has not created
          or changed a playlist in your Apple Music library.
        </p>
        <div class="apple-playlist-actions">
          <button id="appleMusicSoundiizBtn" type="button">Transfer with Soundiiz</button>
          <button id="appleMusicCopyLinksBtn" type="button">Copy all track links</button>
          <button id="appleMusicShareLinksBtn" type="button" class="secondary-btn">Share track links</button>
        </div>
        <div id="appleMusicSoundiizResult" class="apple-soundiiz-result">
          <p class="small">
            Soundiiz will create a temporary link valid for 24 hours. You review
            the matches and complete the Apple Music transfer there. Lists over
            200 tracks are split into separate, clearly labelled parts.
          </p>
        </div>
      </div>
    </div>
    <details class="apple-playlist-links" open>
      <summary>View ${count} Apple Music link${count === 1 ? "" : "s"}</summary>
      <ol>
        ${prepared.tracks.map((track) => `
          <li>
            <span><strong>${escapeHtml(track.title)}</strong><small>${escapeHtml(track.artist)}</small></span>
            <a href="${escapeHtml(track.appleMusicUrl)}" target="_blank" rel="noopener noreferrer">Open in Apple Music</a>
          </li>
        `).join("")}
      </ol>
    </details>
  `;
}

function formatSoundiizExpiry(expiresAt) {
  const expiry = new Date(Number(expiresAt) * 1000);
  if (!Number.isFinite(Number(expiresAt)) || Number.isNaN(expiry.getTime())) {
    return "within 24 hours";
  }
  return `before ${expiry.toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`;
}

function renderSoundiizTransferLinks(
  links,
  totalParts = links.length,
  errorMessage = "",
  { resultId = "appleMusicSoundiizResult", serviceName = "Apple Music" } = {}
) {
  const result = document.getElementById(resultId);
  if (!result) return;
  const validLinks = Array.isArray(links) ? links : [];
  const partCount = Math.max(Number(totalParts) || 0, validLinks.length);
  const isSplit = partCount > 1;
  const expiry = validLinks.length
    ? formatSoundiizExpiry(Math.min(...validLinks.map((link) => Number(link.expiresAt) || Infinity)))
    : "within 24 hours";

  result.innerHTML = `
    ${validLinks.length ? `
      <div class="apple-soundiiz-ready">
        <strong>${isSplit ? `${validLinks.length} of ${partCount} Soundiiz parts ready` : "Soundiiz transfer ready"}</strong>
        <p class="small">
          Open ${isSplit ? "each part" : "the link"} ${expiry}, review the matches,
          connect ${escapeHtml(serviceName)} and complete ${isSplit ? "each transfer" : "the transfer"} in Soundiiz.
          ${isSplit ? `Each part becomes a separate ${escapeHtml(serviceName)} playlist unless you combine them afterwards.` : ""}
        </p>
        <div class="apple-soundiiz-links">
          ${validLinks.map((link) => `
            <a href="${escapeHtml(link.shareUrl)}" target="_blank" rel="noopener noreferrer">
              ${isSplit ? `Open part ${link.partNumber} of ${partCount}` : "Open in Soundiiz"}
              <small>${link.trackCount} track${link.trackCount === 1 ? "" : "s"}</small>
            </a>
          `).join("")}
        </div>
      </div>
    ` : ""}
    ${errorMessage ? `<p class="apple-soundiiz-error" role="alert">${escapeHtml(errorMessage)}</p>` : ""}
  `;
}

async function createCurrentAppleMusicSoundiizTransfer() {
  if (!currentAppleMusicPlaylist || !window.BOMAppleMusicPlaylist) return;
  const sessionSnapshot = currentAppleMusicPlaylistSession;
  if (!isPrivateSessionCurrent(sessionSnapshot)) {
    resetAppleMusicExportDisplay();
    return;
  }
  const preparedPlaylist = currentAppleMusicPlaylist;
  if (currentAppleMusicPlaylist.soundiizLinks?.length) {
    renderSoundiizTransferLinks(currentAppleMusicPlaylist.soundiizLinks);
    setAppleMusicMessage("Your temporary Soundiiz transfer link is already ready on this page.");
    return;
  }
  const button = document.getElementById("appleMusicSoundiizBtn");
  if (!button || button.disabled) return;
  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = "Creating temporary link…";
  setAppleMusicMessage("Asking Soundiiz to prepare the Apple Music transfer…");

  try {
    const links = await window.BOMAppleMusicPlaylist.createSoundiizImportLinks({
      ...preparedPlaylist,
      onProgress: ({ completed, total }) => {
        if (!isPrivateSessionCurrent(sessionSnapshot)) return;
        updateAppleMusicExportProgress(
          completed,
          total,
          `Created ${completed} of ${total} temporary Soundiiz link${total === 1 ? "" : "s"}.`
        );
      }
    });
    assertPrivateSessionCurrent(sessionSnapshot);
    if (currentAppleMusicPlaylist !== preparedPlaylist) throw stalePrivateSessionError();
    preparedPlaylist.soundiizLinks = links;
    renderSoundiizTransferLinks(links);
    setAppleMusicMessage(
      links.length === 1
        ? "Soundiiz transfer link ready. Open it within 24 hours to complete the Apple Music transfer."
        : `${links.length} Soundiiz transfer parts ready. Open each within 24 hours to complete the Apple Music transfers.`
    );
  } catch (error) {
    if (isStalePrivateSessionError(error) || !isPrivateSessionCurrent(sessionSnapshot)) return;
    const partialLinks = error?.soundiizLinks || [];
    const totalParts = error?.soundiizTotalParts || partialLinks.length;
    const errorMessage = error?.message || "Soundiiz could not prepare the transfer link.";
    renderSoundiizTransferLinks(partialLinks, totalParts, errorMessage);
    setAppleMusicMessage(
      partialLinks.length
        ? `${partialLinks.length} Soundiiz part${partialLinks.length === 1 ? " is" : "s are"} ready, but the remaining link${totalParts - partialLinks.length === 1 ? "" : "s"} could not be prepared. ${errorMessage}`
        : `${errorMessage} The individual Apple Music search links are still available.`
    );
  } finally {
    if (isPrivateSessionCurrent(sessionSnapshot)) {
      button.disabled = false;
      button.textContent = originalLabel;
    }
  }
}

async function copyAppleMusicPlaylistText(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      setAppleMusicMessage("Apple Music track links copied.");
      return;
    } catch {
      // Fall through to a manual copy dialog when clipboard permission is denied.
    }
  }
  prompt("Copy these Apple Music track links:", text);
  setAppleMusicMessage("Copy the Apple Music track links from the dialog.");
}

async function shareCurrentAppleMusicPlaylist() {
  if (!currentAppleMusicPlaylist || !window.BOMAppleMusicPlaylist) return;
  const sessionSnapshot = currentAppleMusicPlaylistSession;
  if (!isPrivateSessionCurrent(sessionSnapshot)) return;
  const outcome = await window.BOMAppleMusicPlaylist.sharePlaylist({
    ...currentAppleMusicPlaylist,
    share: navigator.share
      ? (payload) => navigator.share(payload)
      : null,
    copy: copyAppleMusicPlaylistText
  });
  if (!isPrivateSessionCurrent(sessionSnapshot)) return;
  if (outcome === "shared") {
    setAppleMusicMessage("Apple Music track links shared.");
  }
}

async function prepareAppleMusicPlaylist({
  button,
  playlistName,
  playlistType,
  minimumRating
}) {
  if (!currentUser) {
    setAppleMusicMessage("Please log into Bank of Music first.");
    return;
  }
  const sessionSnapshot = capturePrivateSession();
  if (!window.BOMAppleMusicPlaylist) {
    setAppleMusicMessage("Apple Music playlist links are unavailable.");
    return;
  }

  resetAppleMusicExportDisplay();
  setAppleMusicPlaylistButtonsDisabled(true, button);

  try {
    const isTop100 = playlistType === "global-top-100";
    setAppleMusicMessage(`Preparing "${playlistName}"…`);
    if (!isTop100) await refreshCurrentUserSpotifyRatings();
    assertPrivateSessionCurrent(sessionSnapshot);
    const tracks = isTop100
      ? await getGlobalTop100TracksForSpotify()
      : getCurrentUserRatedTracksForSpotify(minimumRating, sessionSnapshot.userId);
    assertPrivateSessionCurrent(sessionSnapshot);
    const sourceLabel = isTop100
      ? "the BoM Global Top 100"
      : `your ${minimumRating}+ ratings`;

    if (!tracks.length) {
      updateAppleMusicExportProgress(0, 0, "No qualifying tracks yet.");
      setAppleMusicMessage(`No tracks currently qualify for "${playlistName}".`);
      return;
    }

    const prepared = window.BOMAppleMusicPlaylist.preparePlaylist({
      playlistName,
      tracks
    });
    updateAppleMusicExportProgress(
      prepared.tracks.length,
      tracks.length,
      `Prepared ${prepared.tracks.length} Apple Music link${prepared.tracks.length === 1 ? "" : "s"}.`
    );
    renderAppleMusicPlaylistLinks({ prepared, sourceLabel, sessionSnapshot });
    setAppleMusicMessage(
      `Prepared ${prepared.tracks.length} Apple Music track link${prepared.tracks.length === 1 ? "" : "s"} for "${playlistName}".`
    );
  } catch (error) {
    if (isStalePrivateSessionError(error) || !isPrivateSessionCurrent(sessionSnapshot)) return;
    console.error("Apple Music playlist link preparation failed:", error);
    const errorMessage = error?.message || "The Apple Music links could not be prepared.";
    setAppleMusicMessage(errorMessage);
    alert("Apple Music links could not be prepared: " + errorMessage);
  } finally {
    if (isPrivateSessionCurrent(sessionSnapshot)) setAppleMusicPlaylistButtonsDisabled(false);
  }
}

document.querySelectorAll(".apple-playlist-link-btn").forEach((button) => {
  button.addEventListener("click", () => {
    prepareAppleMusicPlaylist({
      button,
      playlistName: String(button.dataset.playlistName || "BoM Playlist"),
      playlistType: button.dataset.playlistType || "personal",
      minimumRating: Number(button.dataset.minimumRating || 0)
    });
  });
});

document.addEventListener("click", (event) => {
  if (event.target.closest?.("#appleMusicSoundiizBtn")) {
    void createCurrentAppleMusicSoundiizTransfer();
  }
  if (event.target.closest?.("#appleMusicCopyLinksBtn")) {
    if (!currentAppleMusicPlaylist || !window.BOMAppleMusicPlaylist) return;
    void copyAppleMusicPlaylistText(
      window.BOMAppleMusicPlaylist.buildShareText(currentAppleMusicPlaylist)
    );
  }
  if (event.target.closest?.("#appleMusicShareLinksBtn")) {
    void shareCurrentAppleMusicPlaylist();
  }
});

/* ============================================================
   AMAZON MUSIC PLAYLIST TRANSFERS
   Reuses the Soundiiz handoff and 200-track splitting used for
   Apple Music. The listener completes every transfer in Soundiiz.
   ============================================================ */

let currentAmazonMusicPlaylist = null;
let currentAmazonMusicPlaylistSession = null;

function getAmazonMusicExportElements() {
  return {
    buttons: Array.from(document.querySelectorAll(".amazon-playlist-link-btn")),
    progress: document.getElementById("amazonMusicExportProgress"),
    progressBar: document.getElementById("amazonMusicProgressBar"),
    progressText: document.getElementById("amazonMusicProgressText"),
    result: document.getElementById("amazonMusicExportResult")
  };
}

function setAmazonMusicMessage(message) {
  const element = document.getElementById("amazonMusicMessage");
  if (element) element.textContent = message || "";
}

function resetAmazonMusicExportDisplay() {
  const elements = getAmazonMusicExportElements();
  currentAmazonMusicPlaylist = null;
  currentAmazonMusicPlaylistSession = null;
  elements.result?.classList.add("hidden");
  if (elements.result) elements.result.innerHTML = "";
  if (elements.progressBar) elements.progressBar.style.width = "0%";
  elements.progress?.classList.add("hidden");
}

function updateAmazonMusicExportProgress(completed, total, message) {
  const elements = getAmazonMusicExportElements();
  const percentage = total ? Math.round((completed / total) * 100) : 0;
  elements.progress?.classList.remove("hidden");
  if (elements.progressBar) {
    elements.progressBar.style.width = `${Math.min(100, percentage)}%`;
  }
  if (elements.progressText) {
    elements.progressText.textContent = message || `${completed} of ${total}`;
  }
}

function setAmazonMusicPlaylistButtonsDisabled(disabled, activeButton = null) {
  getAmazonMusicExportElements().buttons.forEach((button) => {
    button.disabled = disabled;
    const statusText = button.querySelector(".amazon-playlist-button-text small");
    if (!statusText) return;
    if (disabled && button === activeButton) {
      statusText.textContent = "Preparing transfer…";
      return;
    }
    statusText.textContent = button.dataset.playlistType === "global-top-100"
      ? "Highest-rated songs with at least 3 ratings"
      : "Prepare Amazon Music transfer";
  });
}

function renderAmazonMusicPlaylistTransfer({ prepared, sourceLabel, sessionSnapshot }) {
  assertPrivateSessionCurrent(sessionSnapshot);
  const elements = getAmazonMusicExportElements();
  if (!elements.result) return;
  currentAmazonMusicPlaylist = { ...prepared, sourceLabel };
  currentAmazonMusicPlaylistSession = sessionSnapshot;
  const count = prepared.tracks.length;

  elements.result.classList.remove("hidden");
  elements.result.innerHTML = `
    <div class="apple-export-success amazon-export-success">
      <div class="apple-export-success-icon amazon-export-success-icon">a</div>
      <div>
        <h3>Amazon Music transfer ready to prepare</h3>
        <p>
          <strong>${escapeHtml(prepared.playlistName)}</strong> has
          <strong>${count}</strong> track${count === 1 ? "" : "s"}
          from ${escapeHtml(sourceLabel)}.
        </p>
        <p class="small">
          Bank of Music will ask Soundiiz for a temporary handoff link. You will
          review the matches, connect Amazon Music and complete the transfer there.
        </p>
        <div class="apple-playlist-actions">
          <button id="amazonMusicSoundiizBtn" type="button">Transfer with Soundiiz</button>
        </div>
        <div id="amazonMusicSoundiizResult" class="apple-soundiiz-result">
          <p class="small">
            The link is valid for 24 hours. Lists over 200 tracks are split into
            separate, clearly labelled parts with no tracks dropped.
          </p>
        </div>
      </div>
    </div>
  `;
}

async function createCurrentAmazonMusicSoundiizTransfer() {
  if (!currentAmazonMusicPlaylist || !window.BOMAppleMusicPlaylist) return;
  const sessionSnapshot = currentAmazonMusicPlaylistSession;
  if (!isPrivateSessionCurrent(sessionSnapshot)) {
    resetAmazonMusicExportDisplay();
    return;
  }
  const preparedPlaylist = currentAmazonMusicPlaylist;
  const renderOptions = {
    resultId: "amazonMusicSoundiizResult",
    serviceName: "Amazon Music"
  };
  if (currentAmazonMusicPlaylist.soundiizLinks?.length) {
    renderSoundiizTransferLinks(
      currentAmazonMusicPlaylist.soundiizLinks,
      currentAmazonMusicPlaylist.soundiizLinks.length,
      "",
      renderOptions
    );
    setAmazonMusicMessage("Your temporary Soundiiz transfer link is already ready on this page.");
    return;
  }
  const button = document.getElementById("amazonMusicSoundiizBtn");
  if (!button || button.disabled) return;
  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = "Creating temporary link…";
  setAmazonMusicMessage("Asking Soundiiz to prepare the Amazon Music transfer…");

  try {
    const links = await window.BOMAppleMusicPlaylist.createSoundiizImportLinks({
      ...preparedPlaylist,
      destination: window.BOMAppleMusicPlaylist.SOUNDIIZ_AMAZON_MUSIC_DESTINATION,
      onProgress: ({ completed, total }) => {
        if (!isPrivateSessionCurrent(sessionSnapshot)) return;
        updateAmazonMusicExportProgress(
          completed,
          total,
          `Created ${completed} of ${total} temporary Soundiiz link${total === 1 ? "" : "s"}.`
        );
      }
    });
    assertPrivateSessionCurrent(sessionSnapshot);
    if (currentAmazonMusicPlaylist !== preparedPlaylist) throw stalePrivateSessionError();
    preparedPlaylist.soundiizLinks = links;
    renderSoundiizTransferLinks(links, links.length, "", renderOptions);
    setAmazonMusicMessage(
      links.length === 1
        ? "Soundiiz transfer link ready. Open it within 24 hours to complete the Amazon Music transfer."
        : `${links.length} Soundiiz transfer parts ready. Open each within 24 hours to complete the Amazon Music transfers.`
    );
  } catch (error) {
    if (isStalePrivateSessionError(error) || !isPrivateSessionCurrent(sessionSnapshot)) return;
    const partialLinks = error?.soundiizLinks || [];
    const totalParts = error?.soundiizTotalParts || partialLinks.length;
    const errorMessage = error?.message || "Soundiiz could not prepare the transfer link.";
    renderSoundiizTransferLinks(partialLinks, totalParts, errorMessage, renderOptions);
    setAmazonMusicMessage(
      partialLinks.length
        ? `${partialLinks.length} Soundiiz part${partialLinks.length === 1 ? " is" : "s are"} ready, but the remaining link${totalParts - partialLinks.length === 1 ? "" : "s"} could not be prepared. ${errorMessage}`
        : `${errorMessage} Please try the Amazon Music transfer again.`
    );
  } finally {
    if (isPrivateSessionCurrent(sessionSnapshot)) {
      button.disabled = false;
      button.textContent = originalLabel;
    }
  }
}

async function prepareAmazonMusicPlaylist({
  button,
  playlistName,
  playlistType,
  minimumRating
}) {
  if (!currentUser) {
    setAmazonMusicMessage("Please log into Bank of Music first.");
    return;
  }
  const sessionSnapshot = capturePrivateSession();
  if (!window.BOMAppleMusicPlaylist) {
    setAmazonMusicMessage("Amazon Music playlist transfers are unavailable.");
    return;
  }

  resetAmazonMusicExportDisplay();
  setAmazonMusicPlaylistButtonsDisabled(true, button);

  try {
    const isTop100 = playlistType === "global-top-100";
    setAmazonMusicMessage(`Preparing "${playlistName}"…`);
    if (!isTop100) await refreshCurrentUserSpotifyRatings();
    assertPrivateSessionCurrent(sessionSnapshot);
    const tracks = isTop100
      ? await getGlobalTop100TracksForSpotify()
      : getCurrentUserRatedTracksForSpotify(minimumRating, sessionSnapshot.userId);
    assertPrivateSessionCurrent(sessionSnapshot);
    const sourceLabel = isTop100
      ? "the BoM Global Top 100"
      : `your ${minimumRating}+ ratings`;

    if (!tracks.length) {
      updateAmazonMusicExportProgress(0, 0, "No qualifying tracks yet.");
      setAmazonMusicMessage(`No tracks currently qualify for "${playlistName}".`);
      return;
    }

    const prepared = window.BOMAppleMusicPlaylist.preparePlaylist({
      playlistName,
      tracks
    });
    updateAmazonMusicExportProgress(
      prepared.tracks.length,
      tracks.length,
      `Prepared ${prepared.tracks.length} track${prepared.tracks.length === 1 ? "" : "s"} for Soundiiz.`
    );
    renderAmazonMusicPlaylistTransfer({ prepared, sourceLabel, sessionSnapshot });
    setAmazonMusicMessage(
      `Prepared ${prepared.tracks.length} track${prepared.tracks.length === 1 ? "" : "s"} for "${playlistName}".`
    );
  } catch (error) {
    if (isStalePrivateSessionError(error) || !isPrivateSessionCurrent(sessionSnapshot)) return;
    console.error("Amazon Music playlist preparation failed:", error);
    const errorMessage = error?.message || "The Amazon Music transfer could not be prepared.";
    setAmazonMusicMessage(errorMessage);
    alert("Amazon Music transfer could not be prepared: " + errorMessage);
  } finally {
    if (isPrivateSessionCurrent(sessionSnapshot)) setAmazonMusicPlaylistButtonsDisabled(false);
  }
}

document.querySelectorAll(".amazon-playlist-link-btn").forEach((button) => {
  button.addEventListener("click", () => {
    prepareAmazonMusicPlaylist({
      button,
      playlistName: String(button.dataset.playlistName || "BoM Playlist"),
      playlistType: button.dataset.playlistType || "personal",
      minimumRating: Number(button.dataset.minimumRating || 0)
    });
  });
});

document.addEventListener("click", (event) => {
  if (event.target.closest?.("#amazonMusicSoundiizBtn")) {
    void createCurrentAmazonMusicSoundiizTransfer();
  }
});


function renderSpotifyDisconnected(message = "") {
  publishSpotifyConnectionState(false);
  const status =
    getSpotifyElement("spotifyConnectionStatus");

  const account =
    getSpotifyElement("spotifyConnectedAccount");

  const connectButton =
    getSpotifyElement("connectSpotifyBtn");

  const disconnectButton =
    getSpotifyElement("disconnectSpotifyBtn");
	
	const exportPanel =
  getSpotifyElement("spotifyExportPanel");

  if (status) {
    status.classList.remove("spotify-connected");

    status.innerHTML = `
      <div class="spotify-status-dot"></div>

      <div>
        <strong>Spotify not connected</strong>

        <div class="small">
          Connect Spotify to create playlists from your BoM ratings.
        </div>
      </div>
    `;
  }

  if (account) {
    account.innerHTML = "";
    account.classList.add("hidden");
  }

  connectButton?.classList.remove("hidden");
  disconnectButton?.classList.add("hidden");
  exportPanel?.classList.add("hidden");

  setSpotifyMessage(message);
}

function renderSpotifyConnected(spotifyUser) {
  publishSpotifyConnectionState(true);
  const status =
    getSpotifyElement("spotifyConnectionStatus");

  const account =
    getSpotifyElement("spotifyConnectedAccount");

  const connectButton =
    getSpotifyElement("connectSpotifyBtn");

  const disconnectButton =
    getSpotifyElement("disconnectSpotifyBtn");
	
	const exportPanel =
  getSpotifyElement("spotifyExportPanel");

  const displayName =
    spotifyUser?.display_name ||
    spotifyUser?.id ||
    "Spotify user";

  const imageUrl =
    spotifyUser?.images?.[0]?.url || "";

  if (status) {
    status.classList.add("spotify-connected");

    status.innerHTML = `
      <div class="spotify-status-dot"></div>

      <div>
        <strong>Spotify connected</strong>

        <div class="small">
          Ready to create BoM playlists.
        </div>
      </div>
    `;
  }

  if (account) {
    account.classList.remove("hidden");

    account.innerHTML = `
      <div class="spotify-account-card">
        ${
          imageUrl
            ? `
              <img
                src="${escapeHtml(imageUrl)}"
                alt=""
                class="spotify-account-image"
              >
            `
            : `
              <div class="spotify-account-placeholder">
                ♪
              </div>
            `
        }

        <div>
          <div class="small">Connected as</div>

          <strong>${escapeHtml(displayName)}</strong>

          ${
            spotifyUser?.product
              ? `
                <div class="small">
                  ${escapeHtml(spotifyUser.product)} account
                </div>
              `
              : ""
          }
        </div>
      </div>
    `;
  }

  connectButton?.classList.add("hidden");
  disconnectButton?.classList.remove("hidden");
  exportPanel?.classList.remove("hidden");

  setSpotifyMessage("");
}

async function refreshSpotifyConnectionUI() {
  const status =
    getSpotifyElement("spotifyConnectionStatus");

  if (!status) return;

  const accessToken =
    await getValidSpotifyAccessToken();

  if (!accessToken) {
    renderSpotifyDisconnected();

    return;
  }

  status.innerHTML = `
    <div class="spotify-status-dot"></div>

    <div>
      <strong>Checking Spotify connection…</strong>
    </div>
  `;

  try {
    const spotifyUser =
      await getSpotifyCurrentUser();

    renderSpotifyConnected(spotifyUser);
	} catch (error) {
  console.error(
    "Spotify account lookup failed",
    error
  );

  const errorMessage =
    error?.message ||
    "Spotify account lookup failed.";

  /*
    Do not delete the tokens while diagnosing this.
    The token exchange has already succeeded.
  */
  renderSpotifyDisconnected(
    "Spotify account check failed: " +
    errorMessage
  );

  alert(
    "Spotify account check failed: " +
    errorMessage
  );
}
}

function disconnectSpotify() {
  clearSpotifyTokens();

  renderSpotifyDisconnected(
    "Spotify disconnected."
  );
}

function cleanSpotifyCallbackUrl() {
  const url = new URL(window.location.href);

  [
    "code",
    "state",
    "error",
    "error_description"
  ].forEach((parameter) => {
    url.searchParams.delete(parameter);
  });

  window.history.replaceState(
    {},
    document.title,
    url.toString()
  );
}

async function handleSpotifyAuthorizationCallback() {
  const liveParams =
    new URLSearchParams(window.location.search);

  let preservedCallback = null;

  const preservedValue = sessionStorage.getItem(
    "bom_spotify_pending_callback"
  );

  if (preservedValue) {
    try {
      preservedCallback =
        JSON.parse(preservedValue);
    } catch {
      preservedCallback = null;
    }
  }

  const code =
    preservedCallback?.code ||
    liveParams.get("code") ||
    "";

  const returnedState =
    preservedCallback?.state ||
    liveParams.get("state") ||
    "";

  const spotifyError =
    preservedCallback?.error ||
    liveParams.get("error") ||
    "";

  const spotifyErrorDescription =
    preservedCallback?.errorDescription ||
    liveParams.get("error_description") ||
    "";

  const expectedState =
    preservedCallback?.expectedState ||
    localStorage.getItem(
      SPOTIFY_STORAGE_KEYS.state
    ) ||
    "";

  if (!code && !spotifyError) {
    return false;
  }

  restoreContextualMusicSettingsAfterSpotify();
  showOnlySection("settingsSection");
  syncMusicSettingsReturnControl();

  if (spotifyError) {
    sessionStorage.removeItem(
      "bom_spotify_pending_callback"
    );

    cleanSpotifyCallbackUrl();

    renderSpotifyDisconnected(
      spotifyError === "access_denied"
        ? "Spotify connection was cancelled."
        : (
            spotifyErrorDescription ||
            "Spotify could not be connected."
          )
    );

    return true;
  }

  if (
    !returnedState ||
    !expectedState ||
    returnedState !== expectedState
  ) {
    sessionStorage.removeItem(
      "bom_spotify_pending_callback"
    );

    cleanSpotifyCallbackUrl();

    clearSpotifyTokens();

    renderSpotifyDisconnected(
      "Spotify security check failed. Please connect again."
    );

    return true;
  }

  try {
    setSpotifyMessage(
      "Completing Spotify connection…"
    );

    /*
      The Supabase invocation should appear when this
      function calls exchangeSpotifyCodeForTokens().
    */
    await exchangeSpotifyCodeForTokens(code);

    sessionStorage.removeItem(
      "bom_spotify_pending_callback"
    );

    cleanSpotifyCallbackUrl();

    await refreshSpotifyConnectionUI();

    setSpotifyMessage(
      "Spotify connected successfully."
    );

    return true;
  } catch (error) {
    console.error(
      "Spotify callback failed",
      error
    );

    const errorMessage =
      error?.message ||
      "Spotify could not be connected.";

    sessionStorage.removeItem(
      "bom_spotify_pending_callback"
    );

    cleanSpotifyCallbackUrl();

    clearSpotifyTokens();

    renderSpotifyDisconnected(
      "Connection failed: " + errorMessage
    );

    alert(
      "Spotify connection failed: " +
      errorMessage
    );

    return true;
  }
}

getSpotifyElement("connectSpotifyBtn")
  ?.addEventListener("click", connectSpotify);

getSpotifyElement("disconnectSpotifyBtn")
  ?.addEventListener("click", disconnectSpotify);

topNavButtons.forEach((button) => {
  if (button.dataset.target !== "settingsSection") {
    return;
  }

  button.addEventListener("click", () => {
    syncListeningServiceControls(getPreferredListeningService());
    refreshSpotifyConnectionUI();
  });
});

handleSpotifyAuthorizationCallback()
  .then((handledCallback) => {
    if (!handledCallback) {
      refreshSpotifyConnectionUI();
    }
  })
  .catch((error) => {
    console.error(
      "Spotify startup failed",
      error
    );
  });

supabaseClient.auth.onAuthStateChange((event, session) => {

  const previousUserId = setCurrentUser(session ? session.user : null);
  const sessionSnapshot = capturePrivateSession();

  if (passwordRecovery?.handleAuthEvent(event, session)) {
    void reconcilePrivateRatingSession(previousUserId).catch(handleCatalogueLoadFailure);
    return;
  }

  reconcilePrivateRatingSession(previousUserId)
    .then(() => ensureUserProfile())
    .then(() => {
      if (!isPrivateSessionCurrent(sessionSnapshot)) return false;
      updateSessionUI();
      return refreshDiscoverUI();
    })
    .catch(handleCatalogueLoadFailure);

});




/* ============================================================
   v29 SOCIAL UPGRADE
   Real share links, public user profiles, handle editing,
   follower/following counts and follow/unfollow controls.
   Requires the v29 SQL setup file.
   ============================================================ */

function cleanHandle(value) {
  return String(value || "")
    .trim()
    .replace(/^@+/, "")
    .toLowerCase()
    .replace(/[^a-z0-9_\.]/g, "")
    .slice(0, 24);
}

function getProfileShareUrl(handle = currentProfile?.handle) {
  const url = new URL(window.location.href);
  url.searchParams.delete("share");
  url.searchParams.delete("id");
  url.searchParams.delete("title");
  url.searchParams.delete("artist");
  url.searchParams.set("profile", cleanHandle(handle));
  return url.toString();
}

function getSelectedShareUrl() {
  return buildShareUrl(selectedItem);
}

async function copyTextToClipboard(text, successMessage = "Copied.") {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      prompt("Copy this link:", text);
    }
    setMessage(globalSearchMessage, successMessage);
    return true;
  } catch (error) {
    prompt("Copy this link:", text);
    return false;
  }
}

async function getFollowerCounts(profileId) {
  if (!profileId) return { followers: 0, following: 0, isFollowing: false };
  const sessionSnapshot = capturePrivateSession();

  let followers = 0;
  let following = 0;
  let isFollowing = false;

  try {
    const { count: followerCount } = await supabaseClient
      .from("user_follows")
      .select("id", { count: "exact", head: true })
      .eq("following_id", profileId);
    followers = followerCount || 0;
  } catch {}

  try {
    const { count: followingCount } = await supabaseClient
      .from("user_follows")
      .select("id", { count: "exact", head: true })
      .eq("follower_id", profileId);
    following = followingCount || 0;
  } catch {}

  try {
    if (sessionSnapshot.userId && sessionSnapshot.userId !== profileId) {
      const { data } = await supabaseClient
        .from("user_follows")
        .select("id")
        .eq("follower_id", sessionSnapshot.userId)
        .eq("following_id", profileId)
        .maybeSingle();
      if (isPrivateSessionCurrent(sessionSnapshot)) isFollowing = Boolean(data);
    }
  } catch {}

  return { followers, following, isFollowing };
}

async function findProfileByHandle(handle) {
  const clean = cleanHandle(handle);
  if (!clean) return null;

  const { data, error } = await supabaseClient
    .from("public_member_profiles")
    .select("id, handle, member_number, is_founding_member")
    .eq("handle", clean)
    .maybeSingle();

  if (error) {
    setMessage(globalSearchMessage, error.message);
    return null;
  }
  return data || null;
}

async function updateCurrentUserHandle() {
  if (!currentUser) return;
  const sessionSnapshot = capturePrivateSession();
  const input = document.getElementById("profileHandleInput");
  const newHandle = cleanHandle(input?.value || "");

  if (!newHandle || newHandle.length < 3) {
    setMessage(globalSearchMessage, "Handle must be at least 3 characters.");
    return;
  }

  const { data, error } = await supabaseClient
    .from("profiles")
    .update({ handle: newHandle })
    .eq("id", sessionSnapshot.userId)
    .select("id, handle, member_number, created_at, is_admin, birth_year, is_founding_member, public_top_albums_enabled")
    .single();

  if (error) {
    setMessage(globalSearchMessage, error.message);
    return;
  }

  if (!isPrivateSessionCurrent(sessionSnapshot)) return;

  currentProfile = data;
  updateSessionUI();
  renderProfileModalContent();
  setMessage(globalSearchMessage, "Handle updated.");
}

async function followProfile(profileId) {
  if (!currentUser) {
    setMessage(globalSearchMessage, "Please log in first.");
    return;
  }
  const sessionSnapshot = capturePrivateSession();
  if (!profileId || profileId === sessionSnapshot.userId) return;

  const { error } = await supabaseClient
    .from("user_follows")
    .upsert([{ follower_id: sessionSnapshot.userId, following_id: profileId }], {
      onConflict: "follower_id,following_id"
    });

  if (error) {
    setMessage(globalSearchMessage, error.message);
    return;
  }

  if (!isPrivateSessionCurrent(sessionSnapshot)) return;

  setMessage(globalSearchMessage, "Profile followed.");
  await openPublicProfileById(profileId);
}

async function unfollowProfile(profileId) {
  if (!currentUser || !profileId) return;
  const sessionSnapshot = capturePrivateSession();

  const { error } = await supabaseClient
    .from("user_follows")
    .delete()
    .eq("follower_id", sessionSnapshot.userId)
    .eq("following_id", profileId);

  if (error) {
    setMessage(globalSearchMessage, error.message);
    return;
  }

  if (!isPrivateSessionCurrent(sessionSnapshot)) return;

  setMessage(globalSearchMessage, "Profile unfollowed.");
  await openPublicProfileById(profileId);
}

async function openPublicProfileById(profileId) {
  const { data, error } = await supabaseClient
    .from("public_member_profiles")
    .select("id, handle, member_number, is_founding_member")
    .eq("id", profileId)
    .maybeSingle();

  if (error) {
    console.error("Public profile lookup failed:", error);
    alert("Could not open profile: " + error.message);
    return;
  }

  if (!data) {
    alert("Profile not found.");
    return;
  }

  await renderPublicProfile(data);
}

window.openPublicProfileById = openPublicProfileById;


async function openPublicProfileByHandle(handle) {
  const profile = await findProfileByHandle(handle);
  if (!profile) {
    setMessage(globalSearchMessage, "Profile not found.");
    return;
  }
  await renderPublicProfile(profile);
}

async function renderPublicProfile(profile) {
  if (!profileModal || !profile) return;
  const sessionSnapshot = capturePrivateSession();

  const counts = await getFollowerCounts(profile.id);
  if (!isPrivateSessionCurrent(sessionSnapshot)) return;
  const isOwnProfile = sessionSnapshot.userId && profile.id === sessionSnapshot.userId;
  const displayHandle = profile.handle ? `@${String(profile.handle).replace(/^@+/, "")}` : "Unknown member";
  const profileUrl = getProfileShareUrl(profile.handle);

  let albumRows = [];
  try {
    const { data } = await supabaseClient.rpc("get_public_profile_top_albums", {
      p_profile_id: profile.id
    });
    albumRows = data || [];
  } catch {}

  if (!isPrivateSessionCurrent(sessionSnapshot)) return;

  const topAlbums = albumRows
    .map((ratingRow) => {
      const album = allAlbums.find((item) => Number(item.id) === Number(ratingRow.album_id));
      return album ? { album, rating: Number(ratingRow.rating) } : null;
    })
    .filter(Boolean);

  profileModal.innerHTML = `
    <div class="profile-modal-backdrop" data-profile-close="true"></div>
    <div class="profile-card-panel" role="dialog" aria-modal="true" aria-label="Public profile">
      <div class="profile-card-header">
        <div>
          <div class="profile-kicker">Bank of Music profile</div>
          <h2>${escapeHtml(displayHandle)}${window.BOMEarlyAccess?.badge(profile.is_founding_member) || ""}</h2>
          <p>Member ${profile.member_number ? `#${escapeHtml(profile.member_number)}` : "number pending"}</p>
        </div>
        <button type="button" class="profile-close-btn" data-profile-close="true">×</button>
      </div>

      <div class="profile-stats-grid">
        <div class="profile-stat-card"><div class="profile-stat-number">${counts.followers}</div><div class="profile-stat-label">Followers</div></div>
        <div class="profile-stat-card"><div class="profile-stat-number">${counts.following}</div><div class="profile-stat-label">Following</div></div>
        <div class="profile-stat-card"><div class="profile-stat-number">${topAlbums.length}</div><div class="profile-stat-label">Top albums shown</div></div>
      </div>

      <div class="profile-actions-row">
        ${!isOwnProfile && currentUser ? `
          <button type="button" class="secondary-btn ${counts.isFollowing ? "danger-btn" : ""}" data-profile-${counts.isFollowing ? "unfollow" : "follow"}="${profile.id}">
            ${counts.isFollowing ? "Unfollow" : "Follow"}
          </button>
        ` : ""}
        <button type="button" class="secondary-btn" data-profile-copy-link="${escapeHtml(profileUrl)}">Copy profile link</button>
      </div>

      <section class="bom-trophy-showcase" data-trophy-showcase hidden></section>
      <div class="profile-section-title">Top rated albums</div>
      <div class="profile-top-albums"> 
        ${topAlbums.length ? topAlbums.map((item, index) => `
          <div class="profile-album-row" data-profile-album-id="${item.album.id}">
            <div class="profile-album-rank">${index + 1}</div>
            <div class="profile-album-cover-wrap">${getAlbumCoverMarkup(getAlbumArtworkUrl(item.album), `${item.album.title} cover`)}</div>
            <div class="profile-album-main">
              <div class="profile-album-title">${escapeHtml(item.album.title)}</div>
              <div class="profile-album-artist">${escapeHtml(item.album.artist || "")}</div>
            </div>
            <div class="profile-album-rating">${isStageOnePresentation() ? "" : "⭐ "}${item.rating}/10</div>
          </div>
        `).join("") : `<p class="small">This member has not shared a public top ten.</p>`}
      </div>
      <div class="profile-help-note">Top-ten album sharing is optional and private by default. When a member opts in, only up to 10 top-rated albums and their exact scores are shown; all other rating history stays private.</div>
    </div>
  `;

  /*
  Record exactly when the profile appeared.

  Mobile Safari can reuse the opening tap on newly rendered
  content, so album links are temporarily locked.
*/
profileOpenedAt = Date.now();

profileModal.classList.remove("hidden");
profileModal.setAttribute("aria-hidden", "false");
document.body.classList.add("profile-open");

profileModal.scrollTop = 0;

const profilePanel = profileModal.querySelector(".profile-card-panel");
void window.BOMAchievements?.addShowcase(profile.id,profileModal.querySelector("[data-trophy-showcase]"));

if (profilePanel) {
  profilePanel.scrollTop = 0;
}
}

async function renderProfileSocialExtras() {
  if (!profileModal || !currentUser || !currentProfile) return;
  const sessionSnapshot = capturePrivateSession();
  const profile = currentProfile;
  const panel = profileModal.querySelector(".profile-card-panel");
  if (!panel || panel.querySelector(".profile-social-panel")) return;

  const counts = await getFollowerCounts(sessionSnapshot.userId);
  if (!isPrivateSessionCurrent(sessionSnapshot) || currentProfile !== profile) return;
  const profileUrl = getProfileShareUrl(profile.handle);

  const socialPanel = document.createElement("div");
  socialPanel.className = "profile-social-panel";
  socialPanel.innerHTML = `
    <div class="profile-section-title">Profile and followers</div>
    <div class="profile-social-grid">
      <div class="profile-stat-card"><div class="profile-stat-number">${counts.followers}</div><div class="profile-stat-label">Followers</div></div>
      <div class="profile-stat-card"><div class="profile-stat-number">${counts.following}</div><div class="profile-stat-label">Following</div></div>
    </div>

    <div class="profile-edit-row">
      <input id="profileHandleInput" value="${escapeHtml(profile.handle || "")}" placeholder="Choose a handle" maxlength="24">
      <button id="profileUpdateHandleBtn" type="button">Update handle</button>
    </div>

    <div class="profile-edit-row">
      <input id="profileFindHandleInput" placeholder="Find a user by handle">
      <button id="profileFindHandleBtn" type="button" class="secondary-btn">Find user</button>
      <button id="profileCopyMyLinkBtn" type="button" class="secondary-btn" data-profile-copy-link="${escapeHtml(profileUrl)}">Copy my profile link</button>
      <button type="button" class="secondary-btn" data-open-profile-sharing-settings="true">Sharing settings</button>
    </div>
  `;

  const help = panel.querySelector(".profile-help-note");
  if (help) panel.insertBefore(socialPanel, help);
  else panel.appendChild(socialPanel);
}

const originalRenderProfileModalContentV29 = renderProfileModalContent;
renderProfileModalContent = function() {
  originalRenderProfileModalContentV29();
  setTimeout(renderProfileSocialExtras, 0);
};

function buildSelectedSharePanel(item) {
  if (!item || (item.type !== "album" && item.type !== "song")) return "";
  return `
    <div class="selected-share-panel">
      <div>
        <div class="selected-share-title">Send this ${escapeHtml(item.type)} to a friend</div>
        <div class="selected-share-subtitle">Creates a shareable Bank of Music link they can open and rate.</div>
      </div>
      <button id="shareSelectedItemBtn" class="send-to-friend-btn" type="button" aria-describedby="shareSelectedItemStatus">Send</button>
      <span id="shareSelectedItemStatus" class="selected-share-status" data-share-status role="status" aria-live="polite"></span>
    </div>
  `;
}

async function handleIncomingProfileLink() {
  const params = new URLSearchParams(window.location.search);
  const profileHandle = params.get("profile");
  if (!profileHandle) return;
  await openPublicProfileByHandle(profileHandle);
}

document.addEventListener("click", async (event) => {
  const followBtn = event.target.closest("[data-profile-follow]");
  if (followBtn) {
    await followProfile(followBtn.dataset.profileFollow);
    return;
  }

  const unfollowBtn = event.target.closest("[data-profile-unfollow]");
  if (unfollowBtn) {
    await unfollowProfile(unfollowBtn.dataset.profileUnfollow);
    return;
  }

  const copyProfileBtn = event.target.closest("[data-profile-copy-link]");
  if (copyProfileBtn) {
    await copyTextToClipboard(copyProfileBtn.dataset.profileCopyLink, "Profile link copied.");
    return;
  }

  if (event.target.closest("#profileUpdateHandleBtn")) {
    await updateCurrentUserHandle();
    return;
  }

  if (event.target.closest("#profileFindHandleBtn")) {
    const handle = document.getElementById("profileFindHandleInput")?.value || "";
    await openPublicProfileByHandle(handle);
    return;
  }

  if (event.target.closest("[data-open-profile-sharing-settings]")) {
    closeProfileModal();
    showOnlySection("settingsSection");
    syncPublicTopAlbumsSharingControls();
    document.getElementById("publicTopAlbumsToggle")?.focus();
    return;
  }
});

document.addEventListener("click", async (event) => {

  const chartRow = event.target.closest(".chart-row");
  if (!chartRow) return;
  document.body.style.cursor = "wait";

  event.preventDefault();

  const itemType = chartRow.dataset.chartType;
  const itemId = Number(chartRow.dataset.chartId);

  if (itemType === "album") {
    const { data: album, error } = await supabaseClient
      .from("albums")
      .select("*")
      .eq("id", itemId)
      .single();

    if (error || !album) {
      alert("Could not open album.");
      return;
    }

    selectedItem = {
      type: "album",
      title: album.title,
      artist: album.artist,
      externalId: album.external_id || "",
      releaseDate: album.original_release_date || album.release_date || "",
      coverUrl: getAlbumArtworkUrl(album),
      savedAlbumId: album.id
    };
  }

  if (itemType === "song") {
    const { data: song, error } = await supabaseClient
      .from("songs")
      .select("*")
      .eq("id", itemId)
      .single();

    if (error || !song) {
      alert("Could not open song.");
      return;
    }

    selectedItem = {
      type: "song",
      title: song.title,
      artist: song.artist,
      externalId: song.external_id || "",
      savedSongId: song.id
    };
  }

  showOnlySection("detailSection");

  

await renderSelectedItem();
  document.body.style.cursor = "default";
window.scrollTo({ top: 0, behavior: "smooth" });
});



/* ============================================================
   v32 PRODUCTION APP POLISH
   - modular CSS-compatible section transitions
   - sticky player deep-link awareness
   - swipe between albums in selected view
   - real browser URLs for selected albums/songs
   ============================================================ */

function getItemDeepLinkUrl(item = selectedItem) {
  if (!item || !["album", "song", "artist"].includes(item.type)) return window.location.pathname;
  const url = new URL(window.location.href);
  url.searchParams.set("share", item.type);
  if (item.externalId) url.searchParams.set("id", item.externalId);
  if (item.releaseGroupId) url.searchParams.set("releaseGroup", item.releaseGroupId);
  if (item.savedAlbumId) url.searchParams.set("albumId", item.savedAlbumId);
  if (item.savedSongId) url.searchParams.set("songId", item.savedSongId);
  if (item.title || item.name) url.searchParams.set("title", item.title || item.name || "");
  if (item.artist || item.name) url.searchParams.set("artist", item.artist || item.name || "");
  if (item.releaseDate) url.searchParams.set("date", item.releaseDate);
  if (item.coverUrl) url.searchParams.set("cover", item.coverUrl);
  return url.toString();
}

function updateRealShareLinkState(item = selectedItem) {
  if (!item || !["album", "song", "artist"].includes(item.type)) return;
  const nextUrl = getItemDeepLinkUrl(item);
  if (nextUrl && nextUrl !== window.location.href) {
    window.history.replaceState({
      ...(window.history.state || {}),
      bomShare: true,
      itemType: item.type
    }, "", nextUrl);
  }
}

function clearRealShareLinkState() {
  const url = new URL(window.location.href);
  ["share", "id", "releaseGroup", "albumId", "songId", "title", "artist", "date", "cover", "release"].forEach((key) => url.searchParams.delete(key));
  window.history.replaceState({ bomHome: true }, "", url.toString());
}

function applySectionTransition(targetId) {
  document.body.classList.add("bom-is-transitioning");
  ["searchSection", "recommendationsSection", "settingsSection", "librarySection", "detailSection", "chartsSection", "adminSection"].forEach((id) => {
    const section = document.getElementById(id);
    if (!section) return;
    section.classList.add("bom-page");
    section.classList.toggle("bom-page-active", !section.classList.contains("hidden"));
  });
  setTimeout(() => document.body.classList.remove("bom-is-transitioning"), 260);
}

function getAlbumSwipeCandidates() {
  if (!selectedItem || selectedItem.type !== "album") return [];
  const artistKey = normaliseCompare(selectedItem.artist || "");
  const saved = allAlbums
    .filter((album) => normaliseCompare(album.artist) === artistKey)
    .map((album) => ({
      type: "album",
      title: album.title,
      artist: album.artist,
      externalId: album.external_id || "",
      releaseGroupId: album.release_group_id || album.releaseGroupId || "",
      releaseDate: album.original_release_date || album.release_date || "",
      coverUrl: getAlbumArtworkUrl(album),
      savedAlbumId: album.id,
      artistId: album.artist_id || selectedItem.artistId || ""
    }));

  let remote = [];
  try { remote = JSON.parse(selectedItemDetail?.dataset?.artistAlbums || "[]") || []; } catch { remote = []; }

  const combined = [...saved, ...remote]
    .filter((album) => album && normaliseCompare(album.artist || selectedItem.artist || "") === artistKey)
    .sort((a, b) => String(a.releaseDate || "9999").localeCompare(String(b.releaseDate || "9999")));

  const seen = new Set();
  return combined.filter((album) => {
    const key = album.savedAlbumId ? `saved:${album.savedAlbumId}` : album.externalId ? `ext:${album.externalId}` : album.releaseGroupId ? `rg:${album.releaseGroupId}` : `name:${normaliseCompare(album.title)}:${album.releaseDate || ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function getCurrentAlbumSwipeIndex(albums) {
  if (!selectedItem || !albums.length) return -1;
  return albums.findIndex((album) =>
    (selectedItem.savedAlbumId && album.savedAlbumId && Number(album.savedAlbumId) === Number(selectedItem.savedAlbumId)) ||
    (selectedItem.externalId && album.externalId && album.externalId === selectedItem.externalId) ||
    (selectedItem.releaseGroupId && album.releaseGroupId && album.releaseGroupId === selectedItem.releaseGroupId) ||
    (normaliseCompare(album.title) === normaliseCompare(selectedItem.title) && normaliseCompare(album.artist) === normaliseCompare(selectedItem.artist))
  );
}

async function swipeToAdjacentAlbum(direction) {
  const albums = getAlbumSwipeCandidates();
  if (albums.length < 2) return;
  const currentIndex = getCurrentAlbumSwipeIndex(albums);
  const safeIndex = currentIndex >= 0 ? currentIndex : 0;
  const nextIndex = (safeIndex + direction + albums.length) % albums.length;
  selectedItem = { ...albums[nextIndex], type: "album" };
  triggerSelectedArtistEasterEgg(selectedItem);
  await renderSelectedItem();
  showOnlySection("detailSection");
}

function bindSelectedAlbumSwipe() {
  if (!selectedItemDetail || selectedItemDetail.dataset.v32SwipeReady === "true") return;
  selectedItemDetail.dataset.v32SwipeReady = "true";
  let startX = 0;
  let startY = 0;
  let started = false;
  selectedItemDetail.addEventListener("pointerdown", (event) => {
    if (!selectedItem || selectedItem.type !== "album") return;
    if (event.target.closest("button, input, textarea, select, .star-option, .bom-carousel, .bom-v1-recommendation-carousel, a")) return;
    started = true;
    startX = event.clientX;
    startY = event.clientY;
  }, { passive: true });
  selectedItemDetail.addEventListener("pointerup", async (event) => {
    if (!started) return;
    started = false;

    if (
      Date.now() -
        lastMusicProviderInteractionAt <
      2200
    ) {
      return;
    }
    const dx = event.clientX - startX;
    const dy = event.clientY - startY;
    if (Math.abs(dx) < 90 || Math.abs(dx) < Math.abs(dy) * 1.35) return;
    selectedItemDetail.classList.add(dx < 0 ? "swipe-next" : "swipe-prev");
    await swipeToAdjacentAlbum(dx < 0 ? 1 : -1);
    setTimeout(() => selectedItemDetail.classList.remove("swipe-next", "swipe-prev"), 260);
  });
}


const originalShowOnlySectionV32 = showOnlySection;
showOnlySection = function(targetId, options) {
  originalShowOnlySectionV32(targetId, options);
  applySectionTransition(targetId);
  if (targetId === "searchSection") clearRealShareLinkState();
  if (targetId === "settingsSection") {
    syncMusicSettingsReturnControl();
    syncPublicTopAlbumsSharingControls();
  }
  setTimeout(() => {
    if (typeof updateSendToFriendVisibility === "function") updateSendToFriendVisibility();
    bindSelectedAlbumSwipe();
    activateCarousels(document);
  }, 0);
};

const originalUpdateStickyPlayerV32 = updateStickyPlayer;
updateStickyPlayer = function(item = selectedItem) {
  originalUpdateStickyPlayerV32(item);
  if (item && ["album", "song", "artist"].includes(item.type)) updateRealShareLinkState(item);
  const shareBtn = document.getElementById("stickyPlayerShareBtn");
  if (shareBtn) shareBtn.classList.toggle("hidden", !(item && (item.type === "album" || item.type === "song")));
};

document.getElementById("stickyPlayerOpenBtn")?.addEventListener("click", () => {
  if (selectedItem) showOnlySection("detailSection");
});

document.getElementById("stickyPlayerShareBtn")?.addEventListener("click", async (event) => {
  event.stopPropagation();
  if (selectedItem && (selectedItem.type === "album" || selectedItem.type === "song")) await shareSelectedItem();
});

window.toggleReviewEditor = function () {
  const editor = document.getElementById("reviewEditor");
  if (!editor) return;
  editor.classList.toggle("hidden");
};

window.addEventListener("popstate", async (event) => {
  if (!isStageOnePresentation() && event.state?.bomMemberAlbumSearch &&
      restoreMemberAlbumSearch(event.state.query)) return;
  if (event.state?.bomQuickRate) {
    selectedItem = null;
    await openQuickRate(event.state.bomQuickRate, {
      collectionHistoryOwned: Boolean(event.state.bomQuickRateCollectionView)
    });
    return;
  }
  document.getElementById("bomQuickRate")?.close();
  if (event.state?.bomQuickRateCollectionView && event.state.bomQuickRateCollection === "uk-number-ones") {
    await openUKNumberOnesCollection({ fromHistory: true });
    return;
  }
  if (isStageOnePresentation() && event.state?.bomQuickRateTrack) {
    const song = allSongs.find((item) => Number(item.id) === Number(event.state.bomQuickRateSongId));
    if (song) {
      await openSongDetail(song, null, { force: true });
      showOnlySection("detailSection");
      return;
    }
  }
  if (isStageOnePresentation() && event.state?.bomQuickRateArtist && event.state.bomQuickRateArtistName) {
    const artistName = String(event.state.bomQuickRateArtistName);
    const artistId = String(event.state.bomQuickRateArtistId || "");
    const artistToken = String(event.state.bomQuickRateArtistToken || "");
    const isCurrentArtistDestination = () => {
      const state = window.history.state;
      return Boolean(state?.bomQuickRateArtist)
        && String(state.bomQuickRateArtistName || "") === artistName
        && String(state.bomQuickRateArtistId || "") === artistId
        && (!artistToken || String(state.bomQuickRateArtistToken || "") === artistToken);
    };
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    if (!isCurrentArtistDestination()) return;
    await window.openArtistPage(artistName, artistId);
    if (!isCurrentArtistDestination()) return;
    showOnlySection("detailSection");
    return;
  }
  if (isStageOnePresentation() && event.state?.bomNumberOneTrack) {
    const song = allSongs.find((item) => Number(item.id) === Number(event.state.bomNumberOneSongId));
    if (song) {
      await openSongDetail(song, null, { force: true });
      showOnlySection("detailSection");
      return;
    }
  }
  if (isStageOnePresentation() && event.state?.bomDiscover) {
    selectedItem = null;
    showOnlySection("recommendationsSection");
    renderRecommendations();
    window.requestAnimationFrame(() => window.scrollTo({ top: Number(event.state.scrollY || 0), behavior: "auto" }));
    return;
  }
  await handleIncomingShareLink();
});

window.addEventListener("click", (event) => {
  if (event.target.closest('[data-bom-action="retry-album-import"]')) {
    if (selectedItem?.type !== "album") return;
    if (selectedItem.catalogueAutoAddRetryAt > Date.now()) return;
    delete selectedItem.catalogueAutoAddStarted;
    delete selectedItem.catalogueAutoAddStatus;
    delete selectedItem.catalogueAutoAddReason;
    delete selectedItem.catalogueAutoAddRetryAt;
    delete selectedItem.catalogueAutoAddRetryable;
    void renderSelectedItem();
    return;
  }
  if (event.target.closest('[data-bom-action="retry-album"]')) void renderSelectedItem();
});



/* ============================================================
   v33: profile average rating + admin add album/add tracks
   ============================================================ */

function getAverageRatingGivenForCurrentUserV33() {
  if (!currentUser) return null;
  const albumRatings = allAlbumRatings
    .filter((row) => row.user_id === currentUser.id)
    .map((row) => Number(row.rating))
    .filter((value) => !Number.isNaN(value));
  const trackRatings = allSongRatings
    .filter((row) => row.user_id === currentUser.id)
    .map((row) => Number(row.rating))
    .filter((value) => !Number.isNaN(value));
  const ratings = [...albumRatings, ...trackRatings];
  if (!ratings.length) return null;
  const average = ratings.reduce((sum, value) => sum + value, 0) / ratings.length;
  return { average, count: ratings.length };
}

function renderProfileModalContent() {
  if (!profileModal || !currentUser) return;
  const cleanHandle = currentProfile?.handle ? String(currentProfile.handle).replace(/^@+/, "") : "";
  const displayHandle = cleanHandle ? `@${cleanHandle}` : currentUser.email;
  const memberNumber = currentProfile?.member_number ? `#${currentProfile.member_number}` : "Pending";
  const albumsRated = getAlbumsRatedCountForCurrentUser();
  const songsRated = getSongsRatedCountForCurrentUser();
  const artistsFollowed = followedArtists.length;
  const averageRatingGiven = getAverageRatingGivenForCurrentUserV33();
  const topAlbums = getTopRatedAlbumsForCurrentUser(10);
  profileModal.innerHTML = `
    <div class="profile-modal-backdrop" data-profile-close="true"></div>
    <div class="profile-card-panel" role="dialog" aria-modal="true" aria-label="Profile statistics">
      <div class="profile-card-header">
        <div>
          <div class="profile-kicker">Bank of Music profile</div>
          <h2>${escapeHtml(displayHandle)}${window.BOMEarlyAccess?.badge(currentProfile?.is_founding_member) || ""}</h2>
          <p>Member ${escapeHtml(memberNumber)}</p>
<button type="button" id="editHandleBtn" class="secondary-btn">Edit handle</button>
<button type="button" class="secondary-btn" data-trophy-open data-bom-trophy-entry ${window.BOMAchievements?.isAvailable() ? "" : "hidden"}>My Trophy Room</button>

<button type="button"
        id="logoutProfileBtn"
        class="secondary-btn"
        style="margin-left:10px;">
    Logout
</button>
		  
        </div>
        <button type="button" class="profile-close-btn" data-profile-close="true">×</button>
      </div>
      <div class="profile-stats-grid profile-stats-grid-v33">
        <div class="profile-stat-card"><div class="profile-stat-number">${albumsRated}</div><div class="profile-stat-label">Albums rated</div></div>
        <div class="profile-stat-card"><div class="profile-stat-number">${songsRated}</div><div class="profile-stat-label">Tracks rated</div></div>
        <div class="profile-stat-card"><div class="profile-stat-number">${artistsFollowed}</div><div class="profile-stat-label">Artists followed</div></div>
        <div class="profile-stat-card profile-stat-card-wide"><div class="profile-stat-number">${averageRatingGiven ? averageRatingGiven.average.toFixed(1) : "—"}</div><div class="profile-stat-label">Average rating given${averageRatingGiven ? ` (${averageRatingGiven.count} ratings)` : ""}</div></div>
      </div>
      <div class="profile-section-title">Top 10 rated albums</div>
      <div class="profile-top-albums">
        ${topAlbums.length ? topAlbums.map((item, index) => `
          <div class="profile-album-row" data-profile-album-id="${item.album.id}">
            <div class="profile-album-rank">${index + 1}</div>
            <div class="profile-album-cover-wrap">${getAlbumCoverMarkup(getAlbumArtworkUrl(item.album), `${item.album.title} cover`)}</div>
            <div class="profile-album-main"><div class="profile-album-title">${escapeHtml(item.album.title)}</div><div class="profile-album-artist">${escapeHtml(item.album.artist || "")}</div></div>
            <div class="profile-album-rating">${isStageOnePresentation() ? "" : "⭐ "}${item.rating}/10</div>
          </div>
        `).join("") : `<p class="small">No rated albums yet.</p>`}
      </div>
      <div class="profile-help-note">Your average and complete rating history remain visible only to you. ${currentProfile?.public_top_albums_enabled === true
        ? "You have chosen to share up to 10 top-rated albums and their exact scores on your public profile."
        : "Top-ten album sharing is private by default and currently off. You can enable it in Account settings."}</div>
    </div>
  `;
}

async function adminAddAlbumFromForm() {
  if (!isAdmin) return;
  setMessage(adminMessage, "Use Catalogue / Add Artist & Albums so the album can be previewed first.");
  window.BOMAdminCatalogue?.render();
  return;
  const title = normaliseText(document.getElementById("adminNewAlbumTitle")?.value || "");
  const artist = normaliseText(document.getElementById("adminNewAlbumArtist")?.value || "");
  const releaseDate = normaliseReleaseDate(document.getElementById("adminNewAlbumDate")?.value || "");
  const coverUrl = normaliseText(document.getElementById("adminNewAlbumCover")?.value || "");
  if (!title || !artist) { setMessage(adminMessage, "Please enter album title and artist."); return; }
  const payload = {
    title,
    artist,
    external_source: "manual",
    external_id: `manual-album-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    cover_art_url: coverUrl || selectedItem?.coverUrl || selectedItem?.cover_url || null,
    release_date: releaseDate
  };
  
  alert(JSON.stringify(payload, null, 2));
  
  alert("Attempting to add album:\n\n" + title + "\n" + artist);
  
  const { data, error } = await supabaseClient
  .from("albums")
  .insert([payload])
  .select()
  .single();
  if (error) {
  alert("Album insert failed:\n\n" + error.message);
  setMessage(adminMessage, error.message);
  console.error(error);
  return;
}
  setMessage(adminMessage, `Album added: ${title}.`);
  ["adminNewAlbumTitle", "adminNewAlbumArtist", "adminNewAlbumDate", "adminNewAlbumCover"].forEach((id) => { const el = document.getElementById(id); if (el) el.value = ""; });
  await refreshAdminDashboard();
  const createdAlbum = data || null;
  if (createdAlbum) {
    selectedItem = { type: "album", title: createdAlbum.title, artist: createdAlbum.artist, externalId: createdAlbum.external_id || "", releaseDate: createdAlbum.release_date || "", coverUrl: getAlbumArtworkUrl(createdAlbum), savedAlbumId: createdAlbum.id };
    showOnlySection("detailSection");
    await renderSelectedItem();
  }
}

function extractMusicBrainzReleaseId(value) {
  const text = String(value || "").trim();

  const match = text.match(
    /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i
  );

  return match ? match[0] : "";
}

async function importMusicBrainzRelease() {
  if (!isAdmin) return;
  setMessage(adminMessage, "Use Catalogue / Add Artist & Albums so the release can be previewed first.");
  window.BOMAdminCatalogue?.render();
  return;

  const rawValue = document.getElementById("mbReleaseId")?.value?.trim() || "";
  const releaseId = extractMusicBrainzReleaseId(rawValue);

  if (!releaseId) {
    alert("Paste a MusicBrainz release URL or release ID.");
    return;
  }

  try {
    const response = await fetch(
      `https://musicbrainz.org/ws/2/release/${releaseId}?inc=recordings+artist-credits&fmt=json`
    );

    if (!response.ok) {
      alert("MusicBrainz could not load that release. Please check the URL is a release page.");
      return;
    }

    const data = await response.json();

    const releaseTitle = normaliseText(data.title || "");
    const releaseArtist = normaliseText(data["artist-credit"]?.[0]?.name || "Unknown artist");
    const releaseDate = normaliseReleaseDate(data.date || "");
    const coverUrl = `https://coverartarchive.org/release/${releaseId}/front`;

    if (!releaseTitle || !releaseArtist) {
      alert("Could not read album title or artist from MusicBrainz.");
      return;
    }

    const albumPayload = {
      title: releaseTitle,
      artist: releaseArtist,
      release_date: releaseDate || null,
      cover_art_url: coverUrl,
      external_source: "musicbrainz",
      external_id: releaseId,
      is_deleted: false
    };

    let { data: albumData, error: albumError } = await supabaseClient
  .from("albums")
  .upsert([albumPayload], {
    onConflict: "external_source,external_id"
  })
  .select()
  .single();

if (albumError && albumError.code === "23505") {
  const existing = await supabaseClient
    .from("albums")
    .select("*")
    .eq("title", releaseTitle)
    .eq("artist", releaseArtist)
    .single();

  if (existing.error) {
    alert("Album import failed:\n\n" + existing.error.message);
    console.error(existing.error);
    return;
  }

  const updated = await supabaseClient
    .from("albums")
    .update({
      release_date: releaseDate || existing.data.release_date || null,
      cover_art_url: coverUrl || existing.data.cover_art_url || null,
      external_source: "musicbrainz",
      external_id: releaseId,
      is_deleted: false
    })
    .eq("id", existing.data.id)
    .select()
    .single();

  if (updated.error) {
    alert("Album update failed:\n\n" + updated.error.message);
    console.error(updated.error);
    return;
  }

  albumData = updated.data;
  albumError = null;
}

if (albumError) {
  alert("Album import failed:\n\n" + albumError.message);
  console.error(albumError);
  return;
}

    if (albumError) {
      alert("Album import failed:\n\n" + albumError.message);
      console.error(albumError);
      return;
    }

    let trackNumber = 1;

    for (const medium of data.media || []) {
      for (const track of medium.tracks || []) {
        const title = normaliseText(track.title || track.recording?.title || "");
        if (!title) continue;

        const recordingId = track.recording?.id || null;
        const releaseTrackLength = Number(track?.length);
        const recordingLength = Number(track?.recording?.length);
        const durationMs = Number.isFinite(releaseTrackLength) && releaseTrackLength > 0
          ? Math.trunc(releaseTrackLength)
          : Number.isFinite(recordingLength) && recordingLength > 0
            ? Math.trunc(recordingLength)
            : null;

        const songPayload = {
          album_id: albumData.id,
          title,
          artist: releaseArtist,
          track_position: trackNumber,
          external_source: "musicbrainz",
          external_id: recordingId,
          duration_ms: durationMs,
          is_deleted: false
        };

        if (recordingId) {
          await supabaseClient
            .from("songs")
            .upsert([songPayload], {
              onConflict: "album_id,track_position"
            });
        } else {
          await supabaseClient
            .from("songs")
            .insert([songPayload]);
        }

        trackNumber++;
      }
    }

    document.getElementById("mbReleaseId").value = "";

    await loadLibrary();
    await refreshAdminDashboard();

    selectedItem = {
      type: "album",
      title: albumData.title,
      artist: albumData.artist,
      externalId: albumData.external_id,
      releaseDate: albumData.original_release_date || albumData.release_date || "",
      coverUrl: getAlbumArtworkUrl(albumData),
      savedAlbumId: albumData.id
    };

    showOnlySection("detailSection");
    await renderSelectedItem();

    alert(`Imported ${releaseTitle} with ${trackNumber - 1} tracks.`);
  } catch (error) {
    console.error(error);
    alert("Import failed:\n\n" + error.message);
  }
}

async function adminAddTrackFromForm() {
  if (!isAdmin) return;

  const albumId = Number(document.getElementById("adminTrackAlbumSelect")?.value || 0);
  const title = normaliseText(document.getElementById("adminNewTrackTitle")?.value || "");
  const selectedAlbum = allAlbums.find((album) => Number(album.id) === albumId);
  const artist = normaliseText(document.getElementById("adminNewTrackArtist")?.value || selectedAlbum?.artist || "");
  const requestedPosition = Number(document.getElementById("adminNewTrackPosition")?.value || 0);

  if (!albumId || !selectedAlbum) { setMessage(adminMessage, "Please select an album."); return; }
  if (!title) { setMessage(adminMessage, "Please enter a track title."); return; }

  const existingTrack = allSongs.find((song) =>
    Number(song.album_id) === albumId &&
    normaliseCompare(song.title) === normaliseCompare(title) &&
    normaliseCompare(song.artist) === normaliseCompare(artist)
  );

  if (existingTrack) { setMessage(adminMessage, "That track already exists on this album."); return; }

  const currentAlbumTracks = allSongs.filter((song) => Number(song.album_id) === albumId);
  const highestPosition = currentAlbumTracks.reduce(
    (max, song) => Math.max(max, Number(song.track_position || 0)),
    0
  );

  const trackPosition = requestedPosition > 0 ? requestedPosition : highestPosition + 1;

  if (requestedPosition > 0) {
    const { data: tracksToShift, error: shiftLoadError } = await supabaseClient
      .from("songs")
      .select("id, track_position")
      .eq("album_id", albumId)
      .gte("track_position", trackPosition)
      .order("track_position", { ascending: false });

    if (shiftLoadError) {
      setMessage(adminMessage, shiftLoadError.message);
      return;
    }

    for (const track of tracksToShift || []) {
      const { error: shiftError } = await supabaseClient
        .from("songs")
        .update({ track_position: Number(track.track_position || 0) + 1 })
        .eq("id", track.id);

      if (shiftError) {
        setMessage(adminMessage, shiftError.message);
        return;
      }
    }
  }

  const payload = {
    title,
    artist,
    album_id: albumId,
    track_position: trackPosition,
    external_source: "manual",
    external_id: `manual-track-${albumId}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  };

  const { error } = await supabaseClient.from("songs").insert([payload]);
  if (error) { setMessage(adminMessage, error.message); return; }

  setMessage(adminMessage, `Track added at position ${trackPosition}: ${title}.`);

  ["adminNewTrackTitle", "adminNewTrackArtist", "adminNewTrackPosition"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.value = "";
  });

  await refreshAdminDashboard();
  if (selectedItem?.savedAlbumId && Number(selectedItem.savedAlbumId) === albumId) await renderSelectedItem();
}

async function adminEditSong(songId) {
  if (!isAdmin) return;

  const song = allSongs.find((row) => Number(row.id) === Number(songId));
  if (!song) return;

  const newTitle = prompt("Track title:", song.title || "");
  if (newTitle === null) return;

  const newArtist = prompt("Track artist:", song.artist || "");
  if (newArtist === null) return;

  const newPositionRaw = prompt("Track position on album:", song.track_position || "");
  if (newPositionRaw === null) return;

  const newPosition = Number(newPositionRaw || 0);

  const payload = {
    title: normaliseText(newTitle),
    artist: normaliseText(newArtist),
    track_position: newPosition > 0 ? newPosition : null
  };

  if (!payload.title) { setMessage(adminMessage, "Track title cannot be blank."); return; }

  const { error } = await supabaseClient.from("songs").update(payload).eq("id", Number(songId));
  if (error) { setMessage(adminMessage, error.message); return; }

  setMessage(adminMessage, "Track updated.");
  await refreshAdminDashboard();

  if (selectedItem?.savedAlbumId && Number(selectedItem.savedAlbumId) === Number(song.album_id)) {
    await renderSelectedItem();
  }
  
  async function adminDeleteSong(songId) {
  if (!isAdmin) return;

  const confirmDelete = confirm("Delete this track?");
  if (!confirmDelete) return;

  const { data: song } = await supabaseClient
    .from("songs")
    .select("album_id")
    .eq("id", Number(songId))
    .single();

  const { error } = await supabaseClient
    .from("songs")
    .delete()
    .eq("id", Number(songId));

  if (error) {
    setMessage(adminMessage, error.message);
    return;
  }

  setMessage(adminMessage, "Track deleted.");

  await refreshAdminDashboard();

  if (song?.album_id && selectedItem?.savedAlbumId === song.album_id) {
    await renderSelectedItem();
  }
}
}

const originalRenderAdminDashboardV33 = renderAdminDashboard;
renderAdminDashboard = function() {
  originalRenderAdminDashboardV33();
  if (!adminDashboard || !currentUser || !isAdmin) return;
  if (adminDashboard.querySelector("#adminNewAlbumTitle")) return;

  const creator = document.createElement("div");
  creator.innerHTML = `
    <div class="admin-panel admin-create-panel">
      <h3>Add album</h3>
      <p class="small">Manually add a missing album, then add tracks to it below.</p>
      <div class="admin-form-grid">
        <input id="adminNewAlbumTitle" placeholder="Album title" />
        <input id="adminNewAlbumArtist" placeholder="Artist" />
        <input id="adminNewAlbumDate" placeholder="Release date, e.g. 1982 or 1982-11-30" />
        <input id="adminNewAlbumCover" placeholder="Cover image URL (optional)" />
        <button class="admin-add-album-btn">Add album</button>
      </div>
    </div>

    <div class="admin-panel admin-create-panel">
      <h3>Add track to album</h3>
      <p class="small">Choose an existing album, then add one track at a time. If you enter a position, existing tracks from that position onwards will move down automatically.</p>
      <div class="admin-form-grid">
        <input id="adminAlbumSearchInput" placeholder="Search album or artist..." />
		<select id="adminTrackAlbumSelect">
          <option value="">Select album</option>
        </select>
        <input id="adminNewTrackTitle" placeholder="Track title" />
        <input id="adminNewTrackArtist" placeholder="Track artist (optional - uses album artist if blank)" />
        <input id="adminNewTrackPosition" type="number" min="1" placeholder="Track position (leave blank for next)" />
        <button class="admin-add-track-btn">Add track</button>
      </div>
	  <div class="admin-panel">
  <h3>Import MusicBrainz release</h3>

  <input
    id="mbReleaseId"
    type="text"
    placeholder="Paste MusicBrainz release URL or ID"
  />

  <button id="importMbReleaseBtn">
    Import tracks from MusicBrainz
  </button>
</div>
    </div>`;
	
	

  const summary = adminDashboard.querySelector(".admin-summary-grid");
  if (summary) summary.insertAdjacentElement("afterend", creator);
  else adminDashboard.prepend(creator);
};

adminDashboard?.addEventListener("input", function(event) {
  if (!event.target || event.target.id !== "adminAlbumSearchInput") return;

  var query = normaliseCompare(event.target.value || "");
  var select = document.getElementById("adminTrackAlbumSelect");
  if (!select) return;

  var matchingAlbums = query
    ? allAlbums
        .filter(function(album) {
          return normaliseCompare(album.title).includes(query) ||
                 normaliseCompare(album.artist).includes(query);
        })
        .slice(0, 24)
    : [];

  select.innerHTML = `
    <option value="">Select album</option>
    ${matchingAlbums
      .map(function(album) {
        return `
          <option value="${album.id}">
            ${escapeHtml(album.artist || "Unknown artist")} — ${escapeHtml(album.title)}
          </option>
        `;
      })
      .join("")}
  `;
});

adminDashboard?.addEventListener("click", async (event) => {
  const addAlbumButton = event.target.closest(".admin-add-album-btn");
  if (addAlbumButton) { event.preventDefault(); await adminAddAlbumFromForm(); return; }

  const addTrackButton = event.target.closest(".admin-add-track-btn");
  if (addTrackButton) { event.preventDefault(); await adminAddTrackFromForm(); return; }

  const editTrackButton = event.target.closest(".admin-edit-track-btn");
  if (editTrackButton) { event.preventDefault(); await adminEditSong(editTrackButton.dataset.songId); }
  
  const deleteTrackButton = event.target.closest(".admin-delete-track-btn");

if (deleteTrackButton) {
  event.preventDefault();
  await adminDeleteSong(deleteTrackButton.dataset.songId);
  return;
}

});
    
handleScrollState();

function goHome() {
  selectedItem = null;
  showOnlySection("searchSection");
}

function goSearch() {
  showOnlySection("searchSection");
}

document.addEventListener("click", async (event) => {

  if (event.target.closest(".admin-add-album-btn")) {
    event.preventDefault();
    alert("Album button clicked");
    await adminAddAlbumFromForm();
    return;
  }

  if (event.target.id === "importMbReleaseBtn") {
    event.preventDefault();
    alert("Import button clicked");
    await importMusicBrainzRelease();
    return;
  }

});

window.addEventListener("scroll", handleScrollState, { passive: true });

window.BOMAdminCatalogueHost = Object.freeze({
  getRoot: () => adminDashboard,
  canRender: () => Boolean(currentUser && isAdmin),
  getExistingAlbums: (artistName) => allAlbums
    .filter((album) => !album.is_deleted && normaliseCompare(album.artist) === normaliseCompare(artistName))
    .map((album) => {
      const albumSongs = allSongs.filter((song) => !song.is_deleted && Number(song.album_id) === Number(album.id));
      return {
        ...album,
        catalogue_reconciliation_needed: Boolean(
          !album.musicbrainz_release_id ||
          !album.musicbrainz_release_group_id ||
          !albumSongs.length ||
          albumSongs.some((song) => !Number(song.track_position))
        )
      };
    }),
  invoke: (body) => supabaseClient.functions.invoke("admin-catalogue", { body }),
  refreshAfterCommit: async () => {
    await loadLibrary();
    renderLibrary();
    renderRecommendations();
    renderAdminDashboard();
  },
  openAdmin: () => showOnlySection("adminSection"),
  installRenderExtension: (extension) => {
    const renderBaseAdminDashboard = renderAdminDashboard;
    renderAdminDashboard = function renderAdminDashboardWithExtension() {
      renderBaseAdminDashboard();
      extension();
    };
  }
});
if (window.BOM_DISABLE_OPTIONAL_EDGE_ADMIN_TOOLS !== true) {
  document.dispatchEvent(new CustomEvent("bom:admin-catalogue-host-ready"));
}

if (window.BOM_DISABLE_OPTIONAL_EDGE_ADMIN_TOOLS !== true) {
  window.BOMEmailAnnouncements?.initialise(supabaseClient);
}

const earlyAccessAdmin = document.getElementById("earlyAccessAdmin");
earlyAccessAdmin?.addEventListener("click", async event => {
  const target = event.target.closest("[data-ea-approve], [data-ea-decline], [data-ea-revoke]");
  if (target) await window.BOMEarlyAccess?.handleAdmin(supabaseClient, target);
});
earlyAccessAdmin?.addEventListener("change", async event => {
  if (event.target.id !== "registrationModeSelect") return;
  const message = document.getElementById("earlyAccessAdminMessage");
  try {
    await window.BOMEarlyAccess.invoke(supabaseClient, { action: "set_mode", mode: event.target.value });
    message.textContent = `Registration mode changed to ${event.target.value.replace("_", " ")}.`;
  } catch (error) { message.textContent = error.message; }
});
earlyAccessAdmin?.addEventListener("submit", async event => {
  if (event.target.id !== "directInvitationForm") return;
  event.preventDefault();
  const message = document.getElementById("earlyAccessAdminMessage");
  try {
    await window.BOMEarlyAccess.invoke(supabaseClient, { action: "invite", email: document.getElementById("directInvitationEmail").value });
    await window.BOMEarlyAccess.loadAdmin(supabaseClient);
  } catch (error) { message.textContent = error.message; }
});

window.BOMAchievements?.configure({
  client: supabaseClient,
  isRoomOpen: () => currentSectionId === "bomTrophyRoom",
  closeRoom: () => {
    if (currentSectionId === "bomTrophyRoom") {
      showOnlySection("recommendationsSection");
      window.scrollTo(0,0);
    }
  },
  openRoom: () => {
    hideUserProfile();
    showOnlySection("bomTrophyRoom");
    window.scrollTo(0,0);
  }
});
showOnlySection("recommendationsSection");
initialiseSeasonalFeatureManagement();
window.dispatchEvent(new CustomEvent("bom:presentation-ready"));

Promise.resolve(window.BOMEarlyAccess?.init(supabaseClient)).finally(() => refreshSessionUI()).then(async () => {
  stageOneInitialDataReady = true;
  await handleIncomingShareLink();
  await handleIncomingProfileLink();
  await window.BOMPresentationBridge?.openRequestedRoute();
});

handleScrollState();

window.goHome = function () {
  selectedItem = null;
  showOnlySection("searchSection");
};

window.goSearch = function () {
  selectedItem = null;
  showOnlySection("searchSection");
};

window.toggleArtistInfo = function () {

  const panel = document.getElementById("artistInfoPanel");

  const button = document.querySelector(".artist-info-toggle");

  if (!panel || !button) return;

  panel.classList.toggle("collapsed");

  button.textContent = panel.classList.contains("collapsed")

    ? "More info"

    : "Less info";

};

window.goCharts = async function () {
  selectedItem = null;
  showOnlySection("chartsSection");

  if (typeof loadCharts === "function") {
    await loadCharts();
  }
};

});


// NOTE: Album de-duplication patch not auto-applied.

// v30: Artist pages now fetch studio albums by MusicBrainz artist ID, sort chronologically, and include top rated albums/tracks.
// NOTE: Studio album de-duplication patch was not auto-applied.
