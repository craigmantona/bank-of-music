import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const read = path => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const [app, html, client, css, migration, futureGrants, rollback, manifestJson, featureMigration] = await Promise.all([
  read("app.js"), read("index.html"), read("bom-christmas-number-one.js"),
  read("bom-christmas-number-one.css"), read("supabase/migrations/20261119120000_bom_christmas_number_one.sql"),
  read("supabase/operations/future-public-launch/20261119123000_bom_christmas_number_one_public_permissions.sql"),
  read("supabase/operations/20261119_bom_christmas_number_one_rollback.sql"), read("christmas-100.json"),
  read("supabase/migrations/20261208141841_bom_feature_management.sql")
]);
const manifest = JSON.parse(manifestJson);

function clientHelpers(confirm, document, bridge) {
  const context = { document, window: { confirm, BOMPresentationBridge: bridge, setInterval() { return 1; }, clearInterval() {} }, Date, Intl, Object, Array, String, Number, Math };
  vm.runInNewContext(client, context);
  return context.window.BOMChristmasNumberOneUI;
}

test("the new vote is default-off and has no public navigation or automatic December activation", () => {
  assert.match(featureMigration, /\('christmas-number-one', 'admin_preview'\)/);
  assert.match(featureMigration, /require[s]? approved public RPC grants/);
  assert.doesNotMatch(html, /data-bom-action="christmas-number-one"|Christmas Number 1<\/button>/);
  assert.match(html, /data-admin-only="true" aria-labelledby="bomFeatureManagementTitle"[\s\S]*id="christmasNumberOneAdminPreview"/);
  assert.match(app, /if \(!currentUser \|\| !isAdmin\) throw new Error\("Christmas Number 1 preview requires an administrator account\."\)/);
  assert.match(app, /memberFeatureMode\("christmas-number-one"\) !== "live"/);
  assert.match(app, /competition\.data\?\.votingApproved/);
  assert.match(app, /BOM_DISABLE_OPTIONAL_EDGE_ADMIN_TOOLS !== true/);
  assert.match(app, /script\.src = "bom-christmas-number-one\.js\?v=7"/);
  assert.match(app, /style\.href = "bom-christmas-number-one\.css\?v=5"/);
  assert.equal(/<script[^>]+bom-christmas-number-one\.js/.test(html), false);
});

test("the UK deadline, Christmas Eve reveal and countdown are exact", () => {
  const ui = clientHelpers();
  const schedule = { opensAt: "2026-12-01T00:00:00Z", closesAt: "2026-12-21T00:00:00Z", revealsAt: "2026-12-24T00:00:00Z" };
  assert.equal(ui.countdownLabel(schedule, new Date("2026-11-30T23:59:59Z")), "Voting opens in 0d 0h 0m 1s");
  assert.equal(ui.countdownLabel(schedule, new Date("2026-12-20T23:59:59Z")), "Voting closes in 0d 0h 0m 1s");
  assert.equal(ui.countdownLabel(schedule, new Date("2026-12-21T00:00:00Z")), "Reveal in 3d 0h 0m 0s");
  assert.equal(ui.countdownLabel(schedule, new Date("2026-12-24T00:00:00Z")), "Christmas Eve reveal time reached");
  assert.match(migration, /make_timestamptz\(p_year, 12, 21, 0, 0, 0, 'Europe\/London'\)/);
  assert.match(migration, /'lastVotingMinute', make_timestamptz\(p_year, 12, 20, 23, 59, 0, 'Europe\/London'\)/);
  assert.match(migration, /'revealsAt', make_timestamptz\(p_year, 12, 24, 0, 0, 0, 'Europe\/London'\)/);
});

