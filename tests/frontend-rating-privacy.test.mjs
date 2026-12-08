import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
const [index, charts, ratings, search, discover] = await Promise.all([
  readFile(new URL("../index.html", import.meta.url), "utf8"),
  readFile(new URL("../bom-charts.js", import.meta.url), "utf8"),
  readFile(new URL("../bom-ratings.js", import.meta.url), "utf8"),
  readFile(new URL("../bom-search.js", import.meta.url), "utf8"),
  readFile(new URL("../bom-discover.js", import.meta.url), "utf8")
]);

function section(start, end) {
  const from = app.indexOf(start);
  assert.notEqual(from, -1, `missing section: ${start}`);
  const to = app.indexOf(end, from);
  assert.notEqual(to, -1, `missing section end: ${end}`);
  return app.slice(from, to);
}

test("raw rating helpers require an authenticated owner before selecting rows", () => {
  const chunked = section("async function fetchOwnerRowsInChunks", "async function fetchAllOwnerRows");
  const paged = section("async function fetchAllOwnerRows", "async function loadCommunityRatingContext");
  const quickRate = section("async function fetchQuickRateRows", "async function fetchQuickRateArtistIdentities");

  assert.match(chunked, /if \(!userId\) return \[\]/);
  assert.match(chunked, /\.select\(columns\)[\s\S]*?\.eq\("user_id", userId\)[\s\S]*?\.in\(columnName/);
  assert.match(paged, /if \(!userId\) return \[\]/);
  assert.match(paged, /\.select\(columns\)[\s\S]*?\.eq\("user_id", userId\)[\s\S]*?\.order\("id"/);
  assert.match(quickRate, /ownerOnlyTable = table === "ratings" \|\| table === "song_ratings"/);
  assert.match(quickRate, /if \(ownerOnlyTable && !userId\) return \[\]/);
  assert.match(quickRate, /if \(ownerOnlyTable\) query = query\.eq\("user_id", userId\)/);
});

test("account changes purge prior private ratings and reload only the new owner", () => {
  const setter = section("function setCurrentUser", "let missingArtistArtworkRows");
  const purgeUi = section("function purgePrivateSessionUI", "function invalidatePrivateSessionState");
  const invalidate = section("function invalidatePrivateSessionState", "async function reconcilePrivateRatingSession");
  const reconcile = section("async function reconcilePrivateRatingSession", "async function loadCommunityRatingContext");
  const authChange = section("supabaseClient.auth.onAuthStateChange", "/* ============================================================\n   v29 SOCIAL UPGRADE");

  assert.match(invalidate, /allAlbumRatings = \[\]/);
  assert.match(invalidate, /allSongRatings = \[\]/);
  assert.match(invalidate, /followedArtists = \[\]/);
  assert.match(invalidate, /albumDetailLoadPromises\.clear\(\)/);
  assert.match(invalidate, /artistDetailDataCache\.clear\(\)/);
  assert.match(invalidate, /albumRecommendationLoads\.clear\(\)/);
  assert.match(invalidate, /quickRateCoreCache = null/);
  assert.match(invalidate, /invalidateQuickRateYearDataCache\(\)/);
  assert.match(invalidate, /resetSpotifyExportDisplay\(\)/);
  assert.match(invalidate, /resetAppleMusicExportDisplay\(\)/);
  assert.match(invalidate, /resetAmazonMusicExportDisplay\(\)/);
  assert.match(invalidate, /artistRenderGeneration \+= 1/);
  assert.match(invalidate, /renderSelectedItem\.generation = \(renderSelectedItem\.generation \|\| 0\) \+ 1/);
  assert.match(setter, /previousUserId !== nextUserId[\s\S]*?privateSessionGeneration \+= 1[\s\S]*?invalidatePrivateSessionState\(\)/);
  for (const id of ["bomQuickRate", "bomBondSpecial", "bomChristmasSpecial", "bomChristmasNumberOne"]) {
    assert.match(purgeUi, new RegExp(`"${id}"`));
  }
  assert.match(purgeUi, /profileModal\.replaceChildren\(\)/);
  assert.match(purgeUi, /document\.body\.classList\.remove\("profile-open"\)/);
  assert.match(purgeUi, /accountDropdown/);
  assert.match(purgeUi, /recommendationsList\.cloneNode\(false\)[\s\S]*?recommendationsList = replacement/);
  assert.match(purgeUi, /christmasNumberOneAdminPreview\.cloneNode\(false\)[\s\S]*?christmasNumberOneAdminPreview = replacement/);
  assert.match(purgeUi, /renderLibrary\(\)[\s\S]*?renderRecommendations\(\)[\s\S]*?renderSelectedItem\(\)/);
  assert.match(reconcile, /sessionSnapshot = capturePrivateSession\(nextUserId\)/);
  assert.match(reconcile, /fetchAllOwnerRows\("ratings", "user_id,album_id,rating", nextUserId, sessionSnapshot\)/);
  assert.match(reconcile, /fetchAllOwnerRows\("song_ratings", "user_id,song_id,canonical_song_id,rating", nextUserId, sessionSnapshot\)/);
  assert.match(reconcile, /assertPrivateSessionCurrent\(sessionSnapshot\)[\s\S]*?allAlbumRatings = albumRatings/);
  assert.match(authChange, /previousUserId = setCurrentUser\(session \? session\.user : null\)/);
  assert.match(authChange, /sessionSnapshot = capturePrivateSession\(\)/);
  assert.match(authChange, /reconcilePrivateRatingSession\(previousUserId\)[\s\S]*?ensureUserProfile\(\)[\s\S]*?isPrivateSessionCurrent\(sessionSnapshot\)/);
});

test("personal games and seasonal chains reject stale session completions", () => {
  const daily = section("async function loadDailyChallenge", "async function openGamePreview");
  const bond = section("async function openBondSpecial", "let christmasFeatureAssetPromise");
  const christmas = section("async function openChristmasSpecial", "let christmasNumberOneAssetPromise");
  const christmasNumberOne = section("async function loadChristmasNumberOneAdminPreview", "function openUKNumberOnesCollection");

  assert.match(daily, /loadDailyChallenge[\s\S]*?capturePrivateSession\(\)[\s\S]*?assertPrivateSessionCurrent\(sessionSnapshot\)/);
  assert.match(daily, /submitDailyChallenge[\s\S]*?assertPrivateSessionCurrent\(sessionSnapshot\)[\s\S]*?submit_bom_daily_attempt[\s\S]*?assertPrivateSessionCurrent\(sessionSnapshot\)/);
  assert.match(daily, /startDailyChallenge[\s\S]*?start_bom_daily_attempt[\s\S]*?assertPrivateSessionCurrent\(sessionSnapshot\)/);
  assert.match(daily, /loadGamePreviewPool[\s\S]*?get_bom_admin_game_preview_pool[\s\S]*?assertPrivateSessionCurrent\(sessionSnapshot\)/);
  assert.match(bond, /openBondSpecial[\s\S]*?capturePrivateSession\(\)[\s\S]*?await bondFeatureAssetPromise[\s\S]*?assertPrivateSessionCurrent\(sessionSnapshot\)/);
  assert.match(bond, /saveBondTrackRating[\s\S]*?await saveTrackRating[\s\S]*?assertPrivateSessionCurrent\(sessionSnapshot\)/);
  assert.match(christmas, /openChristmasSpecial[\s\S]*?capturePrivateSession\(\)[\s\S]*?await christmasFeatureAssetPromise[\s\S]*?assertPrivateSessionCurrent\(sessionSnapshot\)/);
  assert.match(christmas, /saveChristmasTrackRating[\s\S]*?await saveCanonicalRecordingRating[\s\S]*?assertPrivateSessionCurrent\(sessionSnapshot\)/);

  for (const functionName of [
    "loadChristmasNumberOneAdminPreview",
    "saveChristmasNumberOneAdminPreviewVote",
    "resolveChristmasNumberOneAdminPreviewTie",
    "loadChristmasNumberOnePublicState",
    "saveChristmasNumberOneVote",
    "loadChristmasNumberOneArchive"
  ]) {
    const from = christmasNumberOne.indexOf(`async function ${functionName}`);
    assert.notEqual(from, -1, `missing ${functionName}`);
    const next = christmasNumberOne.indexOf("async function ", from + 16);
    const body = christmasNumberOne.slice(from, next === -1 ? undefined : next);
    assert.match(body, /capturePrivateSession\(\)/);
    assert.match(body, /assertPrivateSessionCurrent\(sessionSnapshot\)/);
  }
});

test("community consumers use bounded privacy-safe summaries instead of raw histories", () => {
  const christmas = section("async function loadChristmasMusicData", "async function saveChristmasTrackRating");
  const charts = section("async function loadChartSongContext", "async function loadCharts");
  const album = section("async function loadAlbumDetailData", "function getArtistDetailDataKey");
  const artist = section("async function loadArtistDetailData", "async function ensureFullCatalogue");
  const library = section("async function loadLibrary", "async function followArtistByName");

  assert.match(christmas, /\.eq\("user_id", sessionSnapshot\.userId\)/);
  assert.match(christmas, /assertPrivateSessionCurrent\(sessionSnapshot\)/);
  assert.match(christmas, /loadCommunityRatingContext/);
  assert.doesNotMatch(charts, /from\("song_ratings"\)|fetchRowsInChunks\("song_ratings"/);
  assert.match(charts, /mergeCommunitySongRatingSummaries/);
  assert.match(album, /fetchOwnerRowsInChunks\("song_ratings"/);
  assert.match(album, /loadCommunityRatingContext/);
  assert.match(artist, /fetchOwnerRowsInChunks\("ratings"/);
  assert.match(artist, /fetchOwnerRowsInChunks\("song_ratings"/);
  assert.match(library, /fetchAllOwnerRows\("ratings"/);
  assert.match(library, /fetchAllOwnerRows\("song_ratings"/);
  assert.match(library, /"community_album_rating_summaries"/);
  assert.match(library, /"community_song_rating_summaries"/);
  assert.match(library, /"album_id,rounded_average,rating_count_band"/);
  assert.match(library, /"rating_key,canonical_song_id,song_id,rounded_average,rating_count_band"/);
  assert.doesNotMatch(library, /average_rating|rating_count(?!_band)/);
});

test("administrator raw counts remain explicitly guarded and isolated", () => {
  const counts = section("async function loadAdminRatingCounts", "async function loadLibrary");
  const stats = section("async function loadAdminStats", "async function refreshAdminDashboard");

  assert.match(counts, /if \(!isAdmin\)/);
  assert.match(counts, /fetchAllRows\("ratings"/);
  assert.match(counts, /fetchAllRows\("song_ratings"/);
  assert.match(stats, /from\("ratings"\)[\s\S]*?count: "exact", head: true/);
  assert.match(stats, /from\("song_ratings"\)[\s\S]*?count: "exact", head: true/);
});

test("public profiles expose only the safe projection and fixed top-ten RPC", () => {
  const reviews = section("async function loadAlbumReviews", "async function saveAlbumReview");
  const findProfile = section("async function findProfileByHandle", "async function updateCurrentUserHandle");
  const publicProfileBlock = section("async function findProfileByHandle", "async function followProfile");
  const openProfile = section("async function openPublicProfileById", "window.openPublicProfileById");
  const renderProfile = section("async function renderPublicProfile", "async function renderProfileSocialExtras");
  const fallback = section("function getFallbackHandle", "function fixChartSectionHeadings");

  assert.match(reviews, /from\("public_member_profiles"\)/);
  for (const lookup of [findProfile, openProfile]) {
    assert.match(lookup, /from\("public_member_profiles"\)/);
    assert.match(lookup, /select\("id, handle, member_number, is_founding_member"\)/);
    assert.doesNotMatch(lookup, /birth_year|is_admin/);
  }
  assert.match(publicProfileBlock, /\.from\("profiles"\)[\s\S]*?\.eq\("id", sessionSnapshot\.userId\)/);
  assert.match(publicProfileBlock, /\.select\("id, handle, member_number, created_at, is_admin, birth_year, is_founding_member, public_top_albums_enabled"\)/);
  assert.doesNotMatch(publicProfileBlock, /avatar_url|\bbio\b/);
  assert.match(renderProfile, /rpc\("get_public_profile_top_albums", \{\s*p_profile_id: profile\.id/);
  assert.doesNotMatch(renderProfile, /from\("ratings"\)|birth_year|is_admin/);
  assert.match(renderProfile, /This member has not shared a public top ten/);
  assert.match(renderProfile, /Top-ten album sharing is optional and private by default/);
  assert.match(app, /Your average and complete rating history remain visible only to you/);
  assert.match(app, /Top-ten album sharing is private by default and currently off/);
  assert.match(fallback, /currentUser\?\.id/);
  assert.match(fallback, /replace\(\/\[\^a-f0-9\]\/gi, ""\)\.slice\(0, 16\)/);
  assert.match(fallback, /return `bom_\$\{stableId \|\| "member"\}`/);
  assert.doesNotMatch(fallback, /email/);
  assert.doesNotMatch(fallback, /@|split\(|domain/);
});

test("top-ten album sharing is an owner-only, private-by-default setting", () => {
  const updateSharing = section("async function updatePublicTopAlbumsSharing", "function getUserDisplayName");

  assert.match(index, /id="publicTopAlbumsToggle"[^>]*role="switch"/);
  assert.match(index, /Share my top-ten albums/);
  assert.match(index, /Off by default/);
  assert.match(index, /Your complete personal ratings and progress always remain visible to you/);
  assert.match(app, /public_top_albums_enabled === true/);
  assert.match(updateSharing, /rpc\("set_public_top_albums_sharing", \{\s*p_enabled: enabled === true/);
  assert.doesNotMatch(updateSharing, /\.from\("profiles"\)|\.update\(/);
  assert.match(updateSharing, /typeof data !== "boolean"/);
  assert.match(updateSharing, /public_top_albums_enabled: data/);
  assert.match(updateSharing, /isPrivateSessionCurrent\(sessionSnapshot\)/);
  assert.match(updateSharing, /previous setting is unchanged/);
  assert.match(app, /function getTopRatedAlbumsForCurrentUser[\s\S]*allAlbumRatings[\s\S]*row\.user_id === currentUser\.id/);
});

test("top-ten sharing updates only local owner state after an authenticated RPC succeeds", async () => {
  const source = section("function syncPublicTopAlbumsSharingControls", "function getUserDisplayName");
  const calls = [];
  const toggle = { checked: false, disabled: false, addEventListener() {} };
  const status = { textContent: "" };
  const context = { calls, toggle, status };
  vm.runInNewContext(`
    let currentUser = { id: "owner" };
    let currentProfile = { id: "owner", handle: "listener", public_top_albums_enabled: false };
    let privateSessionGeneration = 1;
    const document = { getElementById(id) { return id === "publicTopAlbumsToggle" ? context.toggle : id === "publicTopAlbumsMessage" ? context.status : null; } };
    const supabaseClient = { async rpc(name, args) { context.calls.push([name, args]); return { data: true, error: null }; } };
    const profileModal = null;
    function capturePrivateSession() { return { userId: currentUser.id, generation: privateSessionGeneration }; }
    function isPrivateSessionCurrent(snapshot) { return snapshot.userId === currentUser.id && snapshot.generation === privateSessionGeneration; }
    function setMessage(element, message) { if (element) element.textContent = message; }
    function renderProfileModalContent() {}
    ${source}
    context.update = updatePublicTopAlbumsSharing;
    context.profile = () => ({ ...currentProfile });
  `, { context, console });

  assert.equal(await context.update(true), true);
  assert.equal(JSON.stringify(calls), JSON.stringify([["set_public_top_albums_sharing", { p_enabled: true }]]));
  assert.equal(JSON.stringify(context.profile()), JSON.stringify({ id: "owner", handle: "listener", public_top_albums_enabled: true }));
  assert.equal(toggle.checked, true);
  assert.equal(toggle.disabled, false);
  assert.match(status.textContent, /Sharing is on/);
});

test("a failed top-ten sharing update restores the previous private setting", async () => {
  const source = section("function syncPublicTopAlbumsSharingControls", "function getUserDisplayName");
  const toggle = { checked: true, disabled: false, addEventListener() {} };
  const status = { textContent: "" };
  const context = { toggle, status };
  vm.runInNewContext(`
    let currentUser = { id: "owner" };
    let currentProfile = { id: "owner", handle: "listener", public_top_albums_enabled: false };
    const document = { getElementById(id) { return id === "publicTopAlbumsToggle" ? context.toggle : id === "publicTopAlbumsMessage" ? context.status : null; } };
    const supabaseClient = { async rpc() { return { data: null, error: new Error("denied") }; } };
    const profileModal = null;
    function capturePrivateSession() { return { userId: currentUser.id, generation: 1 }; }
    function isPrivateSessionCurrent(snapshot) { return snapshot.userId === currentUser.id && snapshot.generation === 1; }
    function setMessage(element, message) { if (element) element.textContent = message; }
    function renderProfileModalContent() {}
    ${source}
    context.update = updatePublicTopAlbumsSharing;
    context.profile = () => ({ ...currentProfile });
  `, { context, console: { error() {} }, Error });

  assert.equal(await context.update(true), false);
  assert.equal(context.profile().public_top_albums_enabled, false);
  assert.equal(toggle.checked, false);
  assert.equal(toggle.disabled, false);
  assert.match(status.textContent, /previous setting is unchanged/);
});

test("public community consumers render only rounded scores and count bands", () => {
  const publicSources = [
    section("async function loadCharts", "function buildStageOneChartsModel"),
    section("async function getGlobalTop100TracksForSpotify", "function getSpotifyMatchCacheKey"),
    section("function mapLocalCatalogueSearchRows", "async function searchLocalCatalogue"),
    charts,
    ratings,
    search,
    discover
  ].join("\n");

  assert.match(publicSources, /rounded_average/);
  assert.match(publicSources, /rating_count_band|countBand/);
  assert.doesNotMatch(publicSources, /\baverage_rating\b|\brating_count\b/);
  assert.match(charts, /Rounded to the nearest 0\.5 · counts shown in bands/);
  assert.match(ratings, /More ratings needed/);
  assert.match(discover, /Awaiting more community ratings/);
  assert.match(app, /Awaiting more community ratings for this artist's songs/);
  assert.match(app, /Awaiting more community ratings for this artist's albums/);
});

test("public profile links preserve existing dotted and 24-character handles", () => {
  const socialHandle = section(
    "/* ============================================================\n   v29 SOCIAL UPGRADE",
    "function getProfileShareUrl",
  );

  assert.match(socialHandle, /replace\(\/\[\^a-z0-9_\\\.\]\/g, ""\)/);
  assert.match(socialHandle, /slice\(0, 24\)/);
});

test("global provider playlists load a bounded aggregate lazily", () => {
  const globalTracks = section("async function getGlobalTop100TracksForSpotify", "function getSpotifyMatchCacheKey");
  const spotify = section("async function synchroniseSpotifyPlaylist", "function renderSpotifyConnected");
  const apple = section("async function prepareAppleMusicPlaylist", "function getAmazonMusicExportElements");
  const amazon = section("async function prepareAmazonMusicPlaylist", 'document.addEventListener("click", (event) => {');

  assert.match(globalTracks, /rpc\("get_global_top_tracks", \{\s*p_limit: 100/);
  assert.doesNotMatch(globalTracks, /allSongRatings|user_id|from\("song_ratings"\)/);
  for (const consumer of [spotify, apple, amazon]) {
    assert.match(consumer, /if \(!isTop100\) await refreshCurrentUserSpotifyRatings\(\)/);
    assert.match(consumer, /\? await getGlobalTop100TracksForSpotify\(\)/);
  }
});

test("Discover startup adds no aggregate request fan-out", () => {
  const discover = section("async function loadDiscoverData", "async function refreshDiscoverUI");
  assert.match(discover, /fetchAllRows\("discover_album_catalogue", "title"\)/);
  assert.doesNotMatch(discover, /from\("community_|fetchAllRows\("community_/);
  assert.match(discover, /mergeCommunityAlbumRatingSummaries/);
});

test("the secure frontend transition has a fresh production cache key", () => {
  assert.match(index, /<script src="app\.js\?v=202&/);
  assert.doesNotMatch(index, /<script src="app\.js\?v=199&/);
});
