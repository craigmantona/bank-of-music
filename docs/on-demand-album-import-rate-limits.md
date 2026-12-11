# Member album search and on-demand imports

## Production findings

On 10 December 2026, the published BOM JavaScript matched the current main
branch. Supabase was running `remote-album-catalogue` version 11 with JWT
verification enabled. Its three-argument reservation RPC limited members to 20
starts per 10 minutes and 50 successful imports per rolling 24 hours. The
project-wide ceiling was 100 in-flight or successful imports per rolling 24 hours. It also
allowed eight transient failures per 15 minutes, ten invalid outcomes per
hour, one active import per member, four globally, and one per exact release.

[PR #21](https://github.com/craigmantona/bank-of-music/pull/21) introduced the
original five attempts per 10 minutes and 20 per 24 hours. Its one-argument
RPC remains in the schema for older clients. The deployed function calls the
three-argument RPC from [PR #23](https://github.com/craigmantona/bank-of-music/pull/23).

Predictive search uses the BOM catalogue, with seven suggestions and 20
catalogue matches requested per result type. The production RPC caps each
requested type at 50. Full search requests up to 60
MusicBrainz releases, groups editions by release group and displays up to 30
merged albums. Remote discovery excludes live albums, compilations and
soundtracks. Existing catalogue matches still appear. These are result and
eligibility rules. There is no search or album-open count per member session
in the reviewed path. Previously, a failed remote artist or recording search
could hide successful remote album results, and a failed track preview could
prevent automatic import from starting.

## Member policy

Completed imports carry no daily or session allowance. Existing albums open
through the catalogue and keep their rating controls during provider backoff.
For new albums, one active lease per member, four globally and one per exact
release bound work across browsers and Edge instances. Eight invalid release
outcomes within one minute pause that member until an invalid outcome leaves
the window. Temporary provider or capacity deferrals do not spend this allowance.
Expired leases release capacity.

Signed-in search and album metadata use an authenticated, fixed-route
MusicBrainz reader. It shares the existing 1.1-second request interval with
catalogue workers, uses BOM's contactable User-Agent, and honours provider
Retry-After. A busy caller waits for a bounded period and can retry without
building a reservation backlog. Successful metadata is cached for ten minutes
in the Edge worker and concurrent identical reads share a request. Existing
browser detail caching still applies. The exact-release payload used in
validation is reused during import. [MusicBrainz API rate-limiting policy](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting)

Search keeps catalogue results and any successful remote sections when a
provider section fails. Members can reveal prefetched albums in batches of
ten, then request the next MusicBrainz page with **Load more albums**. Search
retains existing BOM editions, deduplicates by release group and preserves
expanded results and the active tab when returning from an album. Guest
result limits continue to use the existing path.

Import starts independently of the preview. Temporary
deferrals carry Retry-After and receive up to two automatic retries for the
album still being viewed. Longer waits or exhausted retries show a retry
control. After a successful write or an existing-album match, the browser
reads the saved album and its rating context by ID.

## Release recommendation

Keep the change in draft until normal PR checks pass and a signed-in test
against a local or existing staging environment confirms search, open, import
and rating through more than 20 distinct albums. Exercise a provider pause,
two members opening the same release, and reopening an existing rated album.

If approved, apply only the new migration, deploy `remote-album-catalogue`
with JWT verification, then publish the web assets. The deployed migration
ledger records the earlier import policies as versions `20261118144106` and
`20261118203012`; use the targeted production migration procedure for this
repository. The SQL changes affect only import coordination. The catalogue
writer, rating policies, guest path and scheduled-import code retain their
existing rules.

For rollback, restore the previous web assets before the previous Edge
Function. Both Edge versions can use the revised three-argument reservation
RPC, so the database change can remain in place. Review request deferrals,
import success, queue contention and database usage during the release
window using the existing operational tools.
