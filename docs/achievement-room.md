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

## Evidence and deletion policy

- An album is a live catalogue album ID. A track uses its verified canonical
  recording when available and the live occurrence otherwise. Count each once.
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
- Only verified successful member import outcomes count. The existing attempt
  table is operational and subject to retention. A durable prospective ledger
  preserves attributed release-group successes after launch. Do not extrapolate
  from missing attempts. The launch inventory marks both import awards for review.
- The Tastemaker uses the existing explicit public top-albums opt-in with 10
  eligible ratings. Current publication is historical evidence only while it is
  still opted in. No older publication date is inferred.
- Game evidence is completed, server-scored Daily Challenge attempts. Browser
  games, guest plays and admin previews do not count. Music Genius means every
  question correct. Verify an intended public game launch before publishing.
- The Christmas rating edition counts the verified 100 canonical recordings and
  uses the 2026 Christmas season with a London cutoff. Vote participation reads
  only existence for the approved year and respects the source feature gate.
  No changes to voting tables, RPCs, cutoff jobs, tie-break logic or reveal.
  A source feature can hide an edition until it is released. Private manifests
  hold the verified identities for special collections.
- Track-list completeness, country and genre coverage, and publisher approval
  determine which criteria can be used for live awards. The private inventory
  records individual eligibility decisions. Referral criteria await a future system.

## Sources

- [Supabase Data API security](https://supabase.com/docs/guides/api/securing-your-api)
- [Supabase database functions](https://supabase.com/docs/guides/database/functions)

## Staging and eventual release

The migration creates an unexposed schema and 3 public RPCs. The settings row
starts Hidden. The repository is public, so load the separate private seed with
a trusted database connection. The seed contains edition manifests, names and
artwork. It is idempotent and does not award achievements. Keep all snapshots
and screenshots containing unreleased or secret trophies out of the repository.

Check distribution and source visibility on an approved isolated restore before
any production award processing. With the room Hidden, run the Admin eligibility
report or have a trusted operator query
`bom_achievements.eligibility_page(NULL, 12)` in a read-only session and walk
the returned cursor to exhaustion. Record the eligible, publishable and
already-awarded totals per definition, and verify the underlying feature states
and seed manifest sizes. Do not treat a multi-page report on an actively changing
database as a single snapshot. Use a read-only repeatable-read transaction on the
approved restore for a reconciled report. The preview API exposes aggregate
counts only to verified administrators. Keep the aggregate production
forecast private and rerun the report against the approved snapshot before
authorising a backfill.

After explicit release approval, follow the protected-main procedure and keep
automatic production deployment disabled. Confirm the approved build hash, the
current Christmas controls, and the recovery evidence before any operation.
Although the latest verified production recovery material covers the December
Christmas change, obtain a fresh verified archive and repeat the restore rehearsal
before eventual release because member ratings, reviews, votes and account data
will have changed. Use the encrypted, off-site, no-new-cost procedure defined in
the [rating safety and recovery runbook](rating-privacy-release-runbook.md).
Capture the schema, grants, migration ledger and installed feature flags together
with the normal database, Auth and Storage assets.

Stage the additive migration and private seed with the Trophy Room Hidden.
Confirm guest, member, cross-member and administrator access on the target, then
hand the read-only eligibility report to the owner. Activate the Trophy Room
only after separate approval of the report and backfill. Activation schedules a
bounded scan with a persisted UUID cursor. Check aggregate award counts against
the report and reconcile legitimate activity since the snapshot. Retrospective
notices are bundled. Repeating recalculation preserves the award ledger's
unique member/definition key and does not resend claimed notifications.

## Processing and rollback

Rating, review and voting submission paths do not invoke the SQL evaluator.
Sign-in, opening the room and a debounced follow-up after a rating or review can
request a refresh for the signed-in member. The server throttles scans to one
per 90 seconds per member and serialises each member's award processing with
a transaction advisory lock. The independent cron job processes up to 12
members per minute and periodically revisits cached accounts (four hours is the
minimum background refresh interval, with catch-up determined by load). It
uses the existing member and catalogue indexes. The import completion trigger
adds one idempotent event after a verified new catalogue insert, using the
existing exact release index. The new job has its own 12-second statement
timeout. No special-event tables are altered.

If the release needs containment, use Achievement Management to set the room
Hidden. This stops award processing and removes member views and public
showcases. Previous unlocks and consents stay in the private ledger. If needed,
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
