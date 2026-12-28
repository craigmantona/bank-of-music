import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { readFile } from "node:fs/promises";
const [album, css, app] = await Promise.all(["bom-album.js", "bom-foundation.css", "app.js"].map(file => readFile(new URL("../" + file, import.meta.url), "utf8")));
function harness() {
  const listeners = {};
  const document = { addEventListener: (name, callback, capture) => { listeners[name] = { callback, capture }; } };
  const window = {};
  vm.runInNewContext(album, { window, document });
  return { ui: window.BOMAlbumUI, listeners };
}
test("loading presentation contains escaped identity, given cover, navigation and stable accessible status", () => {
  const { ui } = harness();
  const html = ui.renderLoading({ title: '<New & Album>', artist: 'A "Band"', artworkUrl: 'https://example.test/cover?x=1&y=2', backControlHtml: '<button>Back</button>' });
  assert.match(html, /<h1 tabindex="-1">&lt;New &amp; Album&gt;<\/h1>/);
  assert.match(html, /A &quot;Band&quot;/);
  assert.match(html, /src="https:\/\/example.test\/cover\?x=1&amp;y=2"/);
  assert.match(html, /<button>Back<\/button>/);
  assert.match(html, /role="status">Getting your album ready/);
  assert.match(html, /bom-vinyl-record" aria-hidden="true"/);
  assert.match(html, /bom-vinyl-messages" aria-hidden="true"/);
  assert.equal((html.match(/role="status"/g) || []).length, 1);
});
test("missing or broken artwork retains a sleeve placeholder", () => {
  const { ui, listeners } = harness();
  assert.doesNotMatch(ui.renderLoading({ title: "Unknown" }), /<img/);
  assert.match(ui.renderLoading({ title: "Unknown" }), /bom-vinyl-placeholder/);
  const target = { hidden: false, classList: { contains: name => name === "bom-vinyl-cover-image" } };
  assert.equal(listeners.error.capture, true);
  listeners.error.callback({ target });
  assert.equal(target.hidden, true);
});
test("motion is CSS-only, disabled for reduced-motion, and the track transition is conditional", () => {
  assert.match(css, /bom-vinyl-disc[\s\S]*?animation: bom-vinyl-spin 5s linear infinite/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.bom-vinyl-record, \.bom-vinyl-disc, \.bom-vinyl-messages span, \.bom-vinyl-tracks-ready \{ animation: none; \}/);
  assert.match(app, /if \(reveal && model\.tracks\.length\) \{/);
  assert.doesNotMatch(album.slice(album.indexOf("function renderLoading"), album.indexOf("function duration")), /setInterval|setTimeout/);
});
