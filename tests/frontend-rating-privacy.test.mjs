import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const app = await readFile(new URL("../app.js", import.meta.url), "utf8");
const index = await readFile(new URL("../index.html", import.meta.url), "utf8");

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
  assert.match(publicProfileBlock, /\.select\("id, handle, member_number, created_at, is_admin, birth_year, is_founding_member"\)/);
  assert.doesNotMatch(publicProfileBlock, /avatar_url|\bbio\b/);
  assert.match(renderProfile, /rpc\("get_public_profile_top_albums", \{\s*p_profile_id: profile\.id/);
  assert.doesNotMatch(renderProfile, /from\("ratings"\)|birth_year|is_admin/);
  assert.match(renderProfile, /Public profiles show up to 10 top-rated albums and their scores/);
  assert.match(app, /Your public profile shows up to 10 top-rated albums and their scores; your other ratings stay private/);
  assert.match(fallback, /currentUser\?\.id/);
  assert.match(fallback, /replace\(\/\[\^a-f0-9\]\/gi, ""\)\.slice\(0, 16\)/);
  assert.match(fallback, /return `bom_\$\{stableId \|\| "member"\}`/);
  assert.doesNotMatch(fallback, /email/);
  assert.doesNotMatch(fallback, /@|split\(|domain/);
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
  assert.match(index, /<script src="app\.js\?v=199&/);
  assert.doesNotMatch(index, /<script src="app\.js\?v=198&/);
});
