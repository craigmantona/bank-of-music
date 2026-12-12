# Member album search and on-demand imports

## Production release

[PR #63](https://github.com/craigmantona/bank-of-music/pull/63) shipped on 11 December
2026. It applied migration `20261210123924_member_album_import_capacity`,
deployed the JWT-verified `remote-album-catalogue` Edge Function, and then published
the web assets from protected main at `f4c43c2`.

[PR #64](https://github.com/craigmantona/bank-of-music/pull/64) shipped on 12 December
2026 from protected main at `77342e2`. The matching JWT-verified Edge bundle
(v13) went live before the web assets. The corrective release used the database
migration already applied by PR #63.

The [closed incident record](member-album-search-import-incident-2026-12.md)
contains the production smoke results, root cause, and recovery disposition.

## Member import policy

Successful member on-demand imports and import starts have no per-member or
sitewide short-window, daily, or session count quotas. This replaces the original
member quotas in [PR #21](https://github.com/craigmantona/bank-of-music/pull/21)
and the later production budgets of 20 starts per 10 minutes, 50 member successes
per rolling 24 hours, and 100 project-wide in-flight or successful imports per
rolling 24 hours.

One active lease per member, four globally, and one per exact release protect
concurrent work. Leases expire after two minutes. The next reservation clears
expired leases and records their unfinished attempts as transient failures.
Eight invalid release outcomes in a minute pause that member until the window
clears. Provider failures and capacity deferrals leave the invalid-release
allowance untouched. Scheduled imports keep their separate settings.

Existing albums open through the catalogue and remain rateable during provider
backoff. New albums use the existing atomic writer, exact-release and complete
track validation, duplicate prevention, and catalogue exclusions. Member-only
routes still require JWT verification and a genuine signed-in account. Rating
access continues to use the existing privacy policies.

## Search and provider recovery

- Member search prioritises catalogue matches and deduplicates MusicBrainz
  editions by release group. **Load more albums** reveals already-fetched albums
  before fetching another provider page. Returning from an album restores the
  expanded results and active search tab.
- Album search gets the first provider slot. The Edge Function caches successful
  metadata for ten minutes, coalesces identical in-flight requests, and shares the
  1.1-second request interval with catalogue workers. It honours
  `Retry-After` and can retry a short provider deferral once at the failed read
  within its existing wait budget. Reusing verified exact-release metadata avoids
  a redundant edition lookup while retaining independent release-group, artist,
  and track checks. [MusicBrainz API rate-limiting policy](https://musicbrainz.org/doc/MusicBrainz_API/Rate_Limiting)
- Successful search sections remain visible during a partial provider failure.
  **Retry album search** retries the first album page in place. Temporary import
  failures use bounded retries while the album remains open, then expose
  **Retry import**. Once imported, the page reloads the saved catalogue record
  and enables its rating controls.
- Guest search keeps existing catalogue matches when MusicBrainz returns an
  empty result. Guest discovery limits and access restrictions still apply.

## Routine monitoring

Use the existing [Supabase Logs Explorer](https://supabase.com/docs/guides/observability/advanced-log-filtering)
and read-only database access during routine catalogue checks and when a member
reports a problem. In Logs Explorer select a recent 30-minute window, enter the
`remote-album-catalogue` function ID from the project's Edge Functions dashboard
in place of `<function-id>`, and group by five-minute windows. The query returns
counts and fixed categories without selecting raw messages.

```sql
select
  toStartOfFiveMinutes(timestamp) as window_start,
  source,
  multiIf(
    source = 'function_edge_logs', log_attributes['response.status_code'],
    position(event_message, 'MusicBrainz HTTP response') > 0,
      concat('provider ', extract(event_message, 'MusicBrainz HTTP response ([a-z_]+)'),
        ' ', extract(event_message, ' ([1-5][0-9][0-9]) [0-9]+')),
    position(event_message, 'MusicBrainz transport failure') > 0, 'provider transport failure',
    position(event_message, 'MusicBrainz invalid response') > 0, 'provider invalid response',
    'unexpected function error'
  ) as category,
  count() as events
from logs
where log_attributes['function_id'] = '<function-id>'
  and (
    source = 'function_edge_logs'
    or (source = 'function_logs' and (
      position(event_message, 'MusicBrainz HTTP response') > 0
      or position(event_message, 'MusicBrainz transport failure') > 0
      or position(event_message, 'MusicBrainz invalid response') > 0
      or position(event_message, 'Remote album catalogue') > 0
      or lower(severity_text) in ('error', 'fatal')
      or lower(log_attributes['level']) in ('error', 'fatal')
    ))
  )
group by window_start, source, category
order by window_start desc, source, category
limit 100
```

Run the following read-only PostgreSQL checks to distinguish provider backoff
from abandoned imports. Use the same observation window when comparing the
import outcomes with the Edge response counts.

```sql
begin read only;

select count(*) filter (where expires_at > now()) as active_leases,
       count(*) filter (where expires_at <= now()) as expired_leases,
       max(now() - expires_at) filter (where expires_at <= now())
         as oldest_expired_lease_age
from public.remote_album_import_leases;

select count(*) as unfinished_attempts_without_live_lease
from public.remote_album_import_attempts a
where a.outcome = 'started'
  and a.attempted_at <= now() - interval '2 minutes'
  and not exists (
    select 1
    from public.remote_album_import_leases l
    where l.attempt_id = a.id and l.expires_at > now()
  );

select member_musicbrainz_retry_at > now() as provider_backoff_active,
       case when member_musicbrainz_retry_at > now()
         then extract(epoch from member_musicbrainz_retry_at - now())::bigint
         else 0 end as seconds_remaining
from public.catalogue_worker_state
where singleton;

select outcome, count(*) as attempts
from public.remote_album_import_attempts
where attempted_at >= now() - interval '30 minutes'
group by outcome
order by outcome;

rollback;
```

- A short provider deferral followed by successful requests is normal recovery.
  Investigate failures that continue across successive windows or an extended
  active backoff while members report missing results or failed imports.
- Expired leases can remain during idle periods. Investigate if expired leases
  persist after new reservation traffic or if older started attempts lack a
  live lease. Use the normal expiry and reservation path for cleanup.
- Review repeated Edge 5xx responses without matching provider or capacity
  deferrals, unexpected runtime errors, or rising transient failures without
  successful imports. Expected authentication denials and capacity responses
  can be read alongside the other counts.
- Share only the time range, operation, status, and aggregate counts. Keep raw
  logs, request bodies and headers, identifiers, URLs containing parameters,
  credentials, and member data within their existing protected systems.

## Recovery and rollback

Keep the verified 9 December encrypted archive, checksum and restore receipts
in their existing custody locations under the approved retention policy. Keep
the existing Pages deployments and reviewed Edge source bundles available.
Backup freshness is checked separately at the next approved release window.

For an approved rollback of PR #64, restore the PR #63 Pages deployment at
`f4c43c2` first, then restore the corresponding `remote-album-catalogue` v12
source with JWT verification. The earlier PR #63 rollback pair is Pages commit
`fb07783` and the corresponding v11 source. Leave the additive import migration
and member data in place. Verify live asset identity, JWT enforcement, and a
scoped member search and import after any authorised rollback.
