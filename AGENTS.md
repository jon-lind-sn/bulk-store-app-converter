# AGENTS.md

Working notes for agents changing the Bulk Store App Converter. Everything here can be checked on your own instance with an admin account.

## Project basics

1. Now SDK 4.13.6 Fluent project, scope `global`. Build with `npm run build`, install with `npm run deploy`. Check your instance profiles with `npx @servicenow/sdk auth --list`.
2. Inspect the instance with `npx @servicenow/sdk query <table> -q "<encoded query>" -f <fields> -o json`. Lines starting with `[now-sdk]` are log output, not JSON. Occasional `fetch failed` responses are transient; retry.
3. The UI page `src/fluent/ui-pages/bulk_convert_store_app_confirm.now.ts` holds the Jelly `html` and the ES5 `clientScript` as template literals. Inside them, backslashes are doubled, backticks escaped, and `${` written as `\${`. Run a syntax check on the unescaped client script (`node --check`) before installing. A newline inside a client string is written `\\n` in the file.
4. Server endpoint for the page: `BulkAppConsole` (`src/fluent/script-includes/BulkAppConsole.server.js`), client callable, every method admin guarded, all methods return JSON strings.
5. Test in a browser against `https://<instance>.service-now.com/bulk_convert_store_app_confirm.do`. The page globals (`BAC`, `renderTable`, `uncheckPublished`, and so on) are reachable from the browser console. Wait for `BAC.loader` to be false and every app in `BAC.saveState` before reading results. Poll `BAC.busy` to detect the end of a run.
6. Navigation: the module "Bulk App Clone Assistant" under the System Applications menu, which is limited to the `upgrade_admin` role.
7. Tests: Automated Test Framework (ATF) tests and one suite live in `src/fluent/atf/` (`bulk_app_clone_assistant.now.ts` plus one `.script.js` per test). Server tests use `runServerSideScript` with Jasmine in ES5, page tests use `uiTestScript`. They must stay non-destructive: no publish, install, upgrade, convert, saved list write or normalizer fix. The page tests inject made-up apps into `BAC` through `sn_atf.evaluate`; set `BAC.busy = true` first to stop the real save status checks, then back to false. Platform calls a test exercises (GlideAjax, tracker polling) are stubbed inside `sn_atf.evaluate` and restored afterwards. Run one with `npx @servicenow/sdk cicd test run --test-name "<name>" -a <instance>`. Page tests need a signed-in browser running the Client Test Runner. Add or update a test whenever page or script include logic changes.

## Platform gotchas

1. `this.getParameter()` in a GlideAjax script include returns a Java string. `typeof` is `object`, so `=== 'save'` is false. Always wrap it in `String(... || '')`.
2. Table hierarchy: `sys_scope` is the parent; `sys_app` (development mode apps) and `sys_store_app` (apps installed in store mode) are siblings. The Before Clone tab reads `sys_app` only.
3. The browser cache serves the old client script after an install. Reload with cache bypass when testing.
4. `sys_batch_install_plan.state` values: `installed`, `partial_install`, `ready`, `failed`, `invalid`, `rolled_back`, `in_progress`. `sys_execution_tracker.state`: 0 Pending, 1 Running, 2 Successful, 3 Failed, 4 Cancelled.
5. Switching the application picker (`com.snc.apps.AppsAjaxProcessor.changeApplication`) shows an "update set changed" toast for every call. The save status checks do not need the picker, so the page never switches it while checking. The only per-app switch is in `publishNext`, because the publish permission gate in `BulkPublishMyCompanyApps.server.js` (`canWrite`, `canPublishToAppRepo`) depends on the picker. The page switches back to Global at the end of a run.

## App Repo facts (My Application Repository)

1. The instance's repo is set by `sn_appclient.repository_base_url`. The page only uses the instance's own tables and platform APIs. Do not put the repo host name in UI text.
2. `sn_appauthor.ScopedAppVendorInfoObtainer.obtainDisplayVersionFromAppRepo(appId, version, 'false')` asks the repo whether a version can be published. It returns `{ allowed: true }` or `{ allowed: false, errorMessage }`. The answer does not depend on the application picker. Observed answers:
   1. "X already exists. Please update the version." The repo has exactly X. This is the only answer that names a held version for sure.
   2. "X major|minor|hotfix version is lesser than L previously uploaded. Please update the major|minor|hotfix version." The repo has L, which is above X but not always the repo's latest. A new minor line below the latest minor is rejected this way (1.4.1 with 1.6.0 in the repo), and so is a major below the held versions.
   3. `allowed: true` otherwise. The repo accepts gaps: with 1.0.0 to 1.0.5, 1.1.0 and 1.1.1 in the repo, 1.0.9, 1.1.2, 1.3.0 and 2.0.0 are accepted. So accepted does not mean X is above the latest. Accepted at 0.0.1 means the app was never published; a repo with any version answers 0.0.1 with "lesser than L".
