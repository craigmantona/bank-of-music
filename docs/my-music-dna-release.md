# My Music DNA 1.0 release record

Mixtape was approved as the version 1.0 visual design on 17 December 2026. [Draft PR #68](https://github.com/craigmantona/bank-of-music/pull/68) carries the approved candidate. Production release requires separate authorization.

## Candidate and scope

- Approved implementation commit `faf3b67939233721963d591ff652b5d6699fd9bf` on `codex/my-music-dna`.
- The signed-in Account menu opens a private dashboard with an identity backed by ratings, headline statistics, Mixtape insights, decade and artist rankings, album details, rating personality, Perfect 10s and musical evolution. Evolution groups currently saved ratings by when they were first recorded.
- The read-only `get_my_music_dna_ratings` RPC checks the caller on every rating source. Its only client execution grant is to the authenticated role, and the function excludes anonymous Auth identities. The browser clears private results on account change or page exit.
- The collage is a fixed first-party asset shared across members. Its asset requests carry no rating or album selection. The feature uses the existing Supabase Data API and Cloudflare static publication.
- Genre DNA is deferred pending reliable catalogue metadata. The My Trophy Room draft remains separate and frozen at `15b8e0eea5bef014976218ffc517fa4582eb7a53`. The feature branch introduces zero additional expenditure. [My Trophy Room PR #67](https://github.com/craigmantona/bank-of-music/pull/67)

## Verification

| Check | Result on the approved implementation |
| --- | --- |
| GitHub PR checks | Passed. 830 application tests, 398 database tests, static publication verification and Edge Function type checks. [Run 50075557283](https://github.com/craigmantona/bank-of-music/actions/runs/50075557283) |
| Local privacy checks | Passed. The invoker-only read returned each synthetic account's own rows, including for an administrator. The account menu fixture cleared private data on cross-tab account switch and sign-out. |
| Desktop and narrow browser layouts | Passed at desktop, 320 px and 390 px with empty, four-rating and 312-rating libraries. Evidence and yearly drill-downs, ranking filters, long-list paging and Back focus were exercised. |
| Physical iPhone Safari | Pending direct device results. Mirroring connected, but its screen capture stopped before the Safari checks. The encrypted local fixture was verified from the Mac. |
| Physical iPhone VoiceOver | Pending hands-on verification of announcements, rotor navigation and focus return on the device. |

For the physical results, record the device model, iOS version, candidate commit and pass or fail for each row below. Use the private fixture with synthetic ratings.

| Physical check | Expected result |
| --- | --- |
| Safari in portrait and landscape | Identity, cover collage, headline statistics and controls fit without horizontal scrolling. Larger text stays readable. |
| Empty, four-rating and 312-rating libraries | Empty state is clear, small library has one Perfect 10, and the extensive library has 312 ratings and 35 Perfect 10s. |
| Chapters, charts and drill-downs | Previous and Next move one chapter at a time. A chart opens the intended rating list, paging adds 20 items and Back restores the prior view and selection. |
| VoiceOver rotor, announcements and focus | Headings and controls are reachable and named. Chapter changes and chart results are announced. Opening a chart or list moves focus to its heading. Back and Close return focus to the initiating control. [Apple VoiceOver rotor guide](https://support.apple.com/en-gb/111796) |

## Freeze and release gates

1. Keep the approved implementation fixed while the physical check is open. A verified usability or accessibility issue can produce a new candidate with renewed checks. Record the results before marking the release candidate fully verified.
2. Keep PR #68 in draft until release authorization. Before any production action, record the active production frontend and migration ledger, confirm the intended protected-main commit and confirm the release uses the existing free infrastructure.
3. Once separately authorized, verify the single additive migration `20261217110821_my_music_dna.sql` and the release bundle in the approved non-production environment. Confirm the function uses invoker rights and that signed-out and anonymous users cannot read ratings. Confirm two distinct members can read only their own ratings.
4. If authorized for production, the reviewed migration must be present before serving the frontend that calls it. Verify the published commit and smoke-test the Account menu, My Music DNA and existing rating and Christmas voting flows. The current draft does not authorize these steps.
5. If release verification fails, use the previous approved frontend. If the new API itself must be disabled, use a reviewed follow-up that revokes execution of this feature function from the authenticated role. Preserve the underlying rating policies and existing seasonal migrations.

### Candidate asset checksums

The hashes below identify the approved published assets and migration independently of documentation edits.

| File | SHA-256 |
| --- | --- |
| `public/bom-music-dna.js` | `d6d7dffb428ff163f466c0dd0f733e206ab0121733a5549ab301d243e3e7408b` |
| `public/bom-music-dna.css` | `5d059f6e95e36b796abcdadf9ccc519c76d436a1485f070d1bfe2359b34b385b` |
| `public/assets/bom-music-dna-mixtape.webp` | `65927177fa1c45b6c2f5123c3c8661e5ed402463be12ca9381a7a1f5fa363530` |
| `supabase/migrations/20261217110821_my_music_dna.sql` | `4805ac5ec15563ccc83a5ffb551b9546c34e707d1203825a074bca014a1afc43` |
