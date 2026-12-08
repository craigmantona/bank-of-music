import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const app = await readFile(new URL("../app.js", import.meta.url), "utf8");

function section(start, end) {
  const from = app.indexOf(start);
  assert.notEqual(from, -1, `missing section: ${start}`);
  const to = app.indexOf(end, from);
  assert.notEqual(to, -1, `missing section end: ${end}`);
  return app.slice(from, to);
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

function createRaceContext(ownerResponse) {
  let ownerRequestCount = 0;
  const query = {
    select() { return this; },
    eq() { return this; },
    order() { return this; },
    range() { return this; },
    then(resolve, reject) {
      ownerRequestCount += 1;
      return ownerResponse.promise.then(resolve, reject);
    }
  };
  const context = vm.createContext({
    console,
    supabaseClient: { from: () => query },
    fetchAllRows: async () => [{
      id: 7,
      title: "Public album",
      discover_track_count: 2,
      discover_rounded_average: 8,
      discover_rating_count_band: "3–5"
    }]
  });
  vm.runInContext(section("let currentUser = null;", "let missingArtistArtworkRows"), context);
  vm.runInContext(`
    let fullCatalogueReady = false;
    let allAlbums = [];
    let allAlbumRatings = [];
    let discoverAlbumStatsById = new Map();
    const mergedCommunityRows = [];
    function mergeCommunityAlbumRatingSummaries(rows) { mergedCommunityRows.push(...rows); }
    function normaliseCommunityRatingCountBand(value) { return ["3–5", "6–10", "11+"].includes(value) ? value : ""; }
    function invalidatePrivateSessionState() {
      allAlbumRatings = [];
      discoverLoadPromise = null;
    }
  `, context);
  vm.runInContext(section("let discoverLoadPromise = null;", "async function refreshDiscoverUI"), context);
  return { context, getOwnerRequestCount: () => ownerRequestCount };
}

test("a delayed Discover response from account A cannot repopulate account B ratings", async () => {
  const ownerResponse = deferred();
  const { context, getOwnerRequestCount } = createRaceContext(ownerResponse);

  vm.runInContext('setCurrentUser({ id: "account-a" })', context);
  const accountALoad = vm.runInContext("loadDiscoverData()", context);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(getOwnerRequestCount(), 1, "account A owner query should be waiting");

  vm.runInContext(`
    setCurrentUser({ id: "account-b" });
    allAlbumRatings = [{ user_id: "account-b", album_id: 9, rating: 6 }];
  `, context);
  ownerResponse.resolve({
    data: [{ user_id: "account-a", album_id: 7, rating: 10 }],
    error: null
  });
  await accountALoad;

  const ratings = vm.runInContext("allAlbumRatings.map((row) => ({ ...row }))", context);
  assert.equal(
    JSON.stringify(ratings),
    JSON.stringify([{ user_id: "account-b", album_id: 9, rating: 6 }])
  );
  assert.equal(vm.runInContext("allAlbums[0].title", context), "Public album", "safe public catalogue work is retained");
});

test("an owner-row helper rejects rather than returning account A rows after a switch", async () => {
  const ownerResponse = deferred();
  const { context } = createRaceContext(ownerResponse);
  vm.runInContext(
    section("async function fetchAllOwnerRows", "async function fetchAllSessionRows"),
    context
  );

  vm.runInContext('setCurrentUser({ id: "account-a" })', context);
  const accountARead = vm.runInContext(
    'fetchAllOwnerRows("ratings", "user_id,album_id,rating", "account-a", capturePrivateSession("account-a"))',
    context
  );
  await new Promise((resolve) => setImmediate(resolve));
  vm.runInContext('setCurrentUser({ id: "account-b" })', context);
  ownerResponse.resolve({
    data: [{ user_id: "account-a", album_id: 7, rating: 10 }],
    error: null
  });

  await assert.rejects(accountARead, (error) => error?.code === "STALE_PRIVATE_SESSION");
});

test("a delayed private profile response cannot replace the new account profile", async () => {
  const profileResponse = deferred();
  const query = {
    select() { return this; },
    eq() { return this; },
    maybeSingle() { return profileResponse.promise; }
  };
  const context = vm.createContext({
    console,
    supabaseClient: { from: () => query },
    document: { getElementById() { return null; } }
  });
  vm.runInContext(section("let currentUser = null;", "let missingArtistArtworkRows"), context);
  vm.runInContext(`
    let currentProfile = null;
    function invalidatePrivateSessionState() { currentProfile = null; }
    function cleanHandle(value) { return String(value || "").toLowerCase(); }
    function getFallbackHandle() { return "bom_fallback"; }
  `, context);
  vm.runInContext(section("async function ensureUserProfile", "function getUserDisplayName"), context);

  vm.runInContext('setCurrentUser({ id: "account-a", user_metadata: { birth_year: 1980 } })', context);
  const accountAProfile = vm.runInContext("ensureUserProfile()", context);
  await new Promise((resolve) => setImmediate(resolve));
  vm.runInContext(`
    setCurrentUser({ id: "account-b", user_metadata: {} });
    currentProfile = { id: "account-b", handle: "member-b" };
  `, context);
  profileResponse.resolve({
    data: { id: "account-a", handle: "member-a", birth_year: 1980 },
    error: null
  });

  assert.equal(await accountAProfile, null);
  const profile = vm.runInContext("({ ...currentProfile })", context);
  assert.equal(JSON.stringify(profile), JSON.stringify({ id: "account-b", handle: "member-b" }));
});

test("delayed same-artist enrichment from account A cannot repaint account B detail", async () => {
  const accountAIdentity = deferred();
  const renderWrites = [];
  const selectedItemDetail = {
    dataset: {},
    _html: "",
    set innerHTML(value) {
      this._html = String(value);
      renderWrites.push(this._html);
    },
    get innerHTML() { return this._html; }
  };
  const context = vm.createContext({
    console,
    selectedItemDetail,
    remoteAccountAIdentity: accountAIdentity.promise,
    performance: { mark() {} },
    window: {
      setTimeout(callback) { callback(); },
      BOMArtistUI: {
        renderLoading: () => "loading",
        render: (model) => `${model.owner}:${model.enriched ? "enriched" : "local"}`,
        renderDiscography() {},
        renderTracks() {}
      },
      BOMArtistHeroPolicy: { select: async () => ({ url: "" }) }
    }
  });
  vm.runInContext(`
    let currentUser = { id: "account-a" };
    let privateSessionGeneration = 1;
    function capturePrivateSession() {
      return { generation: privateSessionGeneration, userId: String(currentUser?.id || "") };
    }
    function isPrivateSessionCurrent(snapshot) {
      return snapshot?.generation === privateSessionGeneration && snapshot.userId === String(currentUser?.id || "");
    }
    function renderSelectedItem() {}
    renderSelectedItem.generation = 1;
    let artistRenderGeneration = 0;
    const artistItem = { type: "artist", name: "Same Artist" };
    let selectedItem = artistItem;
    const excludedReleaseGroupIds = new Set();
    function isStageOnePresentation() { return true; }
    function buildSelectedBackButton() { return ""; }
    function getSavedAlbumsByArtist() { return []; }
    function getSavedSongsByArtist() { return []; }
    function getAlbumArtworkUrl() { return ""; }
    function buildStageOneArtistModel(input) {
      return { owner: input.artistData?.owner || "none", enriched: Boolean(input.artistDetail) };
    }
    function getSelectedArtistIdFallback() { return ""; }
    async function resolveArtistIdByName() {
      return currentUser.id === "account-a" ? remoteAccountAIdentity : "artist-b";
    }
    async function loadManualArtistHero() { return null; }
    async function resolveArtistIdentityForImage(_name, artistId) {
      return { artistId, detail: { type: "Group" } };
    }
    async function fetchMostCompleteArtistDiscography() {
      return { artistId: "", albums: [], catalogueLoadFailed: false };
    }
    function mergeArtistDiscographyAlbums() { return []; }
    async function fetchArtistDetail() { return null; }
    async function fetchArtistImagePremium() { return ""; }
    function updateStickyPlayer() {}
  `, context);
  vm.runInContext(section("async function renderStageOneArtist", "let artistRenderGeneration"), context);
  vm.runInContext(section("async function renderArtistDetail", "function isStageOnePresentation"), context);

  const accountARender = vm.runInContext(`
    renderArtistDetail(artistItem, { owner: "account-a", albums: [], artistSongs: [] }, {
      sessionSnapshot: capturePrivateSession(),
      parentRenderGeneration: 1
    })
  `, context);
  await new Promise((resolve) => setImmediate(resolve));

  vm.runInContext(`
    currentUser = { id: "account-b" };
    privateSessionGeneration += 1;
    artistRenderGeneration += 1;
    renderSelectedItem.generation = 2;
  `, context);
  renderWrites.length = 0;
  const accountBRender = vm.runInContext(`
    renderArtistDetail(artistItem, { owner: "account-b", albums: [], artistSongs: [] }, {
      sessionSnapshot: capturePrivateSession(),
      parentRenderGeneration: 2
    })
  `, context);
  await accountBRender;
  accountAIdentity.resolve("artist-a");
  await accountARender;

  assert.equal(renderWrites.some((value) => value.startsWith("account-a:")), false);
  assert.equal(renderWrites.at(-1), "account-b:enriched");
});
