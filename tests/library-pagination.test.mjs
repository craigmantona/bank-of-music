import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const app = await readFile(new URL("../app.js", import.meta.url), "utf8");

function extract(start, end) {
  const from = app.indexOf(start);
  return app.slice(from, app.indexOf(end, from));
}

function makeRows(length, prefix) {
  return Array.from({ length }, (_, index) => ({
    id: index + 1,
    title: `${prefix} ${String(index).padStart(4, "0")}`,
    artist_name: `${prefix} ${String(index).padStart(4, "0")}`
  }));
}

function createLibraryContext(tableRows, fail = null, currentUser = { id: "listener" }) {
  const calls = [];
  const expectedUserId = currentUser?.id || null;
  const capturePrivateSession = (userId = expectedUserId) => ({ userId: userId || null, generation: 1 });
  const isPrivateSessionCurrent = snapshot => snapshot?.userId === expectedUserId && snapshot?.generation === 1;
  const assertPrivateSessionCurrent = snapshot => {
    if (!isPrivateSessionCurrent(snapshot)) throw new Error("stale private session");
  };
  const supabaseClient = {
    from(table) {
      const filters = [];
      const query = {
        select(columns) {
          calls.push([table, "select", columns]);
          return this;
        },
        order(column, options) {
          calls.push([table, "order", column, options]);
          return this;
        },
        eq(column, value) {
          filters.push([column, value]);
          return this;
        },
        async range(from, to) {
          calls.push([table, "range", from, to]);
          if (fail?.table === table && fail?.from === from && fail.remaining !== 0) {
            if (Number.isInteger(fail.remaining)) fail.remaining -= 1;
            return { data: null, error: new Error(fail.message) };
          }
          const rows = (tableRows[table] || []).filter(row => filters.every(([column, value]) => row[column] === value));
          return { data: rows.slice(from, to + 1), error: null };
        }
      };
      return query;
    }
  };
  const context = vm.createContext({
    supabaseClient,
    console: { error() {} },
    getBoundedCatalogueDiagnostic: error => ({ name: error?.name || "Error", code: "", status: null }),
    allAlbums: [],
    allSongs: [],
    allAlbumRatings: [],
    allSongRatings: [],
    communityAlbumRatingSummariesById: new Map(),
    communitySongRatingSummariesByKey: new Map(),
    adminAlbumRatingCountsById: new Map(),
    adminSongRatingCountsById: new Map(),
    allCanonicalRecordings: [],
    followedArtists: [],
    excludedReleaseGroupIds: new Set(),
    discoverAlbumStatsById: new Map(),
    currentUser,
    isAdmin: false,
    capturePrivateSession,
    isPrivateSessionCurrent,
    assertPrivateSessionCurrent,
    normaliseCommunityRatingCountBand: value => ["3–5", "6–10", "11+"].includes(value) ? value : ""
  });
  vm.runInContext(
    extract("async function fetchAllRows", "async function followArtistByName"),
    context
  );
  return { context, calls };
}

test("loadLibrary loads all 1,141 albums and preserves title ordering", async () => {
  const albums = makeRows(1141, "Album");
  const { context, calls } = createLibraryContext({
    albums,
    songs: [],
    ratings: [],
    song_ratings: [],
    community_album_rating_summaries: [],
    community_song_rating_summaries: [],
    canonical_recordings: [],
    followed_artists: [],
    catalogue_release_group_exclusions: []
  });

  await context.loadLibrary();

  assert.equal(context.allAlbums.length, 1141);
  assert.equal(context.allAlbums[0].title, "Album 0000");
  assert.equal(context.allAlbums.at(-1).title, "Album 1140");
  assert.deepEqual(calls.filter(call => call[0] === "albums" && call[1] === "range"), [
    ["albums", "range", 0, 999],
    ["albums", "range", 1000, 1999]
  ]);
  assert.deepEqual(
    calls.filter(call => call[0] === "albums" && call[1] === "order")
      .map(call => [call[2], call[3]?.ascending]),
    [["title", true], ["id", true], ["title", true], ["id", true]]
  );
});

test("pagination continues through full pages until a short final page", async () => {
  const { context, calls } = createLibraryContext({ albums: makeRows(2001, "Album") });

  const albums = await context.fetchAllRows("albums", "title");

  assert.equal(albums.length, 2001);
  assert.deepEqual(calls.filter(call => call[1] === "range").map(call => call.slice(2)), [
    [0, 999],
    [1000, 1999],
    [2000, 2999]
  ]);
});

