# Rating privacy release runbook

This runbook is intentionally operational. Incident evidence and detailed vulnerability analysis belong in the private security review, not in the repository or a public pull request.

## Release gates

- Complete private security review and record the exact reviewed commit.
- Run the complete application, database, Edge Function, TypeScript, security, performance and visual checks against that commit.
- Confirm protected `main`, the required `Full test suite` check and disabled automatic Cloudflare production deployments.
- Record the active Cloudflare deployment, asset hashes and database migration list.
- Prepare a secure compatibility frontend and a maintenance page. The pre-remediation frontend is not an acceptable functional rollback after the final access-control migration.
- Confirm the production Data API exposes only the intended schemas and does not expose `private`.
- Obtain explicit approval before changing production.

## Backup and recovery gate

Use a short-lived, access-controlled directory outside the repository. Never write a production dump into the worktree, CI artifacts or ordinary test infrastructure.

1. Create or download a Supabase-managed **database** backup, or record a recoverable PITR point, using a plan and retention window that cover the release. This is the authoritative database recovery source because it includes the managed `auth` data on which application foreign keys depend. It is not a full project backup: separately inventory Storage objects, Edge Functions, Auth configuration, API settings and other platform configuration needed for service recovery. If neither a managed backup nor PITR is available, stop the release and arrange an approved path with Supabase support; do not infer recoverability from application-schema dumps.
2. Before restoring, inventory database-triggered external activity, including `pg_cron`, `pg_net`, database webhooks, wrappers or foreign data sources, Vault references and outbound integration secrets. Use provider-supported network isolation, or a recovery point captured while those jobs and integrations were safely disabled. Prove that no restored job can call a production endpoint or mutate an external system. If that proof is unavailable, do not start the drill.
3. Restore the recovery source into an isolated, access-controlled Supabase project running a compatible platform version. Keep client access disabled, do not reuse production API keys, endpoints or secrets, and recreate only the minimum non-database settings required for the drill.
4. Apply the additive migration and then the final access-control migration to the restored database before enabling any Data API or client access. Verify the reviewed access boundaries before exercising the restored application.
5. Optionally capture roles, application schema and application data with the current Supabase CLI as a supplemental, encrypted recovery aid. Supabase CLI dumps deliberately exclude managed schemas such as `auth` and `storage`, so the three CLI files below are not a complete account recovery by themselves.
6. Encrypt every downloaded artifact immediately, record SHA-256 checksums and restrict access to the release operators.
7. Record pre-release aggregate row counts for `auth.users`, profiles, catalogue and rating tables without exporting member values into the release log.
8. In the restored project, verify that profile and rating owner identifiers resolve to restored Auth identities, that no owner rows are orphaned, and that the expected aggregate counts reconcile before exercising sign-in and owner access.
9. Re-run constraints, RLS/grant checks and the synthetic role matrix against the restored copy. Inventory scheduled and outbound jobs again and prove that none became active during restore or migration.
10. Record the restore duration, backup identifier/PITR point, checksums, side-effect controls and verification result. A recovery source is not release-ready until this restore drill passes.

Supplemental application-schema capture commands, with secrets supplied through the operator's secure environment:

```sh
supabase db dump --remote -f roles.sql --role-only
supabase db dump --remote -f schema.sql
supabase db dump --remote -f data.sql --data-only --use-copy
shasum -a 256 roles.sql schema.sql data.sql
```

Encrypt or securely delete the plaintext immediately after checksumming. These files may supplement the managed recovery source, but must not be used to claim that Auth identities are recoverable. For an application-schema restore, use roles, schema, then data only after the managed Auth identities exist and have been reconciled. Apply both reviewed migrations in order before a restored database is exposed to clients.

An in-place production restore is not an approved recovery path unless direct Data API and database network access can be independently and verifiably blocked for the complete restore interval. A Cloudflare maintenance page alone does not provide that containment. Prefer isolated recovery, verification and a controlled cutover.

## Staged production sequence

1. Reconfirm the database backup/restore evidence, current Cloudflare deployment and automatic-deployment setting.
2. Pre-validate the exact secure frontend artifact and both migrations against the isolated restore. Record the artifact hashes.
3. Merge that privately reviewed commit through protected `main` only after its required check passes. Prepare the exact merge artifact, but do not deploy it yet.
4. Start a short maintenance window and purge frontend caches. Maintenance protects the user journey; it is not database containment and does not block direct Supabase requests or already-open clients.
5. Apply `20261126091531_add_rating_privacy_projections.sql`. Verify the projections with the synthetic role matrix and confirm production row counts remain unchanged.
6. Immediately apply `20261126091532_enforce_rating_profile_privacy.sql`, before deploying the new frontend. Do not introduce a cache-adoption or soak interval between the database stages. If either migration or its verification fails, keep maintenance active and use the fail-closed recovery path below.
7. Repeat the complete role matrix. Confirm the reviewed access boundaries, approved administrator path, projection availability and unchanged rating/profile row counts.
8. Manually deploy the exact protected-main merge commit to Cloudflare with automatic production deployments still disabled. Verify the deployed asset hashes and cache-busted application script URL while maintenance remains active.
9. Exercise fresh and retained browser sessions on desktop and a 390×844 viewport, including Discover, search, charts, Quick Rate, personal ratings, public profiles, reviews, comments, likes, games, specials and streaming providers. Retained pre-release clients may lose a deprecated feature, but must fail closed.
10. Lift maintenance only after database containment, asset verification and product smoke tests all pass.
11. Retain the verified backup, secure compatibility frontend and deployment evidence for the agreed incident-retention period.

## Failure recovery

- **Additive-stage failure:** keep maintenance active. The transaction should roll back atomically. Forward-fix the additive stage and complete the final access-control migration, or apply a separately reviewed fail-closed containment that denies the affected application roles. Do not resume service under the deprecated access contract. If the transaction committed, leave additive objects in place and use a dependency-aware corrective migration; do not dismantle projections, triggers or dependent replacements ad hoc.
- **Frontend failure:** keep maintenance active and the final access-control migration in force. Deploy the secure compatibility build or a reviewed forward fix. Do not redeploy the pre-remediation frontend and do not restore deprecated grants.
- **Database access-control failure:** keep maintenance active, keep or reapply fail-closed permissions, disable the affected feature at the frontend and correct the policy by a reviewed forward migration. Never use broader grants as a rollback.
- **Data-integrity failure:** stop writes and preserve evidence. Restore into an isolated environment first, reconcile counts and hashes, and apply both reviewed migrations before any client access. An in-place production restore is unsupported unless direct Data API and database network access are independently blocked for the entire operation.

## Production evidence

The release operator records, outside the public repository:

- reviewed branch and commit;
- protected-main merge commit and required-check URL;
- both migration results and permission probes;
- Cloudflare deployment ID and asset hashes;
- backup/restore checksums and row-count reconciliation;
- desktop/mobile smoke-test results and performance comparison;
- any rollback or maintenance action taken.
