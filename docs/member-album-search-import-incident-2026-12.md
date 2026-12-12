# Member album search and import incident

**Status — Closed on 12 December 2026.** The owner accepted the successful
production verification after the corrective release.

## Timeline and cause

- **11 December.** [PR #63](https://github.com/craigmantona/bank-of-music/pull/63)
  removed the member and sitewide import quotas, paginated member album search,
  and introduced request pacing, caching, and in-page retry handling.
- **12 December.** During a signed-in production smoke test, MusicBrainz
  deferrals prevented the album portion of search from loading and caused the
  approved import to return HTTP 503 before the catalogue write. Authentication
  and lease RPCs succeeded and released capacity. The new Edge reader had lost
  the previous reader's ability to recover at the provider read that failed.
  A subsequent authenticated request imported the same release and its
  12 tracks. The guest search issue was separate. An empty provider response
  could overwrite previously displayed catalogue matches.
- **12 December.** [PR #64](https://github.com/craigmantona/bank-of-music/pull/64)
  prioritised album search, recovered short provider deferrals at the affected
  read, reduced duplicate metadata calls, and kept catalogue matches visible
  for guests. The required
  [Full test suite](https://github.com/craigmantona/bank-of-music/actions/runs/49028427222)
  passed. Edge v13 was deployed with JWT verification before publication of the
  matching web build from protected main at `77342e2`. The database schema and
  scheduled importer remained unchanged.

## Accepted production verification

- A signed-in member found Jim Reeves's *Songs to Warm the Heart* after an
  in-page search retry, opened it directly from search, and automatically
  imported one catalogue record with the 12 ordered tracks of the exact
  [MusicBrainz release](https://musicbrainz.org/release/a9645df7-18ac-43de-b17e-c86d68efa290).
- The album and individual track rating controls opened on desktop Safari and
  in Safari's iPhone-width layout. No personal rating was saved or changed.
- **Back to Search** restored the expanded results. **Load more albums**
  reached 38 results. Guest artist search returned existing catalogue matches.
- Existing catalogue, rating, Auth user ID, and privacy-policy checks matched
  the pre-release snapshot. Guest member-route and raw-rating requests were
  denied. Discover, Charts, Christmas Top 100, and the Christmas Number 1
  voting interface worked. No ballot was cast.
- The provider returned temporary 503s during the smoke test. The member
  journey recovered, and no provider backoff or import leases remained active
  at the final check. Staging had also verified 52 completed member imports
  and concurrent member activity.

The verified 9 December encrypted archive and the existing rollback assets
remain under the approved retention policy. Operational follow-up is in the
[member album import runbook](on-demand-album-import-rate-limits.md#routine-monitoring).