test("pagination propagates a later-page error instead of returning partial rows", async () => {
  const { context } = createLibraryContext(
    { albums: makeRows(1141, "Album") },
    { table: "albums", from: 1000, message: "page unavailable" }
  );

  await assert.rejects(context.fetchAllRows("albums", "title"), /page unavailable/);
});

test("simultaneous catalogue callers share one successful underlying load", async () => {
  const { context, calls } = createLibraryContext({
    albums: [], songs: [], ratings: [], song_ratings: [], canonical_recordings: [],
    followed_artists: [], catalogue_release_group_exclusions: []
  });

  const results = await Promise.all([context.loadLibrary(), context.loadLibrary(), context.loadLibrary()]);

  assert.equal(results.length, 3);
  for (const table of ["albums", "songs", "ratings", "song_ratings", "community_album_rating_summaries", "community_song_rating_summaries", "canonical_recordings", "followed_artists", "catalogue_release_group_exclusions"]) {
    assert.equal(calls.filter(call => call[0] === table && call[1] === "range").length, 1, table);
  }
});

test("a failed shared catalogue load clears so a later call can retry", async () => {
  const { context, calls } = createLibraryContext({
    albums: [], songs: [], ratings: [], song_ratings: [], canonical_recordings: [],
    followed_artists: [], catalogue_release_group_exclusions: []
  }, { table: "albums", from: 0, message: "truncated response", remaining: 1 });

  const failed = await Promise.allSettled([context.loadLibrary(), context.loadLibrary(), context.loadLibrary()]);
  assert.deepEqual(failed.map(result => result.status), ["rejected", "rejected", "rejected"]);
  assert.equal(calls.filter(call => call[0] === "albums" && call[1] === "range").length, 1);

  await context.loadLibrary();
  assert.equal(calls.filter(call => call[0] === "albums" && call[1] === "range").length, 2);
});

test("loadLibrary paginates owner ratings, privacy-safe summaries, and followed artists", async () => {
  const tableRows = {
    albums: [],
    songs: [],
    ratings: makeRows(1001, "Rating").map(row => ({ ...row, user_id: "listener", album_id: row.id, rating: 8 })),
    song_ratings: makeRows(1002, "Song rating").map(row => ({ ...row, user_id: "listener", song_id: row.id, canonical_song_id: null, rating: 7 })),
    community_album_rating_summaries: makeRows(1001, "Album summary").map(row => ({ album_id: row.id, rounded_average: 8, rating_count_band: "3–5" })),
    community_song_rating_summaries: makeRows(1002, "Song summary").map(row => ({ rating_key: `song:${row.id}`, song_id: row.id, canonical_song_id: null, rounded_average: 7, rating_count_band: "3–5" })),
    canonical_recordings: [],
    followed_artists: makeRows(1003, "Artist")
  };
  const { context, calls } = createLibraryContext(tableRows);

  await context.loadLibrary();

  assert.equal(context.allAlbumRatings.length, 1001);
  assert.equal(context.allSongRatings.length, 1002);
  assert.equal(context.followedArtists.length, 1003);
  for (const table of ["ratings", "song_ratings", "community_album_rating_summaries", "community_song_rating_summaries", "followed_artists"]) {
    assert.deepEqual(calls.filter(call => call[0] === table && call[1] === "range").map(call => call.slice(2)), [
      [0, 999],
      [1000, 1999]
    ]);
  }
  assert.equal(calls.find(call => call[0] === "ratings" && call[1] === "select")?.[2], "user_id,album_id,rating");
  assert.equal(calls.find(call => call[0] === "song_ratings" && call[1] === "select")?.[2], "user_id,song_id,canonical_song_id,rating");
  assert.equal(calls.find(call => call[0] === "followed_artists" && call[1] === "select")?.[2], "artist_name");
});

test("signed-out full catalogue loading never requests raw rating rows", async () => {
  const { context, calls } = createLibraryContext({ albums: [], songs: [] }, null, null);
  await context.loadLibrary();
  assert.equal(calls.some(call => ["ratings", "song_ratings"].includes(call[0])), false);
  assert.equal(context.allAlbumRatings.length, 0);
  assert.equal(context.allSongRatings.length, 0);
});

test("search and Quick Rate retain their existing pagination implementations", () => {
  const loadLibrary = extract("async function loadLibrary", "async function followArtistByName");
  assert.match(loadLibrary, /fetchAllRows\("albums", "title"\)/);
  assert.match(app, /function getPredictiveCatalogue\(\)[\s\S]*?\.range\(offset, offset \+ 999\)/);
  assert.match(app, /async function fetchQuickRateRows[\s\S]*?\.range\(offset, offset \+ 999\)/);
});
