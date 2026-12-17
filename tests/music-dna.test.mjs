import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { normalizeRatings, summarize, identity, rankGroups, loadRatings } = require("../bom-music-dna.js");
const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");

function row(overrides = {}) {
  return {
    kind: 2, rating_id: "1", score: "9", item_id: "33", canonical_id: "recording-1",
    canonical_rating: false, first_rated_at: "2024-01-01T00:30:00+01:00",
    title: "A track", artist: "Artist A", artist_id: "artist-1", album_ids: ["28"], release_year: 1979,
    year_source: "track-album-release", ...overrides
  };
}

test("DNA preserves score zero, decimals and exact tens, and counts one rating per recording", () => {
  const ratings = normalizeRatings([
    row(),
    row({ rating_id: "2", canonical_rating: true, score: "10", first_rated_at: "2025-02-01T00:00:00Z" }),
    row({ kind: 1, item_id: "28", canonical_id: null, score: "0", title: "Album", album_ids: ["28"] }),
    row({ kind: 1, item_id: "29", canonical_id: null, score: "9.995", title: "Another edition", album_ids: ["29"] }),
    row({ kind: 3, item_id: "4", canonical_id: null, score: "10", title: "Unknown chart entry",
      release_year: null, first_rated_at: null, year_source: null }),
    row({ item_id: "35", canonical_id: null, score: null }),
    row({ item_id: "36", canonical_id: null, score: "11" })
  ]);
  assert.deepEqual(ratings.map((rating) => rating.score), [10, 0, 9.995, 10]);
  const summary = summarize(ratings);
  assert.deepEqual(summary.perfect.map((rating) => rating.title), ["A track", "Unknown chart entry"]);
  assert.equal(summary.albums.length, 2);
  assert.deepEqual(summary.decades.map((group) => [group.label, group.rows.length]), [["1970s", 3], ["Unknown", 1]]);
  assert.equal(summary.periods[0].label, "2023");
  assert.equal(summary.periods[0].rows.length, 3);
  assert.equal(identity(ratings, summary).title, "Your taste is taking shape");
});

test("DNA groups stable artist IDs and keeps unverified joint and conflicting credits distinct", () => {
  const ratings = normalizeRatings([
    row({ artist: "Simon & Garfunkel", artist_id: null }),
    row({ canonical_id: "2", artist: "A. Artist", release_year: 2022 }),
    row({ canonical_id: "3", artist: "A Artist", release_year: 2000 }),
    row({ canonical_id: "4", artist: "A Artist", artist_id: "artist-2", score: "10" }),
    row({ canonical_id: "5", artist: null, artist_id: null, release_year: null })
  ]);
  const { artists } = summarize(ratings);
  assert.deepEqual(artists.map((group) => [group.key, group.rows.length]),
    [["simon & garfunkel", 1], ["artist-1", 2], ["artist-2", 1], ["", 1]]);
  assert.equal(rankGroups(artists, "count", 2)[0].key, "artist-1");
  assert.equal(rankGroups(artists, "average", 1)[0].key, "artist-2");
});

test("load never returns partial scores or renders a stale member's late response", async () => {
  let current = true;
  let respond;
  const client = {
    rpc(name, params) {
      assert.equal(name, "get_my_music_dna_ratings");
      assert.deepEqual(params, { p_after_kind: 0, p_after_id: "0", p_limit: 200 });
      return { abortSignal: () => new Promise((resolve) => { respond = resolve; }) };
    }
  };
  const request = loadRatings(client, new AbortController().signal, () => current);
  current = false;
  respond({ data: [row()], error: null });
  await assert.rejects(request, { name: "AbortError" });

  const controller = new AbortController();
  const closed = loadRatings(client, controller.signal, () => true);
  controller.abort();
  respond({ data: [row()], error: null });
  await assert.rejects(closed, { name: "AbortError" });
});

test("cursor paging preserves bigint IDs, changes kind, and rejects a repeated page", async () => {
  const initial = 9007199254740992n;
  const firstPage = Array.from({ length: 200 }, (_, index) => row({
    kind: 1,
    rating_id: String(initial + BigInt(index)),
    item_id: String(initial + BigInt(index))
  }));
  const last = firstPage.at(-1).rating_id;
  let calls = 0;
  const client = {
    rpc(_, params) {
      calls++;
      if (calls === 2) assert.deepEqual(params, { p_after_kind: 1, p_after_id: last, p_limit: 200 });
      return { abortSignal: async () => ({ data: calls === 1 ? firstPage : [row()], error: null }) };
    }
  };
  assert.equal((await loadRatings(client, new AbortController().signal, () => true)).length, 201);
  assert.equal(calls, 2);

  const repeated = { rpc: () => ({ abortSignal: async () => ({ data: firstPage, error: null }) }) };
  await assert.rejects(loadRatings(repeated, new AbortController().signal, () => true), /invalid.*page/i);
  const fails = { rpc: () => ({ abortSignal: async () => ({ error: { message: "sensitive test data" } }) }) };
  await assert.rejects(loadRatings(fails, new AbortController().signal, () => true), /ratings unavailable/);
});

test("account menus lazy-load DNA, and the private view has no sharing, persistence or remote assets", () => {
  const app = read("app.js");
  const html = read("index.html");
  const source = read("bom-music-dna.js");
  assert.match(app, /async function openMyMusicDna\(\) \{\s+if \(!currentUser \|\| currentUser\.is_anonymous\) return/);
  assert.match(app, /const isCurrent = \(\) => pageGeneration === myMusicDnaPageGeneration\s+&& isPrivateSessionCurrent\(session\)/);
  assert.match(app, /function invalidatePrivateSessionState\(\) \{\s+window\.BOMMusicDna\?\.close\(\)/);
  assert.match(app, /window\.addEventListener\("pagehide", \(\) => \{\s+myMusicDnaPageGeneration \+= 1;\s+window\.BOMMusicDna\?\.close\(\)/);
  assert.match(app, /cache: "no-store"/);
  assert.match(read("bom-foundation.js"), /state\.canOpenMusicDna.+data-bom-account="music-dna"/);
  assert.doesNotMatch(html, /bom-music-dna\.(?:js|css)/);
  assert.match(source, /node\.textContent = text/);
  assert.match(source, /view\.controller\.abort\(\);\s+view\.dialog\.replaceChildren\(\)/);
  assert.doesNotMatch(source, /innerHTML|insertAdjacentHTML|\b(?:localStorage|sessionStorage|indexedDB|sendBeacon|fetch|history)\b|\.channel\(|http[s]?:\/\//);
  for (const asset of ["bom-music-dna.js", "bom-music-dna.css"]) {
    assert.equal(read("public/" + asset), read(asset));
  }
});
