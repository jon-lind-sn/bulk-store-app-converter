var BulkAppConsole = Class.create();
BulkAppConsole.prototype = Object.extendsObject(global.AbstractAjaxProcessor, (function() {

    var SAVED_LIST_PROPERTY = 'bulk_convert_store_app.convertible_apps';
    var PUBLISH_LOG_PROPERTY = 'bulk_convert_store_app.publish_log';
    var NOT_ADMIN = JSON.stringify({ ok: false, error: 'admin role required' });

    function isConvertedVersion(version) {
        return /CONVERTED/i.test(String(version || ''));
    }

    function toList(csv) {
        var seen = {};
        var out = [];
        var parts = String(csv || '').split(',');
        for (var i = 0; i < parts.length; i++) {
            var v = parts[i].trim();
            if (v && !seen[v]) {
                seen[v] = true;
                out.push(v);
            }
        }
        return out;
    }

    function numeric(dateTimeStr) {
        if (!dateTimeStr) return 0;
        return new GlideDateTime(dateTimeStr).getNumericValue();
    }

    function getRestoreApps() {
        var upgrader = new global.BulkUpgradeMyCompanyApps();
        var apps = [];
        var prevName;
        var gr = new GlideRecord('sys_store_app');
        gr.addQuery('is_store_app', false);
        gr.orderBy('name');
        gr.query();
        while (gr.next()) {
            var name = gr.getValue('name');
            // Same name dedupe as upgradeByIds so the table matches what the upgrade will do.
            if (name === prevName) continue;
            prevName = name;
            var sysId = gr.getUniqueValue();
            var version = gr.getValue('version') || '';
            var latest = gr.getValue('latest_version') || '';
            var convertible = false;
            try {
                convertible = !!sn_app_api.AppStoreAPI.canConvertSysStoreApp(sysId);
            } catch (e) {
                gs.error('BulkAppConsole: error checking convertibility for ' + sysId + ': ' + e);
            }
            apps.push({
                sys_id: sysId,
                name: name || sysId,
                scope: gr.getValue('scope') || '',
                version: version,
                latest_version: latest,
                upgradeAvailable: upgrader.updateAvailable(gr),
                convertible: convertible,
                isConverted: isConvertedVersion(version),
                restorable: !!latest && !isConvertedVersion(latest)
            });
        }
        return apps;
    }

    function getSaveApps() {
        var apps = [];
        var gr = new GlideRecord('sys_app');
        // sys_store_app extends sys_app, so restrict to true dev mode apps.
        gr.addQuery('sys_class_name', 'sys_app');
        gr.orderBy('name');
        gr.query();
        while (gr.next()) {
            var sysId = gr.getUniqueValue();
            try {
                if (!sn_app_api.AppStoreAPI.canConvertSysApp(sysId)) continue;
            } catch (e) {
                gs.error('BulkAppConsole: error checking convertibility for ' + sysId + ': ' + e);
                continue;
            }
            var scope = gr.getValue('scope') || '';
            apps.push({
                sys_id: sysId,
                name: gr.getValue('name') || sysId,
                scope: scope,
                version: gr.getValue('version') || '',
                isConverted: isConvertedVersion(gr.getValue('version'))
            });
        }
        return apps;
    }

    function getLastChanged(appId) {
        // Publishing writes the app record and a sys_upgrade_plan_item, so ignore those.
        var latest = '';
        var gr = new GlideRecord('sys_metadata');
        gr.addQuery('sys_scope', appId);
        gr.addQuery('sys_class_name', 'NOT IN', 'sys_app,sys_store_app,sys_scope,sys_upgrade_plan_item');
        gr.orderByDesc('sys_updated_on');
        gr.setLimit(1);
        gr.query();
        if (gr.next()) latest = gr.getValue('sys_updated_on');

        // Customer updates catch local edits whose file timestamp was not moved.
        var xml = new GlideRecord('sys_update_xml');
        xml.addQuery('application', appId);
        xml.addQuery('name', 'NOT LIKE', 'sys_app_%');
        xml.addQuery('name', 'NOT LIKE', 'sys_upgrade_plan_item_%');
        xml.orderByDesc('sys_updated_on');
        xml.setLimit(1);
        xml.query();
        if (xml.next() && numeric(xml.getValue('sys_updated_on')) > numeric(latest)) latest = xml.getValue('sys_updated_on');
        return latest;
    }

    function getLastPublished(appId, scope, version) {
        // 1. Each publish creates a sys_upgrade_plan_item with id = app sys_id and the published version (spiked on the dev instance).
        var gr = new GlideRecord('sys_upgrade_plan_item');
        gr.addQuery('id', appId);
        gr.addQuery('version', version);
        gr.orderByDesc('sys_created_on');
        gr.setLimit(1);
        gr.query();
        if (gr.next()) {
            return gr.getValue('sys_created_on');
        }
        // 2. Timestamp written by this page after a publish.
        try {
            var log = JSON.parse(gs.getProperty(PUBLISH_LOG_PROPERTY, '{}'));
            if (log && log[scope]) return log[scope];
        } catch (e) {
            // fall through to in_repo
        }
        return '';
    }

    function repoHost() {
        var url = gs.getProperty('sn_appclient.repository_base_url', '') || '';
        return url.replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    }

    /*
     * What verify_version (obtainDisplayVersionFromAppRepo) answers, as observed on the dev instance:
     * 1. "X already exists. Please update the version." when the App Repo has exactly X. This is the only answer that names a held version for sure.
     * 2. "X major|minor|hotfix version is lesser than L previously uploaded. ..." The App Repo has L, which is above X but not always its latest.
     * 3. allowed: true otherwise. The App Repo accepts gaps (1.0.9 while it has 1.1.1), so this does not mean X is above its latest.
     * The latest version is found by walking forward from a held version with exact checks (walkRepo).
     */
    var MAX_REPO_PROBES = 20;

    function versionParts(version) {
        var p = String(version || '').split('.');
        return [parseInt(p[0], 10) || 0, parseInt(p[1], 10) || 0, parseInt(p[2], 10) || 0];
    }

    function compareParts(a, b) {
        for (var i = 0; i < 3; i++) {
            if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
        }
        return 0;
    }

    /** Returns { kind: 'accepted'|'exists'|'lesser'|'unknown', version: L for 'lesser', text }. */
    function parseRepoAnswer(info) {
        if (info && info.allowed === true) return { kind: 'accepted', version: '', text: '' };
        var text = String((info && info.errorMessage) || '');
        if (/already exists/i.test(text)) return { kind: 'exists', version: '', text: text };
        var m = /lesser than\s+(\d+\.\d+\.\d+)\s+previously uploaded/i.exec(text);
        if (m) return { kind: 'lesser', version: m[1], text: text };
        return { kind: 'unknown', version: '', text: text };
    }

    function repoProbe(ctx, parts) {
        ctx.probes++;
        var answer = parseRepoAnswer(ctx.obtainer.obtainDisplayVersionFromAppRepo(ctx.appId, parts.join('.'), 'false'));
        if (answer.kind === 'unknown') {
            throw new Error('The App Repo gave an unexpected answer for version ' + parts.join('.') + ': ' + (answer.text || '(empty)'));
        }
        return answer;
    }

    /**
     * Latest version the App Repo has, walking forward from held, a version it has. Tries the next minor, the next patch and
     * the next major, moving up on every held or named version. Returns { version, capped }. capped means the probe limit was
     * hit, so the App Repo may have later versions. A version published after a gap (1.3.0 with no 1.2.0) can be missed.
     */
    function walkRepo(ctx, held) {
        var h = held.slice();
        var moved = true;
        while (moved) {
            moved = false;
            var nexts = [[h[0], h[1] + 1, 0], [h[0], h[1], h[2] + 1], [h[0] + 1, 0, 0]];
            for (var i = 0; i < nexts.length && !moved; i++) {
                if (ctx.probes >= MAX_REPO_PROBES) return { version: h.join('.'), capped: true };
                var answer = repoProbe(ctx, nexts[i]);
                if (answer.kind === 'exists') {
                    h = nexts[i];
                    moved = true;
                } else if (answer.kind === 'lesser' && compareParts(versionParts(answer.version), h) > 0) {
                    h = versionParts(answer.version);
                    moved = true;
                }
            }
        }
        return { version: h.join('.'), capped: false };
    }

    /** Highest version in this instance's publish records for the app, or null. A conversion keeps the app sys_id, so these survive it. */
    function highestPublishedVersion(appId) {
        var best = null;
        var gr = new GlideRecord('sys_upgrade_plan_item');
        gr.addQuery('id', appId);
        gr.query();
        while (gr.next()) {
            var v = gr.getValue('version') || '';
            if (!/^\d+\.\d+\.\d+$/.test(v)) continue;
            var parts = versionParts(v);
            if (!best || compareParts(parts, best) > 0) best = parts;
        }
        return best;
    }

    /** Walks from start if the App Repo has it or names a later version. Returns { version, capped } or null. */
    function walkFrom(ctx, start) {
        var answer = repoProbe(ctx, start);
        if (answer.kind === 'exists') return walkRepo(ctx, start);
        if (answer.kind === 'lesser') return walkRepo(ctx, versionParts(answer.version));
        return null;
    }

    /** Latest App Repo version for an app whose local version is cur, or '' when none was found. Returns { version, capped }. */
    function findRepoLatest(ctx, cur, isConverted) {
        var found = walkFrom(ctx, cur);
        if (found) return found;
        // Accepted. The App Repo accepts gaps (0.0.1 or 2.0.0 while it has 1.0.0), so accepted does not mean it has nothing.
        // Try other starting points: the start of the local line (or of the major for an x.y.0 version), the highest version
        // in this instance's publish records, and 1.0.0 for a converted app.
        var starts = [];
        if (!isConverted && !(cur[1] === 0 && cur[2] === 0)) starts.push(cur[2] > 0 ? [cur[0], cur[1], 0] : [cur[0], 0, 0]);
        var published = highestPublishedVersion(ctx.appId);
        if (published) starts.push(published);
        if (isConverted) starts.push([1, 0, 0]);
        var tried = [cur.join('.')];
        for (var i = 0; i < starts.length; i++) {
            var key = starts[i].join('.');
            if (tried.indexOf(key) >= 0) continue;
            tried.push(key);
            if (ctx.probes >= MAX_REPO_PROBES) return { version: '', capped: true };
            found = walkFrom(ctx, starts[i]);
            if (found) return found;
        }
        // 0.0.1 settles it: accepted means the App Repo has no version of the app, "lesser than L" means it has L.
        if (tried.indexOf('0.0.1') < 0) {
            if (ctx.probes >= MAX_REPO_PROBES) return { version: '', capped: true };
            found = walkFrom(ctx, [0, 0, 1]);
            if (found) return found;
        }
        return { version: '', capped: false, none: true };
    }

    function getPublishState(appId) {
        var result = { ok: false, saveStatus: 'check_failed', repoHost: repoHost(), repoVersion: '', currentVersion: '', lastChanged: '', lastPublished: '', nextVersion: '', isConverted: false, error: '' };
        var appGR = new GlideRecord('sys_app');
        if (!appId || !appGR.get(appId) || appGR.getValue('sys_class_name') !== 'sys_app') {
            result.code = 'not_dev';
            result.error = 'This app is no longer in development mode.';
            return result;
        }
        result.currentVersion = appGR.getValue('version') || '';
        result.isConverted = isConvertedVersion(result.currentVersion);
        var scope = appGR.getValue('scope') || '';
        var step = 'start';
        var startedAt = new GlideDateTime();

        try {
            step = 'create ScopedAppVendorInfoObtainer';
            var ctx = { obtainer: new sn_appauthor.ScopedAppVendorInfoObtainer(), appId: appId, probes: 0 };
            // A conversion reset the version, so it says nothing about the App Repo. Start from the lowest version instead.
            var cur = result.isConverted ? [0, 0, 1] : versionParts(result.currentVersion);
            step = 'ask the App Repo (verify_version) which versions it has, starting at ' + cur.join('.');
            var latest = findRepoLatest(ctx, cur, result.isConverted);
            result.repoVersion = latest.version;
            result.repoCapped = latest.capped;
            var cmp = latest.version ? compareParts(versionParts(latest.version), cur) : -1;
            if (latest.none) {
                result.saveStatus = 'not_in_repo';
            } else if (result.isConverted || cmp < 0) {
                result.saveStatus = 'unpublished_version';
            } else if (cmp > 0) {
                result.saveStatus = 'repo_ahead';
            } else {
                step = 'read the latest local change (getLastChanged)';
                result.lastChanged = getLastChanged(appId);
                step = 'read the publish record (getLastPublished)';
                result.lastPublished = getLastPublished(appId, scope, result.currentVersion);
                if (result.lastPublished && result.lastChanged) {
                    result.saveStatus = numeric(result.lastChanged) > numeric(result.lastPublished) ? 'changed' : 'saved';
                } else if (result.lastPublished) {
                    result.saveStatus = 'saved';
                } else {
                    // App Repo has this version, but this instance has no publish record to compare against.
                    result.saveStatus = 'in_repo';
                }
            }
        } catch (e) {
            gs.error('BulkAppConsole.getPublishState verify failed for ' + appId + ': ' + e);
            result.saveStatus = 'check_failed';
            // Window for the System Log link, in the user's time zone, padded by 5 seconds.
            var winFrom = new GlideDateTime(startedAt.getValue());
            winFrom.addSeconds(-5);
            var winTo = new GlideDateTime();
            winTo.addSeconds(5);
            result.logFrom = winFrom.getDisplayValueInternal();
            result.logTo = winTo.getDisplayValueInternal();
            result.error = 'Could not check the App Repo for ' + (appGR.getValue('name') || appId) + ' (scope ' + scope + ', sys_id ' + appId + ', version ' + result.currentVersion + ').\n' +
                'Failed while trying to: ' + step + '.\n' +
                'Error: ' + e + (e && e.lineNumber ? ' (line ' + e.lineNumber + (e.fileName ? ' of ' + e.fileName : '') + ')' : '') + (e && e.stack ? '\nStack: ' + String(e.stack).substring(0, 600) : '') + '\n' +
                'App Repo host: ' + (repoHost() || 'sn_appclient.repository_base_url is empty') + '. Run by ' + gs.getUserName() + ' on ' + gs.getProperty('instance_name', '') + ' at ' + new GlideDateTime().getValue() + ' UTC.\n' +
                'The error logs link below shows System Log errors from the time of this check (search BulkAppConsole.getPublishState).';
        }

        try {
            // The next minor above the App Repo's latest when it is ahead, or when a conversion reset the local version.
            var base = result.repoVersion && (result.saveStatus === 'repo_ahead' || result.isConverted) ? result.repoVersion : result.currentVersion;
            var next = new global.BulkPublishMyCompanyApps().findNextPublishableVersion(appId, base);
            result.nextVersion = next.version || '';
            if (!result.nextVersion && next.repoError) result.error = next.repoError;
        } catch (e2) {
            gs.error('BulkAppConsole.getPublishState next version failed for ' + appId + ': ' + e2);
        }
        result.ok = true;
        return result;
    }

    function guarded(name, fn) {
        if (!gs.hasRole('admin')) return NOT_ADMIN;
        try {
            return JSON.stringify(fn());
        } catch (e) {
            gs.error('BulkAppConsole.' + name + ' failed: ' + e);
            return JSON.stringify({ ok: false, error: 'Server error in ' + name + ': ' + e });
        }
    }

    return {
        /** sysparm_list = restore or save. Returns { ok, apps }. */
        getApps: function() {
            var tab = String(this.getParameter('sysparm_list') || '');
            return guarded('getApps', function() {
                return { ok: true, apps: tab === 'save' ? getSaveApps() : getRestoreApps() };
            });
        },

        /** Returns { ok, isGlobal, company: { codes, prefixes, source } }. company.prefixes is empty when no company code is set. */
        getPrereqs: function() {
            return guarded('getPrereqs', function() {
                return { ok: true, isGlobal: gs.getCurrentApplicationScope() === 'global', company: new global.BulkAppCompany().get() };
            });
        },

        /** sysparm_sys_ids = comma list of sys_store_app sys_ids. */
        startUpgrade: function() {
            var ids = toList(String(this.getParameter('sysparm_sys_ids') || ''));
            return guarded('startUpgrade', function() {
                var res = new global.BulkUpgradeMyCompanyApps().upgradeByIds(ids);
                var packages = [];
                for (var i = 0; i < res.packages.length; i++) {
                    var p = res.packages[i];
                    packages.push({ sys_id: p.id, name: p.displayName, from: p.fromVersion, to: p.requested_version });
                }
                return { ok: true, packages: packages, batchId: res.batchId, trackerId: res.trackerId };
            });
        },

        /** sysparm_sys_id = sys_app sys_id. */
        getPublishState: function() {
            var appId = String(this.getParameter('sysparm_sys_id') || '');
            return guarded('getPublishState', function() {
                return getPublishState(appId);
            });
        },

        /** sysparm_batch_id. Returns { ok, state, stateLabel }. */
        getBatchState: function() {
            var batchId = String(this.getParameter('sysparm_batch_id') || '');
            return guarded('getBatchState', function() {
                var gr = new GlideRecord('sys_batch_install_plan');
                if (!batchId || !gr.get(batchId)) return { ok: false, error: 'Batch install plan not found.' };
                return { ok: true, state: gr.getValue('state'), stateLabel: gr.state.getDisplayValue() };
            });
        },

        /** sysparm_sys_id. Records a publish time for the app scope in the publish_log property. */
        recordPublish: function() {
            var appId = String(this.getParameter('sysparm_sys_id') || '');
            return guarded('recordPublish', function() {
                var gr = new GlideRecord('sys_app');
                if (!appId || !gr.get(appId)) return { ok: false, error: 'Application not found in sys_app.' };
                var log = {};
                try {
                    log = JSON.parse(gs.getProperty(PUBLISH_LOG_PROPERTY, '{}')) || {};
                } catch (e) {
                    log = {};
                }
                log[gr.getValue('scope')] = new GlideDateTime().getValue();
                gs.setProperty(PUBLISH_LOG_PROPERTY, JSON.stringify(log));
                return { ok: true };
            });
        },

        /** Phase 3. Returns { ok, scopes }. */
        getSavedList: function() {
            return guarded('getSavedList', function() {
                return { ok: true, scopes: toList(gs.getProperty(SAVED_LIST_PROPERTY, '')) };
            });
        },

        /** Phase 3. sysparm_scopes = comma list, trimmed and deduped before saving. */
        saveSavedList: function() {
            var scopes = toList(String(this.getParameter('sysparm_scopes') || ''));
            return guarded('saveSavedList', function() {
                gs.setProperty(SAVED_LIST_PROPERTY, scopes.join(','));
                return { ok: true, scopes: scopes };
            });
        },

        type: 'BulkAppConsole'
    };
})());
