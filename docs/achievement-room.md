# My Trophy Room implementation and release notes

## Baseline and plan

Start from protected main at `8faa594` (PR #66). Read-only production checks on
14 December 2026 confirmed the PR #66 migration, pg_cron, and the source tables
and indexes for the initial criteria. Christmas Top 100 and Christmas Number 1
were Live. Bond was Hidden. Use the actual production feature state at release.

1. Add a private definition registry, an unlock ledger, a progress cache, a
   coalescing queue, and audited administrative controls. Keep the room disabled
   until the owner reviews aggregate eligibility and explicitly activates it.
2. Use the room in the existing signed-in navigation and profile. Keep profile
   showcasing opt-in for each earned achievement.
3. Exercise isolated SQL and browser fixtures before preparing the draft PR.
   Keep publishing and all production operations outside this change.

## Visual approval

On 15 December 2026, the owner approved the Trophy Room design, layout and
achievement artwork on the Mac, then confirmed successful access and approved
the appearance on a physical iPhone using Safari. The approved visual baseline
for PR #67 is `217fe5c`. Retain the current layout, all 42 achievement designs
and the nine deferred definitions in Admin Preview. Visual approval and
successful iPhone access are recorded. The owner also reported that the
remaining physical iPhone Safari functional checks passed on 15 December 2026.
Managed Realtime verification and production release approval remain open.

## Evidence and deletion policy

- Album ratings count once per live catalogue album ID. A legacy text-only
  rating qualifies when the trimmed, case-insensitive artist and title match
  exactly one catalogue row and that row is live. The earliest retained timestamp
  for the resolved album contributes to dated milestones. Canonical duplicates
  share that identity, and the source rating rows are never updated. Report
  missing, ambiguous and inactive matches separately from eligible records.
- A track uses its verified canonical recording when available and the live
  occurrence otherwise. Count each once.
  A historical chart-entry-only rating counts toward Top of the Pops, where a
  trustworthy distinct recording key or exact chart identity is available.
  It does not add a second general track rating.
- Count a review once per live album when its stored review text has a
  non-whitespace character. Short reviews qualify. The current app only
  supports album reviews.
- Assess activity on distinct London calendar days and months from retained
  original rating timestamps. Existing review timestamps are client-writable,
  so reviews count toward lifetime totals only. Previously deleted
  contributions cannot be reconstructed. Joining age uses the Auth account
  creation date. Founding Member uses the existing protected verified flag.
- Release decades and centuries use recorded original album dates and verified
  track evidence (earliest known original catalogue appearance or verified
  chart date). Unknown dates contribute nothing. Artist awards use distinct
  normalised catalogue artist credits, excluding aggregate credits such as
  Various Artists. Collaborations count as the credited act as stored.
- Eligibility can decrease after a deletion or correction. An unlock is a
  permanent record of verified eligibility at award time. A correction requires
  an administrator, a reason, and an audit entry. Revoked awards are not
  automatically reinstated. Published criteria are immutable. A changed rule
  requires a new definition. Retrospective awards use the actual award time.
- From migration installation, including Hidden and Admin Preview, the private
  import ledger keeps only the registered member ID, verified MusicBrainz release
  group and completion time. A successful new catalogue import is required.
  Already-existing albums, attempts that did not complete, and inconsistent
  catalogue matches contribute nothing. The key prevents counting retries or
  multiple editions of a release group for the same member. Auth account deletion
  removes that member's rows. Hidden mode issues no awards or notices and exposes
  no progress. Once an import definition is approved for Live, previously verified
  imports can count. Credit retained historical evidence only when the existing
  success record and catalogue row verify it. Do not reconstruct missing events.
  Keep both import definitions in Admin Preview until their coverage is verified.
- The Tastemaker uses the existing explicit public top-albums opt-in with 10
  catalogue-linked ratings eligible for the public Top 10. Current publication is historical evidence only while it is
  still opted in. No older publication date is inferred.
- Game evidence is completed, server-scored Daily Challenge attempts. Browser
  games, guest plays and admin previews do not count. Music Genius means every
  question correct. Verify an intended public game launch before publishing.
- Christmas track awards use the exact edition's private manifest and that
  year's December in London, even if the configured window is wider. A vote
  award requires the same year's annual approval, same year's vote and timestamp
  inside the official voting window as well as any narrower achievement window.
  Source feature visibility also applies. An archived source can supply award
  evidence if the matching year was approved. Voting, the cutoff job, tie-break
  and reveal keep their existing code.
- Album completion criteria stay in Admin Preview while verified track-list
  completeness and recording matches are pending. One definition requires an
  album rating and all its eligible track ratings. The other requires all tracks
  across ten albums. Both accept any rating score.
- Track-list completeness, country and genre coverage, and publisher approval
  determine which criteria can be used for live awards. The private inventory
  records individual eligibility decisions. Referral criteria await a future system.

## Sources

- [Supabase Data API security](https://supabase.com/docs/guides/api/securing-your-api)
- [Supabase database functions](https://supabase.com/docs/guides/database/functions)
- [Supabase Realtime Postgres Changes](https://supabase.com/docs/guides/realtime/postgres-changes)

## Staging and eventual release

The migration creates an unexposed schema, three public RPCs and one read-only,
RLS-protected public signal carrying only member availability and its revision.
The signal uses the existing Supabase Realtime publication where available.
The settings row starts Hidden. The repository is public, so load the separate private seed with
a trusted database connection. The seed contains edition manifests, names and
artwork. It is idempotent and does not award achievements. Keep all snapshots
and screenshots containing unreleased or secret trophies out of the repository.

Check distribution and source visibility on an approved isolated restore before
any production award processing. With the room Hidden, run the Admin eligibility
report or have a trusted operator query
`bom_achievements.eligibility_page(NULL, 12)` in a read-only session and walk
the returned cursor to exhaustion. Record the eligible, publishable and
already-awarded totals per definition, and verify the underlying feature states
and seed manifest sizes. Use one read-only repeatable-read transaction on the
approved restore for a reconciled report. The browser report can span different
database snapshots. Its API returns aggregate counts and an encrypted continuation
to verified administrators. The token is bound to the requesting administrator,
definition filter and page size and expires 30 minutes after the first page. It
does not store report sessions or publish member IDs. Restart after it expires.
The trusted operator retains UUID keyset pagination within the private schema.
Preflight `pgcrypto` in the existing `extensions` schema. Keep the per-installation
key private and out of test exports. To invalidate outstanding browser tokens,
regenerate `report_cursor_secret` through an approved database operation.
Keep the aggregate production forecast private and rerun the report against the
approved snapshot before authorising a backfill.

### Private pre-release verification

- Use an isolated synthetic fixture and the reviewed member frontend for the
  Mac and iPhone review. Require owner authentication before serving the app,
  every asset and every API request. If using the Mac on a trusted local network,
  use verified temporary HTTPS and a short-lived owner credential. Keep private
  artwork behind that same boundary. Use disposable member identities with earned
  and locked examples, favourites, opt-in showcases, individual and grouped
  unlocks and a retrospective welcome. Test the actual member layout and include
  all eligible collections. Inspect deferred definitions separately with Admin
  access. Record the Safari version, artwork, navigation, scrolling, detail,
  progress, celebrations, sign-out and second-account behaviour. Remove the
  temporary access and any preview certificate trust after the session.
- Physical iPhone Safari acceptance passed on 15 December 2026 based on the
  owner's report. It included trophy interaction, rotation, celebration replay
  and dismissal, Hidden during normal use, background recovery, offline
  reconnection and account switching. The iPhone model and iOS version were not
  supplied. The owner-only preview and its synthetic services were retired
  after acceptance. Keep the device evidence and private artwork out of the
  public repository. Reopen the preview or repeat manual device checks only for
  a specific regression or a material change that affects physical Safari.

### HTTP-only visibility and optional Realtime

The release candidate defaults to HTTP-only Trophy Room visibility. The client
reads the public status row immediately and every 25 seconds while active, with
a five-second request deadline. Each read selects only `available` and
`revision` and uses the existing no-store Data API path. Each active tab keeps
one scheduled poll and one active status request at most. That is 144 scheduled
reads per active tab per hour, plus initial and resume checks. One hundred
active tabs average four scheduled reads per second. Confirm Data API latency
and uncached egress on an approved hosted test target before relying on the path
at member scale. [Supabase egress accounting](https://supabase.com/docs/guides/platform/manage-your-usage/egress)

The checked-in `BOM_ACHIEVEMENT_REALTIME` setting in `config.js` is `false`.
The owner selected HTTP-only for initial production member activation, subject
to hosted Data API verification and final release approval.

Hidden cuts off new member achievement and showcase responses when the setting
commits. Active clients clear previously loaded content on Hidden, on an
invalid or stale status response, or on a failed or timed-out status request.
Browser backgrounding and offline events clear the view pending revalidation.
Foreground polling can leave previously loaded content visible for up to about
30 seconds with a runnable event loop. A Data API outage can make the room
temporarily unavailable.

### HTTP-only member activation gate

- Retain the owner’s physical iPhone acceptance and the verified `6ac880e`
  implementation baseline. Required CI passed 832 application tests, 409
  database tests and Edge Function type checking. With only local PostgreSQL
  and PostgREST running, Chromium and mobile WebKit cleared the room and guest
  showcase in about 25 seconds with zero Trophy Room sockets. A stalled HTTP
  request cleared mobile WebKit after five seconds from request start. These
  results cover the Live-to-Hidden path, offline and background recovery and
  account isolation together with the retained browser regressions.
- Pass the hosted Admin Preview checks below. Record the build, date, operator,
  relevant Data API project and the results by role. Confirm that the visibility
  read is uncached, the request deadline and privacy controls hold, and the
  measured latency and projected request and egress load fit the current plan.
- Obtain the owner's explicit approval for HTTP-only member activation after
  the Christmas safeguards and recovery gates are complete. Managed Realtime
  stays disabled and its verification belongs to the separate gate below. Its
  pending status does not block the HTTP-only decision once the HTTP evidence
  and other release gates pass. Approval of the transport preference does not
  authorise merge, deployment, migrations, activation or backfill.

### Hosted HTTP verification in Admin Preview

Run this plan only after the cutoff and frozen snapshot verification, on the
approved build and after separate authorisation for production Admin Preview.
Keep the room in Admin Preview for every verification step. Use a signed-out
browser, an approved existing ordinary-member session and an approved admin
session. Keep checks read-only. Use the ordinary browser and server logs with
the credentials appropriate to each role. Record only status codes, field names,
counts, timings and pass or fail. Keep tokens, account IDs, private definitions,
artwork and cutoff evidence out of the record.

1. **Build and transport.** Confirm the published artifact hash and config show
   `BOM_ACHIEVEMENT_REALTIME = false`. In a fresh browser, inspect the actual
   managed Data API request from the production origin and an already-open tab
   on the approved build. Use a signed-in tab or a guest profile page that
   normally checks showcase visibility. Verify there are no Trophy Room
   WebSocket joins. Confirm the origin, the client no-store request path and
   the absence of a shared cached status response.
2. **Status and permissions.** For guest and member sessions, verify the status
   GET returns one row containing only `available: false` and a non-negative
   safe-integer `revision` that never decreases. Check member navigation,
   progress and celebrations stay hidden.
   Use the read-only member `status` action and public showcase read to confirm
   the unavailable and empty responses. Verify admin access to the aggregate
   report and definition previews, and ordinary-member and guest rejection of
   those admin reads. Check RLS, grants and private schema exposure from
   approved read-only metadata. Test denied writes only in isolated fixtures.
3. **Timing and capacity.** Use two foreground sessions for five minutes at
   the normal 25-second interval. Record status response latency and samples at
   initial load and after focus, background or reconnect. Require each healthy
   status check to succeed inside the five-second request deadline, with no
   unexpected errors, throttling or stale status. Review the hosted API baseline
   and available uncached egress and project headroom against expected active
   tabs. Use `active tabs / 25` for scheduled requests per second and allow for
   initial and resume checks. Stop the test if error rates, quota use or existing
   service health put the zero-cost scope at risk. Any separate hosted load test
   requires approval.
4. **Failure handling and decision.** In one test browser, block the status
   request, then restore it and reconnect. Member surfaces must stay hidden.
   This verifies containment against the hosted path while Admin Preview is
   active. Use the retained isolated Live-to-Hidden results for the active
   member path before launch. Use read-only rollout and award evidence to
   confirm the worker issues no awards in Admin Preview. A failed check keeps
   member activation on hold. Prepare rollback, then observe the first
   separately authorised Live activation and verify expected status and member
   access. If results differ, set Hidden and follow the rollback procedure.

### Optional managed Realtime activation gate

Keep the application subscription disabled until verified on a separately
approved, independent synthetic-only managed Supabase project. Confirm eligible
zero-cost capacity, publication membership, subscriber grants and RLS. Verify
delivery to multiple sessions, reconnection and the visibility-only payload.
Confirm guests cannot subscribe to private achievement data. Compare hosted
delivery with HTTP polling during socket failure or delay. In local testing,
PostgreSQL replication over WebSockets cleared five browser views about 0.8
seconds after the admin save. Managed delivery and subscriber behavior still
need evidence. [Supabase Postgres Changes requirements](https://supabase.com/docs/guides/realtime/postgres-changes#prepare-a-table)

After separate owner approval, set the client flag to `true`, version the
config script, rebuild and publish the approved static build. Verify subscriptions
in the intended environment. HTTP polling stays active. Revert the flag and
publish the approved HTTP-only asset if managed verification or delivery fails.
The transport setting is independent of room visibility, awards and backfill.

### Production sequence

1. Complete isolated testing and keep member incentives off through the 2026
   voting cutoff on 21 December at 00:00 UK time. Keep the production hold until
   the frozen snapshot has been verified. Rating incentives could change the
   contribution tie-break, which uses qualifying ratings at the cutoff.
2. Verify the frozen Christmas contribution snapshot after the cutoff using
   approved operator checks. Keep its inputs, contribution values and standings
   private and let the authorised Christmas Eve reveal follow its existing route.
3. After snapshot verification, agree a maintenance window separately. Keep it
   clear of the authorised reveal and allow time for recovery checks before any
   rollout. Use the established
   [encrypted recovery procedure](rating-privacy-release-runbook.md) for a fresh
   archive with the schema, grants, migration ledger, Auth and Storage.
   Re-read the off-site ciphertext and rehearse an isolated restore. The
   December 13 restore is development evidence. A fresh release archive requires
   the approved production write freeze.
4. After separate approval, verify protected-main checks and the build hash,
   apply the additive migration, and load the revised private seed with the room
   Hidden. Check the manifest counts, zero awards, RLS and the public build.
   Keep automatic production deployment disabled and preserve the existing
   Christmas jobs. Deploy the approved build and switch to Admin Preview only
   under explicit approval. Admin definition previews stay available to admins.
   Guest and member-facing surfaces and the award worker stay off.
5. After the authorised Christmas Eve reveal, consider member activation.
   Boxing Day, 26 December 2026, is provisional. Pass the HTTP-only activation
   gate, reconcile the private forecast from the approved baseline and obtain
   explicit approvals before going Live. First activation queues the
   retrospective backfill, so obtain its separate approval before that action.
6. Confirm that the backfill is complete, the retry queue is empty, and every
   expected member-and-achievement pair exists exactly once. Investigate
   differences between the forecast, the ledger and contributions received
   since the snapshot. Retrospective notices are bundled. Recalculation
   preserves the unique award key and previously claimed notifications.

## Processing and rollback

Rating, review and voting submission paths do not invoke the SQL evaluator.
Sign-in, opening the room and a debounced follow-up after a rating or review can
request a refresh for the signed-in member. The server throttles scans to one
per 90 seconds per member and serialises each member's award processing with
a transaction advisory lock. The independent cron job processes up to 12
accounts each minute. It saves its UUID cursor and persists contended accounts
with a retry time. A rollback leaves both the page and award ledger eligible for
the next worker run. Completion requires a finished scan, an empty retry queue
and reconciliation of the registered cohort against the run start. The worker
also revisits eligible accounts outside the initial pass. Four hours is the
minimum background refresh interval for cached accounts, with catch-up
determined by load. It
uses the existing member and catalogue indexes. The import completion trigger
adds one idempotent event after a verified new catalogue insert, using the
existing exact release index. The new job has its own 12-second statement
timeout. No special-event tables are altered.

If the release needs containment, set the room Hidden in Achievement Management.
Member APIs and public showcases enforce that state when the change commits.
Foreground clients clear loaded achievements, dismiss celebrations, hide
navigation and return an open Trophy Room to Discover on the next HTTP status
check. The client rechecks the single status row every 25 seconds while in use
and gives each request at most five seconds. The expected bound for a connected
foreground tab with a runnable event loop is 30 seconds. Backgrounded and
offline pages clear their achievement content and
must revalidate before showing it again. During rollback, confirm that new
member API and showcase requests stop returning achievement content. Check a
retained foreground tab using HTTP only and an offline client after reconnection.
If the optional WebSocket setting is enabled, also test a subscribed client and
one with WebSockets blocked. If the foreground check exceeds the expected
bound or content returns after revalidation, keep achievements Hidden and
treat the client check as failed before any reactivation. Use the approved
static rollback procedure when needed.

Previous unlocks and consents stay in the private ledger. If needed,
pause the named `bom-achievement-batch` job and roll the static site back to the
previous approved Pages deployment. Leave the additive schema and awards
in place for a reviewed forward fix. If the import attribution trigger is the
cause of an operational issue, a reviewed change can remove just
`bom_achievement_import` from `public.remote_album_import_attempts`. Use the
full tested archive procedure only for broader database recovery, since a full
restore would also rewind legitimate activity.

This change has no required new hosted service or plan upgrade. Database work,
including artwork storage and egress, uses the existing plan. Measure usage
on the intended release baseline before activation.