test("admin preview voting is isolated and official RPCs remain permission-gated", () => {
  assert.match(migration, /create table public\.christmas_number_one_votes/);
  assert.match(migration, /create table public\.christmas_number_one_preview_votes/);
  assert.match(migration, /create table public\.christmas_number_one_preview_tie_resolutions/);
  assert.match(migration, /primary key \(year, user_id\)/);
  assert.match(migration, /officialVotesAffected', false/);
  assert.match(migration, /private\.require_bom_admin\(\)/);
  assert.match(app, /const previewResults = scenario !== "official"/);
  assert.match(client, /Official results and approvals/);
  assert.match(client, /Live official votes · admin only/);
  for (const signature of [
    "cast_bom_christmas_number_one_vote\\(smallint, uuid\\)",
    "get_bom_christmas_number_one_state\\(smallint\\)",
    "get_bom_christmas_number_one_archive\\(\\)"
  ]) assert.match(migration, new RegExp(`revoke all on function public\\.${signature} from public, anon, authenticated`));
  assert.match(futureGrants, /FUTURE PUBLIC LAUNCH ONLY/);
  assert.match(futureGrants, /grant execute on function public\.cast_bom_christmas_number_one_vote/);
  assert.doesNotMatch(migration, /grant execute on function public\.cast_bom_christmas_number_one_vote/);
});

test("the UI provides search, changeable saved selection, listening links and admin-only standings", () => {
  for (const pattern of [/Search the curated 100/, /Only the latest selection counts/, /Confirm preview vote/, /Saved preview selection/, /Listen on Spotify/, /ADMIN ONLY · HIDDEN FROM MEMBERS/, /Preview turnout/]) assert.match(client, pattern);
  assert.match(client, /saveChristmasNumberOneAdminPreviewVote/);
  assert.match(client, /Result view/);
  assert.match(client, /Simulated first-place tie/);
  assert.match(client, /Document the tied winner/);
  assert.match(client, /Preview data only · no official vote, annual approval, result snapshot or audit record is changed/);
  assert.match(app, /resolve_bom_admin_christmas_number_one_preview_tie/);
  assert.match(app, /The catalogue tools could not load, but isolated admin previews remain available/);
  assert.match(client, /manageChristmasNumberOneYear/);
  assert.match(client, /openPublic/);
  assert.match(client, /data-cno-public-year/);
  assert.match(client, /data-cno-public-confirm/);
  assert.match(client, /Lower-rank vote ties use title A–Z ordering/);
  assert.match(css, /@media\(max-width:760px\)/);
  assert.match(css, /@media\(max-width:430px\)/);
  assert.match(css, /\.bom-cno-toolbar input,.bom-cno-toolbar select,.bom-cno-toolbar button\{min-height:44px/);
  assert.match(css, /min-height:55px/);
  assert.match(css, /\.bom-cno-vote-panel h3,\.bom-cno-results h3,\.bom-cno-archive h3\{color:var\(--cno-ink\)\}/);
  assert.match(css, /\.bom-cno-admin \.sr-only/);
  assert.match(css, /@media\(prefers-reduced-motion:reduce\)/);
});

test("the static UK favourites order is default, maintainable and independent of vote totals", () => {
  const ui = clientHelpers();
  const candidates = manifest.tracks.map((track, index) => ({ id: String(index + 1), title: track.title, artist: track.artist }));
  const rankedKeys = new Set(Array.from(ui.popularFirstOrder, pair => `${pair[0]}\u0000${pair[1]}`));
  const catalogueKeys = new Set(candidates.map(candidate => `${candidate.title}\u0000${candidate.artist}`));
  assert.equal(manifest.tracks.length, 100);
  assert.equal(rankedKeys.size, 40);
  for (const key of rankedKeys) assert.ok(catalogueKeys.has(key), `ranked favourite is not in the curated Christmas 100: ${key}`);

  const top20 = Array.from(ui.sortCandidates(candidates, "popular").slice(0, 20), candidate => `${candidate.title} — ${candidate.artist}`);
  assert.deepEqual(top20, [
    "Last Christmas — Wham!",
    "All I Want for Christmas Is You — Mariah Carey",
    "Fairytale of New York — The Pogues feat. Kirsty MacColl",
    "Merry Xmas Everybody — Slade",
    "I Wish It Could Be Christmas Everyday — Wizzard",
    "Driving Home for Christmas — Chris Rea",
    "Merry Christmas Everyone — Shakin' Stevens",
    "Rockin' Around the Christmas Tree — Brenda Lee",
    "Do They Know It's Christmas? — Band Aid",
    "Step Into Christmas — Elton John",
    "Santa Tell Me — Ariana Grande",
    "Underneath the Tree — Kelly Clarkson",
    "Happy Xmas (War Is Over) — John Lennon & Yoko Ono",
    "Wonderful Christmastime — Paul McCartney",
    "Jingle Bell Rock — Bobby Helms",
    "One More Sleep — Leona Lewis",
    "White Christmas — Bing Crosby",
    "Stop the Cavalry — Jona Lewie",
    "Stay Another Day — East 17",
    "Christmas Wrapping — The Waitresses"
  ]);

  const alphabetical = Array.from(ui.sortCandidates(candidates, "az"), candidate => `${candidate.title}\u0000${candidate.artist}`);
  const expectedAlphabetical = [...candidates].sort((a, b) => a.title.localeCompare(b.title, "en-GB", { sensitivity: "base" })
    || a.artist.localeCompare(b.artist, "en-GB", { sensitivity: "base" })
    || a.id.localeCompare(b.id, "en-GB")).map(candidate => `${candidate.title}\u0000${candidate.artist}`);
  assert.deepEqual(alphabetical, expectedAlphabetical);
  const search = ui.candidateCards(candidates, "", "", "hippopotamus", true, "popular");
  assert.equal(search.total, 1);
  assert.match(search.html, /I Want a Hippopotamus for Christmas/);
  assert.match(client, /Popular first/);
  assert.match(client, />A–Z</);
  assert.match(client, /never BOM vote totals/);
  assert.match(css, /\.bom-cno-catalogue-tools/);
  assert.match(css, /\.bom-cno-sort button\{min-height:48px/);
});

test("winner reveal blocks unresolved first-place ties and renders a transparent top 10", () => {
  const ui = clientHelpers();
  const tie = ui.renderReveal({ year: 2026, publicationBlocked: true, leaderTie: [
    { title: "Song A", artist: "Artist A", votes: 20 }, { title: "Song B", artist: "Artist B", votes: 20 }
  ] }, { preview: true });
  assert.match(tie, /First place is tied/);
  assert.match(tie, /documented tie resolution/);
  assert.match(tie, /Publication blocked server-side/);
  const winner = ui.renderReveal({ year: 2026, publicationBlocked: false, winner: { title: "Song A", artist: "Artist A", votes: 20, tieResolved: true }, ranking: [
    { title: "Song A", artist: "Artist A", votes: 20, isTied: true }, { title: "Song B", artist: "Artist B", votes: 20, isTied: true }
  ] });
  assert.match(winner, /CHRISTMAS NUMBER 1 2026/);
  assert.match(winner, /documented first-place tie resolution/);
  assert.match(winner, /tied; ordered title A–Z/);
  assert.match(client, /Annual winners archive/);
  assert.match(client, /Unapproved years never appear here/);
});

test("schema enforcement is separate from 0–10 ratings and records every approval", () => {
  assert.doesNotMatch(migration, /\b(insert into|update|delete from) public\.song_ratings\b/i);
  assert.doesNotMatch(migration, /\b(insert into|update|delete from) public\.ratings\b/i);
  assert.match(migration, /officialApprovalsAffected', false/);
  assert.match(migration, /references public\.christmas_number_one_candidates/);
  assert.match(migration, /Choose a song from the curated Christmas 100/);
  assert.match(migration, /create table public\.christmas_number_one_admin_audit/);
  assert.match(migration, /length\(trim\(tie_resolution_note\)\) >= 20/);
  assert.match(migration, /Resolve and document the first-place tie before approving the reveal/);
  assert.match(migration, /result_snapshot = v_results/);
  assert.match(migration, /published Christmas Number 1 archive is permanent/);
  assert.match(rollback, /REVIEWED ROLLBACK PLAN — DO NOT APPLY AUTOMATICALLY/);
  assert.match(rollback, /export the six Christmas Number 1 tables/);
});

test("official Admin renders annual approval buttons and uses the existing voting handler", async () => {
  const ui = clientHelpers(() => true);
  const panel = { innerHTML: "" };
  const listeners = new Map();
  const container = {
    dataset: {},
    querySelector: () => panel,
    addEventListener: (event, callback) => listeners.set(event, callback)
  };
  const calls = [];
  let votingApproved = false;
  let turnout = 12;
  let publicationBlocked = false;
  let contribution = {};
  let now = new Date("2026-12-09T12:00:00Z");
  const schedule = { opensAt: "2026-12-01T00:00:00Z", closesAt: "2026-12-21T00:00:00Z", revealsAt: "2026-12-24T00:00:00Z" };
  const bridge = {
    async loadChristmasNumberOneAdminPreview(year) {
      return {
        state: { year, candidates: [], schedule },
        results: { year, turnout, publicationBlocked, ranking: [], leaderTie: [], ...contribution },
        release: { released: true, votingApproved, revealApproved: false }
      };
    },
    async manageChristmasNumberOneYear(year, action) {
      calls.push([year, action]);
      votingApproved = true;
    }
  };
  ui.mountAdmin(container, { bridge, year: 2026, now: () => now });
  await new Promise(resolve => setImmediate(resolve));
  assert.doesNotMatch(panel.innerHTML, /Official annual approvals/);

  const selectOfficial = () => listeners.get("change")({
    target: { value: "official", matches: selector => selector.includes("[data-cno-scenario]") }
  });
  await selectOfficial();
  assert.match(panel.innerHTML, /<section[^>]* aria-label="Official annual approvals">/);
  assert.match(panel.innerHTML, /<button type="button" data-cno-year-action="approve_voting">Approve annual voting<\/button>/);
  assert.match(panel.innerHTML, /data-cno-year-action="approve_reveal" disabled>Approve Christmas Eve reveal/);
  await listeners.get("click")({
    target: { closest: () => ({ dataset: { cnoYearAction: "approve_voting" }, textContent: "Approve annual voting" }) }
  });
  assert.deepEqual(calls, [[2026, "approve_voting"]]);
  assert.match(panel.innerHTML, /Voting approval recorded/);

  now = new Date("2026-12-22T12:00:00Z");
  publicationBlocked = true;
  await selectOfficial();
  assert.match(panel.innerHTML, /data-cno-year-action="approve_reveal" disabled/);
  publicationBlocked = false;
  turnout = 0;
  await selectOfficial();
  assert.match(panel.innerHTML, /data-cno-year-action="approve_reveal" disabled/);
  turnout = 12;
  await selectOfficial();
  assert.match(panel.innerHTML, /data-cno-year-action="approve_reveal">Approve Christmas Eve reveal/);
  const clickResults = () => listeners.get("click")({
    target: { closest: selector => selector.includes("data-cno-tab") ? { dataset: { cnoTab: "results" } } : null }
  });
  publicationBlocked = true;
  contribution = { contributionRule: "enabled", contributionSnapshotStatus: "invalid" };
  await selectOfficial();
  await clickResults();
  assert.match(panel.innerHTML, /cutoff snapshot is invalid/);
  assert.doesNotMatch(panel.innerHTML, /data-cno-resolve-tie/);

  publicationBlocked = false;
  contribution = { contributionRule: "enabled", contributionSnapshotStatus: "ready",
    contributionCalculation: { cutoff: schedule.closesAt, leaders: [
      { title: "A < B", artist: "Artist", votes: 12, songRatings: 2, albumRatings: 3, total: 5 }
    ] }
  };
  await selectOfficial();
  await clickResults();
  assert.match(panel.innerHTML, /<caption>Contribution totals at the voting cutoff on 21 Dec, 00:00 UK time/);
  assert.match(panel.innerHTML, /A &lt; B · Artist<\/th><td>12<\/td><td>2<\/td><td>3<\/td><td>5<\/td>/);
});

test("member voting explains the proposed rule before activation and keeps the Admin calculation private", async () => {
  let rule = "off";
  const dialog = {
    dataset: {}, setAttribute() {}, addEventListener() {}, querySelector() {},
    showModal() { this.open = true; }
  };
  const document = {
    getElementById() { return null; }, createElement() { return dialog; },
    body: { append(element) { element.isConnected = true; } }
  };
  const ui = clientHelpers(null, document, {
    async loadChristmasNumberOnePublicState() {
      return { phase: "open", schedule: {}, candidates: [], contributionRule: rule,
        contributionCalculation: { leaders: [{ title: "Hidden candidate", songRatings: 123456 }] } };
    }
  });
  await ui.openPublic("live");
  assert.doesNotMatch(dialog.innerHTML, /ratings their voters/);
  rule = "announced";
  await ui.openPublic("live");
  assert.match(dialog.innerHTML, /Proposed tie-break for this year, pending approval/);
  assert.match(dialog.innerHTML, /Every rating counts once, whatever its score/);
  rule = "enabled";
  await ui.openPublic("live");
  assert.match(dialog.innerHTML, /If songs tie for first/);
  assert.doesNotMatch(dialog.innerHTML, /pending approval|Hidden candidate|123456/);
});

test("public reveal hides exact counts below five, including the winner and zero-vote rows", () => {
  const ui = clientHelpers();
  const ranking = [0,1,4,5,7].map((votes, i) => ({title: "Sample track " + i, artist:"Sample artist",votes,position:i+1}));
  const html = ui.renderReveal({year:2026,winner:{...ranking[1],contributionTieBreak:true},ranking});
  assert.doesNotMatch(html,/\b(?:0|1|2|3|4) votes?\b/);
  assert.match(html,/5 votes/);
  assert.match(html,/7 votes/);
  assert.match(html,/won the member-contribution tie-break/);
  assert.match(html,/Vote counts are shown only for songs receiving at least five votes/);
  const redacted = ui.renderReveal({year:2026,winner:{title:"Private count",artist:"Artist"},ranking:[{title:"No count",artist:"Artist"}]});
  assert.doesNotMatch(redacted,/undefined votes|NaN votes|0 votes/);
});
