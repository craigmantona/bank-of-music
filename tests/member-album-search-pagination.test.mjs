import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const source = (start, end) => app.slice(app.indexOf(start), app.indexOf(end, app.indexOf(start)));
const releases = (first, last) => Array.from({ length: last - first + 1 }, (_, i) => ({
  id: `release-${i + first}`, title: `Album ${i + first}`, status: "Official",
  "artist-credit": [{ name: "Ensemble" }],
  "release-group": { id: `group-${i + first}`, "primary-type": "Album" }
}));

function searchFixture(total) {
  const requests = [];
  const context = vm.createContext({
    AbortController,
    sortBySearchScore: items => items,
    getAlbumArtworkUrl: album => album.cover_art_url,
    isPrivateSessionCurrent: session => session === "member",
    invokeMemberCatalogue: async request => {
      requests.push(request.offset);
      const end = Math.min(total, request.offset + 60);
      return {
        ok: true,
        results: { releases: releases(request.offset + 1, end) },
        next_album_offset: end < total ? end : null
      };
    },
    memberSearchCatalogueMatches: async () => [{
      id: 901, title: "BOM catalogue edition", artist: "Ensemble", external_source: "musicbrainz",
      external_id: "canonical-61", musicbrainz_release_group_id: "group-61", cover_art_url: "bom-cover"
    }]
  });
  vm.runInContext(
    source("function mapMusicBrainzSearchAlbums(", "async function memberSearchCatalogueMatches(") +
    source("function mergeMemberSearchAlbums(", "function mergeSearchResultGroups(") +
    source("let globalSearchGeneration = 0;", "const MUSICBRAINZ_REQUEST_TIMEOUT_MS").replace(
      /function updateMemberAlbumResults\([\s\S]+?\n}\n\n(?=async function loadMoreMemberAlbums)/,
      "function updateMemberAlbumResults() {}\n\n"
    ) + "\nfunction setSearch(state) { memberAlbumSearch = state; }", context
  );
  const state = {
    query: "Ensemble", generation: 0, session: "member", visible: 5,
    nextOffset: total > 60 ? 60 : null,
    albums: context.mapMusicBrainzSearchAlbums({ releases: releases(1, Math.min(total, 60)) }, "Ensemble")
  };
  context.setSearch(state);
  return { context, requests, state };
}

for (const total of [30, 60, 125]) {
  test(`member search reaches all ${total} eligible albums, spending requests only after cached results are visible`, async () => {
    const { context, requests, state } = searchFixture(total);
    while (state.visible < state.albums.length) await context.loadMoreMemberAlbums();
    assert.deepEqual(requests, []);
    while (state.nextOffset !== null || state.visible < state.albums.length) await context.loadMoreMemberAlbums();
    assert.equal(state.visible, total);
    assert.equal(new Set(state.albums.map(album => album.releaseGroupId)).size, total);
    assert.deepEqual(requests, total > 60 ? [60, 120] : []);
    if (total > 60) assert.equal(state.albums.find(album => album.releaseGroupId === "group-61").savedAlbumId, 901);
  });
}

test("paged results preserve album filters, reuse an existing BOM edition and deduplicate across pages", () => {
  const { context } = searchFixture(30);
  const [duplicate, eligible, live] = releases(1, 3);
  duplicate.id = "alternate-release-1";
  live["release-group"]["secondary-types"] = ["Live"];
  const page = context.mapMusicBrainzSearchAlbums({ releases: [duplicate, eligible, live] }, "Ensemble");
  const previous = context.mapMusicBrainzSearchAlbums({ releases: releases(1, 1) }, "Ensemble");
  const results = context.mergeMemberSearchAlbums(previous, page, [{
    id: 44, artist: "Ensemble", title: "Saved", musicbrainz_release_group_id: "group-1",
    musicbrainz_release_id: "canonical-1"
  }]);
  assert.deepEqual(Array.from(results, album => album.releaseGroupId), ["group-1", "group-2"]);
  assert.equal(results[0].title, "Saved");
  assert.equal(results[0].externalId, "canonical-1");
});

test("failed album page leaves its cursor and existing results available for retry", async () => {
  const { context, state } = searchFixture(125);
  while (state.visible < state.albums.length) await context.loadMoreMemberAlbums();
  context.invokeMemberCatalogue = async () => ({ ok: false });
  await context.loadMoreMemberAlbums();
  assert.equal(state.nextOffset, 60);
  assert.equal(state.visible, 60);
  assert.match(state.message, /temporarily unavailable/);
});
