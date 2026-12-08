> **Latest shared version update set:** Download [`Bulk-Store-App-Converter-1.3.0.xml`](share/Bulk-Store-App-Converter-1.3.0.xml) and load it directly into your instance.

# Bulk Store App Upgrader and Converter

A global-scope ServiceNow utility that helps administrators get company apps through an instance clone. Before the clone, it publishes development mode apps to My Application Repository (App Repo) so no work is lost. After the clone, it upgrades store mode apps and converts them back to development mode.

Demo and discussion: https://sn.works/aemc/bulkupgradeconvert

![Bulk App Clone Assistant, Before Clone tab](images/before-clone.jpg)

## Install

Choose one option.

1. **Update set (recommended).** Download [`Bulk-Store-App-Converter-1.3.0.xml`](share/Bulk-Store-App-Converter-1.3.0.xml), the latest version. On your instance, open **Retrieved Update Sets**, import the file, then preview and commit it. Earlier versions are in the [`share`](share) folder.
2. **now-sdk.** Clone this repo, authenticate with `npx @servicenow/sdk auth`, then run `npm run build` and `npm run deploy`.

**Requirements:** the `admin` role and ServiceNow Washington DC or later.

## Use

Open **System Applications > Bulk App Clone Assistant**. The page has two tabs. Add `?sysparm_tab=save` to the page URL (`bulk_convert_store_app_confirm.do`) to open Before Clone, or `?sysparm_tab=restore` to open After Clone. Without it, the page opens the tab you used last in that browser, and After Clone the first time.

### Before Clone: Save Work

Run this on the instance you are about to clone over. The tab lists every development mode app with one status:

1. **Changed**: edited after it was published.
2. **Not in Repo**: the App Repo has no version of the app, so it may have missed being published. These apps are not selected by default, because new apps often follow a separate onboarding process. Tick **Hide Not in Repo** to hide them.
3. **Unpublished**: the App Repo has an earlier version, but not the local one. The note names the App Repo's version.
4. **Behind App Repo**: the App Repo has a later version than the local one, for example one published from another instance. Increment your local version (linked to the app record) before publishing. These apps cannot be selected until then. The publish targets the next minor above the App Repo's version.
5. **In App Repo**: the App Repo has the local version, but this instance can't tell when it was published (for example it was published from another instance). Changes made since the publish can't be ruled out, so treat it as possibly unpublished. The date shown is the latest local change, not a change since the publish.
6. **Published**: the App Repo has this version and nothing changed since.
7. **Check failed**: the check could not finish. Use **Retry check** or follow the error log link.

Every app that is not Published starts selected, and the list shows every app. Narrow the list with the search box, **Needs publishing**, or the status checkboxes. **Recent changes** shows what was edited locally.

1. Click **Publish**. Each selected app goes to the App Repo at the next minor version the App Repo accepts. The Target Version column shows the version the publish will use.
2. When the banner reads "All dev apps are published to the App Repo. Safe to clone.", clone the instance.

**Convert to Store** converts the selected apps to store mode. It works on any selected app. When some of them are not Published, the confirm names them: After Clone can restore an app by upgrading only when the App Repo has its version, so publish first where you can (see **Fixing a `0.0.0-CONVERTED` version** under After Clone).

The page switches the application picker per app while publishing, shows a "Scope changed to Global" notice, and returns the picker to **Global** when the run ends.

### After Clone: Restore

![Bulk App Clone Assistant, After Clone: Restore tab](images/after-clone-restore.jpg)

Run this on the cloned instance. Opening the tab refreshes My Company Applications from the App Repo so the Published column (the latest version in the App Repo) is current. Apps with a newer published version show an **Upgrade** badge, and the **Upgrades available** checkbox filters to them. Apps with nothing to upgrade show **No upgrade available**, with the reason when they cannot be converted either. When `sn_appauthor.all_company_keys` is empty, the page warns that the platform converts no scoped app to dev mode.

1. **Upgrade and Convert**: upgrades each selected app, then converts it to development mode.
2. **Upgrade**: upgrades each selected app and leaves it in store mode.
3. **Convert to Dev**: converts each selected app to development mode as it is.

