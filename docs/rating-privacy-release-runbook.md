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

## Community rating privacy contract

- Publish community statistics to signed-in members from two distinct rating accounts. Guest access starts at three distinct rating accounts. The database enforces the threshold for each audience.
- The REST data interface defaults to three distinct rating accounts for legacy clients, including signed-in ones. Updated clients opt in with `x-bom-community-ratings: 2`. The server also requires a signed-in, non-anonymous member. The updated client bypasses HTTP caches for these requests and resets community data when the account changes.
- Round published community averages to the nearest half point.
- Use the count bands `2–5`, `6–10` and `11+` for members, and `3–5`, `6–10` and `11+` for guests. Suppress exact counts.
- Keep each member's exact personal ratings available to that member.
- Keep public top-ten albums private by default. Publish them only after the member explicitly enables the account setting, and stop publishing them as soon as the member disables it.
- Label rounded, banded values as community statistics. When the threshold is not met, show a friendly insufficient-community-ratings message rather than a zero or a misleading average.

Rounding and count bands reduce inference precision. The two-account member threshold carries a residual risk when a member knows the other contributor or can compare a score over time. Multiple accounts controlled by one person also reduce the number of independent contributors. Delayed publication would reduce timing correlation but would not prevent that attack and would make the site feel stale, so it is not part of this release. Reassess the threshold and publication cadence if the community model or threat profile changes.

## Backup and recovery gate

Use a short-lived, access-controlled directory outside the repository. Never write a production dump into the worktree, CI artifacts or ordinary test infrastructure.

1. Keep the production project on Supabase Free. Do not purchase a plan upgrade, PITR, a hosted restore project or another recurring service for this release.
2. Use a certificate-verified TLS connection and owner-only libpq service/password files. Never place the database password in a URL, command argument, repository file, archive manifest or shell history.
3. Enter maintenance, stop application writes and apply the reviewed fail-closed database containment before capture. Hold the reviewed relation locks while every database dump and snapshot-capable inventory uses one exported repeatable-read snapshot; reconcile sequence and platform-managed state that is outside PostgreSQL MVCC before and after capture.
4. Produce one authenticated-encrypted logical recovery package containing a raw custom-format database dump, compatible roles/schema/data files, migration history, roles and memberships, Auth users and identities, ratings, profiles, catalogue, functions, triggers, policies, grants, default privileges, constraints and integrity inventories. Record SHA-256 at the component and ciphertext layers and test authenticated decryption before accepting the package.
5. Treat the standard Supabase CLI dump as only part of the recovery package: it excludes managed schema definitions and does not copy Storage binaries. Capture the managed Auth/Storage rows and full database state with the separately reviewed native PostgreSQL procedure, and verify the resulting table-of-contents and checksums without exporting member values into the release log.
6. Separately capture every Storage object byte and reconcile its exact bucket/key set, size, database/HTTP ETag and downloaded SHA-256. Preserve an inventory of Edge Functions, hosted Auth/provider/redirect/email settings, API/network/Realtime configuration and external-secret custody. Do not place production secrets or signing keys in the local restore.
7. Restore the exact encrypted production capture—not synthetic fixtures—into a fresh, compatible local Docker/Supabase environment. Bind services only to loopback or an internal Docker network, block outbound traffic, use new local keys, route email only to a local sink, do not start Edge Functions, and disable cron, webhooks, `pg_net` queues and every external integration before loading data.
8. Reconcile Auth identities, profile/rating ownership, row counts and stable digests, roles and memberships, database/table/column/default ACLs, RLS policies, functions, triggers, constraints, sequences, migrations and Storage objects against the captured evidence. Any unexplained drift is a release blocker.
9. Apply the additive migration and then the final access-control migration to the isolated restore. Record both migration versions exactly once and verify that no platform-owned or extension object has entered the exposed application schema.
10. Re-run the anonymous, authenticated owner, authenticated non-owner, authorised administrator and service-role matrix. Verify exact personal ratings, thresholded community summaries, profile/top-ten privacy, owner sign-in and application/API compatibility without permitting an outbound side effect.
11. Preserve at least one encrypted archive in an already-owned off-site failure domain at no additional charge, verify the remote checksum by reading it back, and escrow the recovery key separately. Never use a public repository or the same machine as the only recovery copy.
12. Record restore duration, archive and tool hashes, isolation controls and verification results. A successful dump or synthetic test is not recovery proof; the release gate passes only after the production-data restore succeeds.

The compatible CLI files remain useful components, with secrets supplied through the operator's secure environment:

```sh
supabase db dump --remote -f roles.sql --role-only
supabase db dump --remote -f schema.sql
supabase db dump --remote -f data.sql --data-only --use-copy
shasum -a 256 roles.sql schema.sql data.sql
```

Encrypt plaintext immediately after checksumming. After the restore drill and evidence packaging complete, delete plaintext staging from the FileVault-encrypted volume by explicit validated path and confirm it is absent. Do not claim an overwrite or secure erasure on APFS/SSD; recovery protection relies on authenticated archive encryption, full-volume encryption and separate key custody. These three files alone are not a complete recovery source and must not be used to claim that Auth identities or Storage bytes are recoverable. The confidential recovery procedure adds the managed rows, full custom archive, migration ledger, Storage bytes and configuration inventories, then proves them through the isolated production-data restore. Apply both reviewed migrations in order before a restored database is exposed to clients.

An in-place production restore is not an approved recovery path unless direct Data API and database network access can be independently and verifiably blocked for the complete restore interval. A Cloudflare maintenance page alone does not provide that containment. Prefer isolated recovery, verification and a controlled cutover.

## Staged production sequence

1. Reconfirm the encrypted production backup/restore evidence, separate off-site archive/key custody, current Cloudflare deployment and automatic-deployment setting. Confirm the organisation remains on Supabase Free and that no billable recovery resource was created.
2. Pre-validate the exact secure frontend artifact and both migrations against the isolated restore. Record the artifact hashes.
3. Merge that privately reviewed commit through protected `main` only after its required check passes. Prepare the exact merge artifact, but do not deploy it yet.
4. Start a short maintenance window, stop application writes and purge frontend caches. Maintenance protects the user journey but does not block direct Supabase requests or already-open clients.
5. In one reviewed transaction, apply the prepared reversible fail-closed containment: revoke the affected application-role table/view/function/sequence access without changing rows. Verify anonymous and cross-member raw access is denied before doing further release work. Keep maintenance active; temporary loss of rating/profile features is preferable to reopening exposure.
6. Capture and encrypt the complete logical recovery package while writes are frozen. Record its hashes, test authenticated decryption, reconcile Storage bytes and confirm the isolated restore evidence remains applicable. Delete plaintext staging from the FileVault-encrypted volume by explicit validated path after verification, confirm it is absent and do not claim APFS/SSD overwrite.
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
