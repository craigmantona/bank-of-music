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

## Public privacy contract

- Publish a community statistic only after three distinct members have rated the item.
- Round a published community average to the nearest half point.
- Publish only the count bands `3–5`, `6–10` and `11+`; do not publish an exact community count.
- Keep each member's exact personal ratings available to that member.
- Keep public top-ten albums private by default. Publish them only after the member explicitly enables the account setting, and stop publishing them as soon as the member disables it.
- Label rounded, banded values as community statistics. When the threshold is not met, show a friendly insufficient-community-ratings message rather than a zero or a misleading average.

These controls reduce small-sample and differencing precision but do not eliminate collusion risk. In particular, three coordinated participants may still learn about their own cohort. Delayed publication would reduce timing correlation but would not prevent that attack and would make the site feel stale, so it is not part of this release. Reassess the threshold and publication cadence if the community model or threat profile changes.

## Backup and recovery gate

Use a short-lived, access-controlled directory outside the repository. Never write a production dump into the worktree, CI artifacts or ordinary test infrastructure.

1. Upgrade to Supabase Pro only after the operator approves the current dashboard quote. Prefer the included daily physical backup when a recovery-point objective of up to 24 hours is acceptable; do not buy PITR solely for this release. Record the latest successful managed backup and close the possible 24-hour data gap with a write freeze plus an encrypted logical snapshot during the maintenance window. If the required recovery point cannot be met, stop and seek approval for a different backup option.
2. Create a temporary isolated restore project only after its live compute cost is approved. The working estimate at the time this runbook was prepared was Pro at $25/month, existing paid Micro compute at about $10/project/month before the organisation's included $10 compute credit, and a temporary Micro restore at $0.01344/hour (about $0.33 for 24 hours or $0.65 for 48 hours), excluding tax, exchange rate, storage, egress and other usage. Dashboard pricing is authoritative and must be presented before purchase.
3. Treat the managed physical backup as the authoritative **database** recovery source because it includes managed `auth` identities and password hashes, database roles and permissions, and Vault database state. It is not a full project backup: separately inventory and recover Storage object binaries, Edge Functions, Auth/API configuration, secrets and other platform configuration. If no suitable managed recovery point exists, stop the release; do not infer recoverability from application-schema dumps.
4. Immediately before restoring, inventory database-triggered external activity, including `pg_cron`, `pg_net`, database webhooks, wrappers or foreign data sources, Vault references and outbound integration secrets. Restored cron and network jobs may run immediately: disable them at the source before cloning or use provider-supported isolation. Do not attach custom SMTP, Edge Function secrets, production webhooks, external integration credentials or production client keys to the restore project.
5. Restore into a short-lived, access-controlled Supabase project on a compatible platform version. Keep it unreachable by normal clients, do not reuse production API keys or endpoints, and recreate only the minimum non-database settings needed for the drill. Verify that it cannot send email, run scheduled production work or contact external services before inspecting application data.
6. Apply the additive migration and then the final access-control migration before enabling any Data API client access. Verify the reviewed access boundaries first.
7. Capture roles, application schema and application data with the current Supabase CLI as a supplemental recovery aid. If Auth rows must be captured separately, treat that export as highly sensitive and use a reviewed, owner-approved procedure; the standard CLI dump excludes managed schemas such as `auth` and `storage` and cannot by itself prove account recoverability.
8. Encrypt every downloaded logical artifact immediately with an authenticated cipher, record SHA-256 checksums, store the key separately and securely remove plaintext after verification.
9. Record pre-release aggregate row counts for `auth.users`, `auth.identities`, profiles, catalogue, album ratings, song ratings and historical ratings without exporting member values into the release log. Reconcile Storage metadata separately from object binaries.
10. In the restored project, verify that profile and rating owner identifiers resolve to restored Auth identities, no owner rows are orphaned, row counts reconcile, public/private grants match the reviewed state and owner sign-in/access works.
11. Re-run constraints, RLS/grant checks and the synthetic anonymous/owner/non-owner/admin role matrix. Inventory scheduled and outbound jobs again and prove none became active during restore or migration.
12. Record the restore duration, backup identifier, checksums, side-effect controls and verification result. Delete the temporary project after evidence is secured and the retention requirement is met. A recovery source is not release-ready until this drill passes.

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

1. Reconfirm the database backup/restore evidence, approved live cost quote, current Cloudflare deployment and automatic-deployment setting.
2. Pre-validate the exact secure frontend artifact and both migrations against the isolated restore. Record the artifact hashes.
3. Merge that privately reviewed commit through protected `main` only after its required check passes. Prepare the exact merge artifact, but do not deploy it yet.
4. Start a short maintenance window, stop application writes and purge frontend caches. Maintenance protects the user journey but does not block direct Supabase requests or already-open clients.
5. In one reviewed transaction, apply the prepared reversible fail-closed containment: revoke the affected application-role table/view/function/sequence access without changing rows. Verify anonymous and cross-member raw access is denied before doing further release work. Keep maintenance active; temporary loss of rating/profile features is preferable to reopening exposure.
6. Capture and encrypt the supplemental logical snapshot while writes are frozen. Record its hashes and test decryption without retaining plaintext.
7. Apply `20261126091531_add_rating_privacy_projections.sql`. Verify the projections with the synthetic role matrix and confirm production row counts remain unchanged.
8. Immediately apply `20261126091532_enforce_rating_profile_privacy.sql`, before deploying the new frontend. Do not introduce a cache-adoption or soak interval between database stages. If either migration or verification fails, keep maintenance and fail-closed containment active.
9. Repeat the complete role matrix. Confirm reviewed access boundaries, administrator access, exact owner ratings, projection availability, top-ten opt-in behaviour and unchanged rating/profile rows.
10. Manually deploy the exact protected-main merge commit to Cloudflare with automatic production deployments still disabled. Verify deployed asset hashes and the cache-busted script URL while maintenance remains active.
11. Exercise fresh and retained browser sessions on desktop and a 390×844 viewport, including Discover, search, charts, Quick Rate, personal ratings, account sharing preference, public profiles, reviews, comments, likes, games, specials and streaming providers. Retained pre-release clients may lose a deprecated feature, but must fail closed.
12. Lift maintenance only after database containment, asset verification and product smoke tests all pass.
13. Retain the verified backup, encrypted logical aid, secure compatibility frontend and deployment evidence for the agreed incident-retention period.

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
