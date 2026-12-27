# BOM seasonal feature release

Feature Management controls Christmas Top 100, Christmas Number 1 and the James Bond Special from Admin. The migration seeds Christmas Top 100 as Live during the existing London December season, Christmas Number 1 as Admin Preview and James Bond Special as Hidden. The intended competition launch state is Live after the release grants and current-year voting approval are in place.

## Dependencies and release checks

1. Review the pull request and pass the required GitHub checks. Verify the full browser, database and Edge checks and exercise Discover and Admin at desktop and mobile widths.
2. Compare the production migration ledger to the reviewed source before applying any migration. Feature Management depends on the Christmas Number 1 schema in `20261119120000` and the restricted admin helper in `20261126091532`. If `20261119120000` is pending, first verify that its seed query selects the 100 canonical IDs from the Christmas Top 100 mapping. The earlier documented catalogue verification is historical evidence.
3. Confirm whether the original Classic Film Soundtracks work installed `public.feature_settings`. The new migration accepts the original table shape, retains its row and `enabled` value, and limits legacy browser access to that row. Review any schema differences before applying.
4. Record the deployment identifier, migration ledger and release status. Reconcile the isolated recovery archive against the current production migration ledger. If the archive predates an installed migration, replay that migration on the isolated restore first. Rehearse both pending migrations with the rating-privacy and community-ratings migrations already installed. Compare the shared `private` schema ACL after each migration and verify guest and member charts, owner ratings, historical rating RPCs, and public profile projections. Reconcile candidate IDs, competition object grants, RLS and member/admin access in staging. Verify one user can rate several Christmas tracks and cast or change one official vote, plus hide, archive and reopen the competition with existing data intact.

## Separately approved production sequence

1. After explicit approval, apply the pending migrations in order, ending with `20261208141841_bom_feature_management.sql`. The migration leaves the official voting, state and archive browser RPCs revoked. If the previous release granted them, the migration closes that surface and the reviewed grant step must restore it. Validate the settings defaults, SQL wrappers, retained data and private implementation privileges. The competition migration preserves the existing shared `private` schema grants. Competition tables, the audit sequence and internal functions are restricted individually. Stop if a pre-existing schema grant changes.
2. After explicit deployment approval, deploy the reviewed frontend from protected `main`. Confirm Christmas Top 100 follows the UK December season and Bond is hidden. Verify the Admin-only preview uses the preview vote and tie tables.
3. After separate public endpoint approval, apply `future-public-launch/20261119123000_bom_christmas_number_one_public_permissions.sql` to the new public wrappers. It grants official vote submission to authenticated members and state/archive reads to browser roles. Verify raw feature tables and the private functions remain outside the browser grant surface.
4. In **Admin → Feature Management → Christmas Number 1 competition tools**, select the intended year and **Official results and approvals**. With explicit annual approval, choose **Approve annual voting**. Verify the recorded approval, approver and existing audit entry.
5. With explicit activation approval, set Christmas Number 1 to **Live** in Feature Management. The server requires the launch grants and approval for the current UK year. Verify both Christmas entries appear together in Discover, a signed-in member can change their choice, and standings remain private.

## Voting and publication

- Voting opens on 1 December at 00:00 and closes when 21 December begins in Europe/London. The final voting minute is 20 December at 23:59. The database clock applies these dates even when activation takes place late.
- Reveal eligibility begins on 24 December at 00:00 UK time. After voting closes, review the official standings in Admin. When first place remains tied under the year’s rule, choose one of the remaining joint leaders and record a reason of at least 20 characters with separate approval.
- Before approving the reveal, confirm the public vote-count privacy migration and reviewed frontend are deployed. Public result and annual archive APIs omit counts below five (including low turnout); Admin retains exact official results. Verify the 4/5 boundary, a hidden count on the winner and ranking, and preserved archived snapshots. Lower-rank ties and ranking remain visible without exact low counts.
- With explicit reveal approval, choose **Approve Christmas Eve reveal**. Verify the winner, top 10 and annual archive from a member session at or after the reveal time. The published snapshot is permanent.
- **Archived** opens the published annual winners and results as read-only, including after year rollover. Rating collection archives show read-only catalogue and community data.

## Member-contribution tie-break release

1. Obtain separate release authorization and notify existing voters before merging, applying the migration, deploying, or enabling the revised rules. For 2026, complete the approved release and annual setup before 00:00 UK time on 21 December. Each later season is configured through the same year controls.
2. In **Admin → Feature Management → Christmas Number 1 competition tools → Official results and approvals**, select the year and choose **Show proposed tie-break to members**. Verify the proposed rule in a member’s voting dialog. After the announced rule has been checked and the change is authorized for that year, choose **Enable member-contribution tie-break**. Both steps are recorded in the annual audit.
3. Confirm the existing pg_cron scheduler uses GMT or UTC, and check the **bom-christmas-contribution-cutoff** job. It first runs at 00:00 UK time on 21 December, with retries every five minutes through 01:55. The rating write guards capture the same cutoff state if the job is delayed. A rating change racing an in-flight cutoff may need a retry.
4. In **Admin results**, check the frozen vote, song-rating and album-rating totals for all joint vote leaders. If capture is still pending after the scheduled retries, an authorized database operator can retry the same job command. If Admin reports an invalid snapshot, stop the reveal for investigation. The existing documented tie procedure and separate Christmas Eve reveal approval apply.

## Non-destructive disable

Set the affected feature to **Hidden**, **Admin Preview** or **Archived** in Admin. The competition vote RPC checks the feature state in the vote transaction, including submissions from previously opened tabs. Verify the current setting and confirm the existing ratings, vote rows, candidate pool, published snapshots and audit entries remain. With separate approval, revoke official RPC grants if the incident requires closing the API surface.

The legacy destructive rollback is reserved for the original pre-Feature Management schema. It is unsuitable for disabling a feature or retaining its annual archive.
