// Calls the page's pure helper functions in the page's own JavaScript. No server call is made and no state is changed.
await sn_atf.navigate('/bulk_convert_store_app_confirm.do?sysparm_tab=save')
await screen.findByRole('heading', { name: 'Bulk App Clone Assistant', timeout: 20000 })

// The install decodes HTML entities in this script, so the ampersand is built from its character code.
const AMP = String.fromCharCode(38)
const r = await sn_atf.evaluate(function () {
    var out = {}
    out.esc = esc('<a href="x" t=' + "'" + 'y' + "'" + '>&</a>')
    out.escNull = esc(null)
    out.escUndef = esc(undefined)
    out.escNum = esc(0)
    out.next = [nextMinorVersion('1.4.7'), nextMinorVersion('2'), nextMinorVersion('x'), nextMinorVersion('3.0.0-SNAPSHOT')]
    out.pad = [pad2(3), pad2(12)]
    out.stamp = [
        localStamp(new Date(2026, 0, 5, 9, 3, 7), 0),
        localStamp(new Date(2026, 0, 5, 9, 3, 7), 5),
        localStamp(new Date(2026, 0, 5, 9, 3, 7), -10),
        localStamp(new Date(2026, 0, 5, 23, 59, 58), 5)
    ]
    out.url = decodeURIComponent(errorLogUrl('2026-01-05 09:03:02', '2026-01-05 09:03:12'))
    out.note = {
        inRepo: saveNote({ saveStatus: 'in_repo', currentVersion: '1.2.0', repoVersion: '1.2.0' }),
        inRepoDated: saveNote({ saveStatus: 'in_repo', currentVersion: '1.2.0', repoVersion: '1.2.0', lastChanged: '2026-01-04 10:00:00' }),
        repoAhead: saveNote({ saveStatus: 'repo_ahead', currentVersion: '1.2.0', repoVersion: '1.4.0' }),
        repoAheadCapped: saveNote({ saveStatus: 'repo_ahead', currentVersion: '1.2.0', repoVersion: '1.9.0', repoCapped: true }),
        notInRepo: saveNote({ saveStatus: 'not_in_repo', currentVersion: '1.0.0' }),
        unpubConvertedNone: saveNote({ saveStatus: 'unpublished_version', isConverted: true, currentVersion: '0.0.0-CONVERTED' }),
        unpubRepo: saveNote({ saveStatus: 'unpublished_version', currentVersion: '1.3.0', repoVersion: '1.2.0' }),
        unpubNoRepo: saveNote({ saveStatus: 'unpublished_version', currentVersion: '1.3.0' }),
        unpubConverted: saveNote({ saveStatus: 'unpublished_version', isConverted: true, currentVersion: '0.0.0-CONVERTED', repoVersion: '1.2.0' }),
        changed: saveNote({ saveStatus: 'changed', lastChanged: '2026-01-04 10:00:00', lastPublished: '2026-01-02 10:00:00' }),
        saved: saveNote({ saveStatus: 'saved', lastPublished: '2026-01-02 10:00:00' }),
        failed: saveNote({ saveStatus: 'check_failed', error: 'boom' }),
        failedNoDetail: saveNote({ saveStatus: 'check_failed' }),
        other: saveNote({ saveStatus: 'whatever' })
    }
    out.selectable = [
        !!isRowSelectable('save', {}),
        !!isRowSelectable('restore', {}),
        !!isRowSelectable('restore', { upgradeAvailable: true }),
        !!isRowSelectable('restore', { convertible: true }),
        !!isRowSelectable('restore', { upgradeAvailable: true, convertible: true, gone: true })
    ]
    out.reasonGone = unselectableReason({ gone: true })
    out.reasonOther = unselectableReason({})
    out.targetNotInRepo = targetHtml('restore', { isConverted: true, restorable: false })
    out.targetLatest = targetHtml('restore', { latest_version: '1.2.0' })
    out.targetConvertOnly = targetHtml('restore', {})
    out.statusNone = statusHtml(null)
    out.statusFailed = statusHtml({ label: 'Failed', note: 'x<y' })
    out.statusLink = statusHtml({ label: 'Complete', note: 'Open', href: 'a.do?x=1&y=2' })
    out.statusUnknown = statusHtml({ label: 'Mystery' })
    // A failed Publish Application job whose App Repo upload step finished, as left by a later source control failure
    var failedJob = { state: '3', message: 'This operation failed', result: JSON.stringify({ 'error.message': 'Repository authentication failed', 'error.code': '1001' }) }
    var uploadDone = { state: '2', message: 'Success!', result: JSON.stringify({ appLink: '', appName: 'REPOAPP0000000001' }) }
    var uploadFailed = { state: '3', message: 'This operation failed', result: '' }
    out.outcome = {
        uploadDone: publishOutcome(failedJob, [uploadDone]),
        uploadFailed: publishOutcome(failedJob, [uploadFailed]),
        noChildren: publishOutcome({ state: '3', message: 'This operation failed', result: '' }, []),
        badResult: publishOutcome({ state: '4', message: 'Cancelled', result: 'not json' }, null),
        doneWithoutRepoRecord: publishOutcome(failedJob, [{ state: '2', message: 'Application packaged successfully', result: '' }])
    }
    out.gitLinks = {
        auth: gitPushLinks('app1', '1001', 'job1'),
        remote: gitPushLinks('app1', '1010', 'job1'),
        other: gitPushLinks('app1', '9999', 'job1')
    }
    out.tabParam = getUrlParam('sysparm_tab')
    out.noParam = getUrlParam('sysparm_nothing')
    return JSON.stringify(out)
})
const o = JSON.parse(r)

