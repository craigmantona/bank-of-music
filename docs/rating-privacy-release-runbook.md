# Rating privacy release runbook

This runbook is intentionally operational. Incident evidence and detailed vulnerability analysis belong in the private security review, not in the repository or a public pull request.

## Release gates

- Complete private security review and record the exact reviewed commit.
- Run the complete application, database, Edge Function, TypeScript, security, performance and visual checks against that commit.
- Confirm protected `main`, the required `Full test suite` check and disabled automatic Cloudflare production deployments.
- Record the active Cloudflare deployment, asset hashes and database migration list.
- Prepare a secure compatibility frontend or maintenance page. The pre-remediation frontend is not an acceptable functional rollback after final permission removal.
- Obtain explicit approval before changing production.

## Backup and recovery gate

Use a short-lived, access-controlled directory outside the repository. Never write a production dump into the worktree, CI artifacts or ordinary test infrastructure.

1. Create or download a Supabase-managed full project backup, or record a recoverable PITR point, using a plan and retention window that cover the release. This is the authoritative recovery source because it includes the managed `auth` data on which profile and rating foreign keys depend. If neither a managed full backup nor PITR is available, stop the release and arrange an approved backup path with Supabase support; do not infer recoverability from application-schema dumps.
2. Restore that recovery source into an isolated, access-controlled Supabase project running a compatible platform version. Recreate non-database Auth settings and secrets separately; never reuse production API keys in the drill.
3. Optionally capture roles, application schema and application data with the current Supabase CLI as a supplemental, encrypted recovery aid. Supabase CLI dumps deliberately exclude managed schemas such as `auth` and `storage`, so the three CLI files below are not a complete account recovery by themselves.
4. Encrypt every downloaded artifact immediately, record SHA-256 checksums and restrict access to the release operators.
5. Record pre-release aggregate row counts for `auth.users`, profiles, catalogue and rating tables without exporting member values into the release log.
6. In the restored project, verify that profile and rating owner identifiers resolve to restored Auth identities, that no owner rows are orphaned, and that the expected aggregate counts reconcile before exercising sign-in and owner access.
7. Re-run migrations, constraints, RLS/grant checks and the synthetic role matrix against the restored copy.
8. Record the restore duration, backup identifier/PITR point, checksums and verification result. A recovery source is not release-ready until this restore drill passes.

Supplemental application-schema capture commands, with secrets supplied through the operator's secure environment:

```sh
supabase db dump --remote -f roles.sql --role-only
supabase db dump --remote -f schema.sql
supabase db dump --remote -f data.sql --data-only --use-copy
shasum -a 256 roles.sql schema.sql data.sql
```

Encrypt or securely delete the plaintext immediately after checksumming. These files may supplement the managed recovery source, but must not be used to claim that Auth identities are recoverable. For an application-schema restore, use roles, schema, then data only after the managed Auth identities exist and have been reconciled. Do not use any restore to re-enable an unsafe permission set; apply the restrictive migration before a restored database is exposed to clients.

## Staged production sequence

1. Reconfirm the database backup/restore evidence, current Cloudflare deployment and automatic-deployment setting.
2. Apply only `20261126091531_add_rating_privacy_projections.sql`.
3. Verify the new projections with anonymous, owner, non-owner and administrator identities. Confirm the existing production frontend still works.
4. Merge the exact privately reviewed commit through protected `main` after its required check passes.
5. Manually deploy the exact merge commit to Cloudflare with automatic production deployments still disabled.
6. Verify the deployed asset hashes and the cache-busted application script URL.
7. Exercise anonymous and authenticated journeys on desktop and a 390×844 viewport, including Discover, search, charts, Quick Rate, personal ratings, public profiles, reviews, comments, likes, games, specials and streaming providers.
8. Wait at least four hours after the secure cache-busted frontend is live. Recheck both fresh private sessions and a retained pre-release browser session. If adoption cannot be verified, use the prepared maintenance mode before proceeding.
9. Apply `20261126091532_enforce_rating_profile_privacy.sql` in a separate change window.
10. Repeat the role matrix and product smoke tests. Confirm raw owner data is owner/admin-only, public projections remain available and no row counts changed unexpectedly.
11. Retain the verified backup, secure compatibility frontend and deployment evidence for the agreed incident-retention period.

## Failure recovery

- **Additive-stage failure:** stop before the frontend transition. The transaction should roll back atomically. If it committed, leave the additive objects in place and forward-fix or deploy the secure compatibility frontend; do not dismantle projections, triggers or dependent function/view replacements ad hoc. Reverse them only with a separately reviewed, dependency-aware migration that restores the exact pre-change definitions without touching rating data or reintroducing unsafe grants. Never restore a pseudonymised email-derived handle: retain its safe `bom_…` replacement or let the member choose a new handle. Record only the aggregate handle-change count in the private release evidence.
- **Frontend failure before final restriction:** redeploy the previously recorded frontend while the legacy database contract is still available, then investigate privately.
- **Frontend failure after final restriction:** keep restrictive permissions in place. Deploy the secure compatibility build or maintenance page. Never restore public raw access.
- **Database permission failure:** keep or reapply the restrictive owner/admin policy, disable the affected feature at the frontend and correct the policy by a reviewed forward migration.
- **Data-integrity failure:** stop writes, preserve evidence and restore into an isolated environment first. Restore affected production data only after count/hash reconciliation, then reapply the restrictive policy before reopening traffic.

## Production evidence

The release operator records, outside the public repository:

- reviewed branch and commit;
- protected-main merge commit and required-check URL;
- both migration results and permission probes;
- Cloudflare deployment ID and asset hashes;
- backup/restore checksums and row-count reconciliation;
- desktop/mobile smoke-test results and performance comparison;
- any rollback or maintenance action taken.