Apps at `0.0.0-CONVERTED` with no App Repo version are skipped by the upgrade actions. Use **Convert to Dev** for those.

**Fixing a `0.0.0-CONVERTED` version.** Upgrade and Convert restores the App Repo version of an app that is still in store mode, as on a fresh clone. Once such an app is in dev mode, do not convert it back to store mode: the platform drops its App Repo version, and After Clone can no longer upgrade it. Instead, open the app record and set its version back to the version the App Repo has, or publish it as a new version. Before Clone then shows it as Published again.

**Save selection** writes the checked apps to the `bulk_convert_store_app.convertible_apps` system property (a comma-separated list of scopes, such as `x_myapp_1,x_myapp_2`). **Load saved list** checks them again, for example on a fresh clone.

## Scope Normalizer

An optional admin tool for files whose version history spans more than one scope. A common cause is a record customized in `global` through update sets and later shipped inside a scoped app: the app install writes a newer version in the app scope but leaves the current flag on an older `global` version, so the install skips the record. The Scope Normalizer finds these files and repairs them so every version sits in the app scope with the newest version current. See [SCOPE-NORMALIZER.md](SCOPE-NORMALIZER.md) for the detection patterns, options and test results.

It runs on the instance as the `MultiScopeHistoryFinder` script include, driven by the fix script **Find multi-scope history files**. It adds no tables, and it logs every change to the system log (source `MultiScopeHistory`).

**Configure.** Open the fix script and edit `OPTIONS` at the top:

1. `filter`: an encoded query on `sys_update_version`. Empty covers your company's app scopes (`x_<company code>_`), where the company code comes from the `glide.appcreator.company.code` system property. The run stops with an error that names the property when it is not set. Add conditions to narrow it, for example to one app scope or one file name prefix.
2. `revert`: when a file's newest version is in `history` state, make it the current version. This is the same as **Revert to this version** on the version record.
3. `normalize`: move the file's version history rows into the app scope.
4. `updateXml`: `none` (default), `normalize` to move the file's update XML rows into the app scope, or `delete_new` to delete update XML rows outside the app scope that the run created, such as the one a revert writes.
5. `limit`: the most files to check. Any repair needs a `limit` of 1 or more, so a wrong filter cannot change every file in one run.

**Run.**

1. Test pass: leave `revert` and `normalize` as `false` and run it. Nothing changes. The output lists each file with its pattern, scope path and the number of version rows outside the app scope, so you can confirm the filter matches what you expect.
2. Repair one file: set `revert` and/or `normalize` to `true`, narrow the `filter` to one file, set `limit: 1` and run it again. Check the file's version history and confirm the install no longer skips it.
3. Widen the `filter` and `limit` once the one-file result looks right.

Run it on a test instance first. A repair reverts the record to its newest version and moves every version row into the app scope.

## Tests

The app ships 12 Automated Test Framework (ATF) tests in one suite, **Bulk Store App Converter Suite**. The source is in `src/fluent/atf/`. They read and check but never publish to the App Repo, install, upgrade or convert an app, save the saved list, or run a Scope Normalizer fix.

1. **Server tests (7).** Scope Normalizer classification, option parsing, links and report-only runs, the bulk upgrade version comparison, and the page server API as an admin and as a user with no roles.
2. **Page tests (5).** The layout and tabs, search, filters and selection on both tabs, the page helper functions, and the page being hidden from non-admins. The filter tests replace the app list in the page with made-up apps, so they need no particular data on the instance.

Run the suite from **Automated Test Framework > Test Suites**, or with `npx @servicenow/sdk cicd testsuite run --test-suite-name "Bulk Store App Converter Suite" -a <alias>`. The server tests run on their own. The page tests need a browser signed in to the instance with the Client Test Runner open (**Automated Test Framework > Run Test Runner**), unless the instance has the ATF Cloud Runner. Opening the After Clone tab refreshes versions from the App Repo, as it does for any user.

## Contributing

Fork it and make it your own. There is no warranty. Open an issue or reach out to become a contributor.