// esc
expect(o.esc).toBe(AMP + 'lt;a href=' + AMP + 'quot;x' + AMP + 'quot; t=' + AMP + '#39;y' + AMP + '#39;' + AMP + 'gt;' + AMP + 'amp;' + AMP + 'lt;/a' + AMP + 'gt;')
expect(o.escNull).toBe('')
expect(o.escUndef).toBe('')
expect(o.escNum).toBe('0')

// versions and time stamps
expect(o.next).toEqual(['1.5.0', '2.1.0', '0.1.0', '3.1.0'])
expect(o.pad).toEqual(['03', '12'])
expect(o.stamp).toEqual(['2026-01-05 09:03:07', '2026-01-05 09:03:12', '2026-01-05 09:02:57', '2026-01-06 00:00:03'])

// error log link
expect(o.url.indexOf('syslog_list.do?sysparm_query=')).toBe(0)
expect(o.url).toContain('^level=2')
expect(o.url).toContain("sys_created_on<=javascript:gs.dateGenerate('2026-01-05','09:03:12')")
expect(o.url).toContain("sys_created_on>=javascript:gs.dateGenerate('2026-01-05','09:03:02')")

// save status notes
expect(o.note.inRepo).toBe('App Repo has 1.2.0.')
expect(o.note.inRepoDated).toBe('App Repo has 1.2.0. Last change 2026-01-04.')
expect(o.note.repoAhead).toBe('App Repo has 1.4.0. Increment your local version before publishing.')
expect(o.note.repoAheadCapped).toBe('App Repo has 1.9.0 or later. Increment your local version before publishing.')
expect(o.note.notInRepo).toBe('Never published to the App Repo.')
expect(o.note.unpubConvertedNone).toBe('No App Repo version found.')
expect(o.note.unpubRepo).toBe('Version 1.3.0 is not in the App Repo. App Repo has 1.2.0.')
expect(o.note.unpubNoRepo).toBe('Version 1.3.0 is not in the App Repo.')
expect(o.note.unpubConverted).toBe('App Repo has 1.2.0.')
expect(o.note.changed).toBe('Changed 2026-01-04, published 2026-01-02.')
expect(o.note.saved).toBe('Published 2026-01-02.')
expect(o.note.failed).toBe('boom')
expect(o.note.failedNoDetail).toBe('The App Repo check did not return a result.')
expect(o.note.other).toBe('')

// a failed publish job counts as published only when its App Repo upload step finished
expect(o.outcome.uploadDone).toEqual({ published: true, detail: 'Repository authentication failed', code: '1001' })
expect(o.outcome.uploadFailed).toEqual({ published: false, detail: 'Repository authentication failed', code: '1001' })
expect(o.outcome.noChildren).toEqual({ published: false, detail: 'This operation failed', code: '' })
expect(o.outcome.badResult).toEqual({ published: false, detail: 'Cancelled', code: '' })

// git push failure links: repository settings for authentication, Studio always, the publish job for unknown errors
expect(o.gitLinks.auth.map(function (l) { return l.text })).toEqual(['Git settings', 'Open in Studio'])
expect(decodeURIComponent(o.gitLinks.auth[0].href)).toBe('sys_repo_config.do?sysparm_query=sys_app=app1')
expect(o.gitLinks.auth[1].href).toBe('sn_glider_app/servicenow_studio.do?table=sys_app' + AMP + 'sysId=app1')
expect(o.gitLinks.remote.map(function (l) { return l.text })).toEqual(['Open in Studio'])
expect(o.gitLinks.other.map(function (l) { return l.text })).toEqual(['Open in Studio', 'Publish job details'])
expect(o.outcome.doneWithoutRepoRecord.published).toBe(false)

// row selection and the After Clone target column
expect(o.selectable).toEqual([true, false, true, true, false])
expect(o.reasonGone).toContain('Converted to dev mode')
expect(o.reasonOther).toContain('No upgrade available')
expect(o.targetNotInRepo).toContain('Not in App Repo, cannot restore automatically')
expect(o.targetLatest).toBe('1.2.0')
expect(o.targetConvertOnly).toContain('convert only')

// status labels
expect(o.statusNone).toBe('')
expect(o.statusFailed).toContain('label-danger')
expect(o.statusFailed).toContain('x' + AMP + 'lt;y')
expect(o.statusLink).toContain('label-success')
expect(o.statusLink).toContain('href="a.do?x=1' + AMP + 'amp;y=2"')
expect(o.statusUnknown).toContain('label-default')

// URL parameters
expect(o.tabParam).toBe('save')
expect(o.noParam).toBe('')