3. Latest repo version (`findRepoLatest`, `walkRepo` in `BulkAppConsole.server.js`): find one held version (the local version, a version named by "lesser than", the start of the local line, the highest version in the instance's `sys_upgrade_plan_item` records for the app, or 1.0.0 for a converted app), then walk forward. Try the next minor, the next patch and the next major, and move up on every "already exists" or higher named version, until none moves. At most 20 calls per app; when the cap is hit the note says "or later". A version published after a gap (1.3.0 with no 1.2.0) can be missed.
4. No script API on the instance returns the repo's latest version of a development mode app, so the page reads it with the walk above and shows it in the status note.
5. Local sources that cannot answer "what version of this dev app is in the repo":
   1. `sys_store_app.latest_version`: only exists for store mode apps, filled by the platform repo sync. Bulk upgrade (`BulkUpgradeMyCompanyApps`) compares `version` to it.
   2. `sys_remote_app` and `sys_app_version`: filled by the repo sync, which leaves out apps present as development mode apps.
   3. `sn_appclient_api_v1.do?app_request_type=list_custom_apps`: the local `sys_app` list.
6. `store_correlation_id` on `sys_app` can be stale or copied from another app. Do not use it as evidence that an app is in the repo.
7. Next version search (`findNextPublishableVersion`): start one minor above the local version, or above the repo's latest when the status check found a later one there, and keep bumping the minor until the repo accepts. A rejection that names a version ("lesser than L") jumps to one minor above L. An app at local 1.0.6 whose repo already holds 1.1.0 gets target 1.2.0.

## Publish traces on the instance

1. `sys_audit` rows for `sys_app.version` and `store_correlation_id`.
2. `sys_upgrade_plan_item` with `id` = app sys_id and `version` = published version, created at publish time by the platform publish, `now-sdk cicd publish` and vendor installs alike. This is the publish record the page uses. An app shows In App Repo when its version was published on another instance, or when this record was removed.
3. Trackers: a parent "Publish Application" job with the child "Publish to the Application Repository" (its `result` holds the new repo record as `appName`), which has the children "Packaging application" and "Uploading application". They carry no app reference.
4. For an app linked to source control, the parent job also runs a source control step after the upload. When that step fails (for example rejected git credentials, or "Repository has changes that are not applied yet"), the parent tracker fails even though the app is in the repo at the new version. The page reads the child trackers (`publishOutcome`) and reports Published with the platform's error.
5. `sys_update_xml` and `sys_update_version` rows for the app record (`sys_app_<id>`) and for the plan item. Exclude both when looking for local edits.
6. Each page driven publish also writes an info line to the system log with source `bulk-store-app-converter`. It is a record of the run only; the save status does not read it.

## Before Clone tab (getPublishState)

Statuses and labels:

1. Not in Repo (`not_in_repo`, red `label-danger`): no starting point found a version and 0.0.1 is accepted, so the repo has no version of the app. Note: "Never published to the App Repo." Not checked by default (new apps may follow a separate onboarding process); the "Hide Not in Repo" chip hides them.
2. Unpublished (`unpublished_version`): the repo's latest version is below the local one, or none was found within the probe limit. The note names the latest when there is one: "Version X is not in the App Repo. App Repo has Y." Otherwise: "Version X is not in the App Repo." A converted app (0.0.0-CONVERTED) is always Unpublished; the walk starts at 0.0.1, then tries the highest published version from the instance's plan items and 1.0.0. The note names the latest or says "No App Repo version found."
3. Changed (`changed`): the repo has the current version, a `sys_upgrade_plan_item` exists for it, and a local change is newer than it. Local change = newest `sys_metadata.sys_updated_on` (excluding app records and plan items) or newest `sys_update_xml` for the app (excluding `sys_app_%` and `sys_upgrade_plan_item_%`).
4. Published (`saved`, purple `label-primary`): the repo has the current version and nothing changed after its plan item. Note: "Published <date>." Only this status is unchecked by default.
5. In App Repo (`in_repo`): the repo's latest is the local version and this instance has no plan item for it, so it cannot be known whether anything changed after the publish. Note: "App Repo has X." plus the last local change date (not a change since publish) and a "Recent changes" link.
6. Behind App Repo (`repo_ahead`): the repo's latest is above the local version, for example after a publish from another instance or from the App Repo page. Note: "App Repo has Y. Increment your local version before publishing.", with "local version" linked to the `sys_app` record. The row checkbox is unchecked and disabled, because a publish below the repo's latest fails. The target version is one minor above Y.
7. Check failed (`check_failed`): retried once automatically, then shows a verbose error with "Retry check" (or "Reload list" when the app left development mode). Stays checked.
8. "Recent changes" link appears only for Changed, In App Repo and Check failed.

Page behavior:

1. Default selection is every app that is not Published. Needs publishing is the same set as a filter. No filter chip starts ticked, so every app shows; the chips never change on their own.
2. Filters: search box, "Needs publishing" with count, then one checkbox per status with counts (Changed, Not in Repo, Unpublished, Behind App Repo, In App Repo, Published). With no status ticked every app shows. Check failed has a checkbox only while at least one app is in that state, and it clears itself when the count returns to 0.
3. Banner: "N apps may have work that has not been saved yet and are good candidates for publishing before cloning." When none are left: "All dev apps are published to the App Repo. Safe to clone."
4. One Status column. During a run the run state (Pending, Publishing, Failed, Skipped) replaces the save status in the cell.
5. After a publish run the list reloads and the published apps come back unchecked. Other selections are kept. The target column for a published app shows `<current> to <next>` (next minor above the published version).
6. A failed publish assumes nothing: the version on record is re-read with the list, and the app's save status is checked again from the instance and the repo.
7. When no next version can be found the target column shows the current version only. The error text is returned when Publish is clicked.
8. Check failed error text (server side) names the app, scope, sys_id, version, the step that failed, the exception with line and stack, the repo host, user, instance and time. Every Check failed row has an "Error logs for this check" link to `syslog_list.do` filtered to `level=2` in a window of about 10 seconds around the check.

## Restore tab (After Clone: Restore)

1. Columns: Local Version (`sys_store_app.version`) and Target Version (`sys_store_app.latest_version`, filled by the platform App Repo sync). Badge "Upgrade" when the target is above the local version. Buttons: Upgrade and Convert, Upgrade, Convert to Dev. Search matches name, scope and local version.
2. Empty `latest_version` means the sync has not run. Opening the tab runs the same sync as My Company Applications (`sn_appclient_api_v1.do?app_request_type=list_apps_versions&shared_internally=true&isFirstLoad=true` returns `storetrackerId`, then poll `get_store_sync_status` until `isComplete`). A note above the toolbar shows the refresh state, with a Refresh again link.
3. Upgrade and Convert skips apps at `0.0.0-CONVERTED` with no App Repo version ("No App Repo version found to upgrade to. Use Convert to Dev to convert it as it is."). Convert to Dev converts them anyway. Upgrade marks apps with nothing to upgrade as Skipped.
4. `canConvertSysStoreApp` returns false for scoped apps when `sn_appauthor.all_company_keys` is empty. The daily job "Check Scoped App Author Config Changes" (`ConfigChecker`) rewrites that property from the App Repo vendor record.
5. Converted apps stay on the list (greyed, checkbox disabled) until the tab is reopened. Each tab reloads its list when opened.
6. Apps whose version a conversion reset (0.0.0-CONVERTED) show on Before Clone as "App Repo has X." and can be converted back to store mode so they can be upgraded.
7. Known issue, fix pending: Upgrade and Convert repairs a 0.0.0-CONVERTED version only while the app is still in store mode with `latest_version` set, as on a fresh clone. Converting a 0.0.0-CONVERTED dev app to store mode leaves `latest_version` empty, and a Refresh again does not fill it, so After Clone shows "Not in App Repo, cannot restore automatically" and the app is stranded until it is converted back to dev mode. The planned fix:
   1. In `canConvertToStore` (ui-pages/bulk_convert_store_app_confirm.now.ts), drop the `(s.isConverted && !!s.repoVersion)` clause so only Published apps can be converted to store mode.
   2. Give converted dev rows a hover note: set the local version on the app record back to the App Repo version, or publish a new version. Either puts the app back on a real version, and then Convert to Store and Upgrade and Convert work again.

## Local edit signals (from file history)

1. `sys_update_version.source_table = sys_upgrade_history`: files written by an install or upgrade from the repo.
2. `sys_update_version.source_table = sys_update_set`: local edits (and conversions, version bumps).
3. Installed vendor apps have file timestamps equal to the install time; those dates say nothing about editing.
4. No reliable clone date exists on an instance, so status logic does not depend on one.

## Design rules

1. Never hide apps from the Before Clone list (no Global scope filter). Losing work is the main risk.
2. Do not force a version bump and republish unless the app changed on this instance since it came from the repo.
3. Every status must tell the user what to do. No "Unknown".
4. Show only what the instance or the repo confirms. When a fact cannot be checked, leave it out instead of guessing or showing a placeholder.
5. Short labels: "Changed", "Unpublished", "Published", "Publish".
6. Say "the App Repo", never the repo host.
