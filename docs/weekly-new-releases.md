# Weekly New Releases — approval proposal

Status: draft, not enabled. No production changes, imports, configuration changes, or paid services.

## Initial audit: Monday 28 December 2026 – Sunday 3 January 2027

Read-only production checks on Tuesday 29 December:
- 1,916 active albums; 17,207 active track rows; 192 rows in the album ratings table.
- PostgreSQL database size 61,230,227 bytes (58.39 MiB).
- No active albums whose original release date (falling back to release date) falls in the week.
- A separate artist/title substring check found no matching records (including deleted records) for the 17 provisional leads below. This is not an MBID match and cannot rule out misspellings, alternate titles or editions.
- MusicBrainz direct API and the web retrieval route were unavailable from the task environment. Accordingly no candidate has been certified ready for import; no candidate is asserted missing by authoritative IDs. Most named releases are forthcoming as of the audit date. Repeat after release day and Monday.

Official Charts' [2027 UK release calendar](https://www.officialcharts.com/chart-news/new-album-releases-2027/) starts with 8 January, so it supplies no entries for this window; this is not evidence that there are no releases. Third-party editorial leads from [Sputnikmusic's release calendar](https://www.sputnikmusic.com/newreleases/upcoming/) and [Norman Records' upcoming releases](https://www.normanrecords.com/features/upcoming-album-releases/) are unverified leads only:

| Listed date | Artist | Title | Source |
|---|---|---|---|
| 29 Dec (relative listing; verify) | Lost Dawning | Lost Dawning | Sputnikmusic |
| 30 Dec | DJ Sabrina the Teenage DJ | Mystic House | Sputnikmusic |
| 30 Dec | Isiliel | Moonbow Empire | Sputnikmusic |
| 31 Dec | Ulver | Neverland II | Sputnikmusic |
| 31 Dec | Coma Cluster Void | Absurd Romanticism | Sputnikmusic |
| 31 Dec | Ducks Ltd | Easy Come, Easy Go | Sputnikmusic |
| 1 Jan | The 69 Eyes | Forma Acustica | Sputnikmusic |
| 1 Jan | Callejon | Das Herz ist schwer | Sputnikmusic |
| 1 Jan | Owls Woods Graves | Swampthrone | Sputnikmusic |
| 1 Jan | Impure | Ancient Sin | Sputnikmusic |
| 1 Jan | Athousandangelsandseven | Every Day Is A New Hell | Sputnikmusic |
| 1 Jan | Henere | Winterwar | Sputnikmusic |
| 1 Jan | ilen | The Blooming Stone | Sputnikmusic |
| 1 Jan | Florian T M Zeisig | A New Life | Norman Records |
| 1 Jan | Regulator Watts | kWh | Norman Records |
| 1 Jan | Soichi Terada | Ape Escape - Originape Soundtracks In A Box | Norman Records (soundtrack lead, manual review) |
| 1 Jan | Tossing Seed | Carole | Norman Records |

All 17: pending authoritative release date, artist/edition identity, full tracks and artwork. No placeholders are inserted. A soundtrack listing for GAME FREAK was excluded from the leads. The list is intentionally not presented as exhaustive.

## Provider choices

- **MusicBrainz**: free for non-commercial use, meaningful user agent, no API key. Its release-group index supports first-release-date and type filters. Use as primary authoritative metadata, shared member MusicBrainz slot RPC plus local 1.1s pacing. [FAQ](https://musicbrainz.org/doc/MusicBrainz_API/FAQ), [rate limits](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting), [release-group search](https://musicbrainz.org/doc/MusicBrainz_API/Search/ReleaseGroupSearch).
- **Cover Art Archive**: require exact selected release artwork to respond with image content type. Do not copy audio or artwork into new storage; existing BOM cover URL convention.
- **Spotify**: optional discovery only, not enabled. December 2026 tier changes require confirming BOM's existing entitlement and permitted use; the Business API documents new-releases but access cannot be assumed. [December changes](https://developer.spotify.com/business/documentation/web-api/references/changes/december-2026), [new releases](https://developer.spotify.com/business/documentation/web-api/reference/get-new-releases).
- **Apple Music**: signed developer token and Apple Developer Program membership required; do not purchase or enroll. Potential supplemental source only if existing eligible credentials are confirmed. [Developer tokens](https://developer.apple.com/documentation/applemusicapi/generating-developer-tokens).
- **Official Charts**: manual UK editorial cross-check; no automatic scrape or republishing the chart calendar. Obtain explicit permission/licence before API integration.

## Approach and schedule

Separate workflow, no changes to historical daily discovery, ratings or achievements.
Friday 09:23 UTC (09:23 GMT/10:23 BST) runs the current Monday–Sunday UK week, importing only dates through today. Monday 09:23 UTC covers the preceding whole week, including New Year/weekend releases and late provider additions. Manual dispatch can re-audit the current week or any of the prior four weeks; defaults to preview/dry run.

Bounded to 200 groups, 40 candidate detail checks, 160 MusicBrainz requests, 10 added albums per run; if scan coverage is incomplete apply mode refuses all inserts. The report distinguishes ready, existing, upcoming, excluded, review, deferred and added; it reports actual provider pagination coverage, not universal market coverage. A deferred or failed week must be checked manually using the Monday dispatch or a reviewed follow-up; repeated missing artwork can consume detail budget. In a high-volume week, expand coverage in a separate reviewed improvement, not by removing the limits. A partial run can retain safely inserted albums; repeat is idempotent by identity. Provider outages interrupt and preserve partial evidence.

Existing production RPC admin_add_catalogue_album is service-role executable and transactionally inserts album plus tracks; it locks by group ID, checks release/group/legacy title-artist identities and returns existing or deleted-match status without modifying those rows. It was inspected read-only. Reuse existing resolver and track-occurrence checks. Require exact original full date, one clear artist identity, official UK or worldwide edition, no secondary release types, no deluxe/reissue title, complete indexed media and unique track occurrence IDs, exact release cover and exclusion check. Avoid writes if evidence is ambiguous. Worldwide edition is a fallback, not proof of a UK release. Albums and EPs only; singles, compilations and soundtracks are intentionally not auto-imported.

The dry run reads catalogue and exclusion metadata, and uses the shared provider rate coordination RPC (which updates rate-limit state, not albums). It never calls the album creation RPC. No ratings, user accounts, achievement rows, or audio are read or modified by this job. The script requires separate activation gates before reading credentials. Reports contain only release metadata, outcome and counts. GitHub workflow summary and short-retention JSON artifact supply weekly reporting; no separate paid notification system.

## Proposed homepage carousel (design only)

Place a compact **New Releases** rail adjacent to the existing discovery carousel, reusing existing album artwork tiles, artist text links and album navigation. Show the latest 14 days of verified catalogue releases based on full original release date, never upcoming items; use UK-date formatting. Up to 12 newest albums, with left/right keyboard-operable controls and native mobile horizontal scrolling. No autoplay, new glow/pill or additional external API requests. Hide the rail when there are no qualified records. Reuse guest browsing and existing sign-in-on-rating behaviour, preserve accessible artist and album links. Before implementing, check the current home rendering/data loading path for stale dates and which records have trustworthy full-date precision; avoid presenting year-only normalized dates as new. No frontend edits in this PR; request Craig's visual approval first.

## Release gates and rollback

1. Review draft PR; full CI and isolated fixture tests. Verify no overlap with unrelated PRs. No production deployment or schedule activation.
2. Confirm current free-plan limits, database/storage headroom, verified restorable backup and isolated rehearsal. Existing historical storage RPC is absent in production. The proposed service-role-only storage RPC SQL body is in scripts/sql/weekly-release-storage-status.sql; apply mode fails closed without it, warns at 350 MiB and pauses at 400 MiB. Generate a normal migration with the Supabase CLI (not available in this workspace) and validate the SQL and role grants in an isolated rehearsal before deployment. Standard runners in this public repository have free compute; confirm artifact storage allowance and project quotas. No subscriptions, paid runners or branches.
3. Approve and set WEEKLY_RELEASE_DISCOVERY_ENABLED=true with WEEKLY_RELEASE_IMPORT_ENABLED unset/false, and only if the existing ALBUM_DISCOVERY_KILL_SWITCH is false (do not change the shared switch without independent approval). Check existing secrets are present, including meaningful MusicBrainz contact; no new credentials required if configured.
4. Dispatch week_start=2026-12-28 and apply=false. Inspect real MusicBrainz response shape, pagination, all candidates, exclusions, selected UK/XW editions, track counts and covers. Verify existing catalogue IDs and rating/achievement counts/checksums. If provider query fails or coverage is incomplete, keep writes disabled.
5. Review proposed initial releases with Craig. Only then separately authorize write gate and initial run, check every inserted album/track count against evidence and ratings/achievements unchanged. Confirm storage guard and provider quota/coverage. Confirm actual UK release availability as needed.
6. Approve carousel implementation separately. Verify desktop and mobile Safari, keyboard navigation, guest behavior, and existing design.
7. Stop with WEEKLY_RELEASE_IMPORT_ENABLED=false and WEEKLY_RELEASE_DISCOVERY_ENABLED=false. No automatic deletion/rollback of album IDs (may have acquired ratings). Investigate a specific erroneous insert under a separately reviewed correction/restore plan.

Local tests use synthetic MusicBrainz fixtures, not live provider data. The actual production write path, live provider validation, full CI and actual Safari checks are not asserted by this audit.
