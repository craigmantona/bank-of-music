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
- Only verified successful member import outcomes count. The existing attempt
  table is operational and subject to retention. A durable prospective ledger
  preserves attributed release-group successes after launch. Do not extrapolate
  from missing attempts. The launch inventory marks both import awards for review.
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
and seed manifest sizes. Do not treat a multi-page report on an actively changing
database as a single snapshot. Use a read-only repeatable-read transaction on the
approved restore for a reconciled report. The preview API exposes aggregate
counts only to verified administrators. Keep the aggregate production
forecast private and rerun the report against the approved snapshot before
authorising a backfill.

1. Complete isolated testing and keep member incentives off through the 2026
   voting cutoff on 21 December at 00:00 UK time. Rating incentives could change
   the contribution tie-break, which uses qualifying ratings at the cutoff.
2. Verify the frozen Christmas contribution snapshot after the cutoff using
   approved operator checks. Keep its inputs, contribution values and standings
   private and let the authorised Christmas Eve reveal follow its existing route.
3. Agree a maintenance window separately. Use the established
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
   Boxing Day, 26 December 2026, is provisional. Reconcile the private forecast
   from the approved baseline and obtain separate approval before going Live
   or starting retrospective awards.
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
navigation and return an open Trophy Room to Discover on the Realtime update.
If a signal is missed, the client rechecks the single status row every 25
seconds while in use and gives each request at most five seconds. The expected
fallback bound for a connected foreground tab with a runnable event loop is
30 seconds. Backgrounded and offline pages clear their achievement content and
must revalidate before showing it again. Validate the cutoff on a retained tab,
a second client and an offline client during rollback checks.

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
