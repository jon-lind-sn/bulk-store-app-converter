// Replaces the Before Clone list with three made up apps and their save status, so the search box, chips,
// banner, selection and buttons are tested without any server call. The page's real status checks are stopped first.
// No action button is clicked, so nothing is published, converted or saved.
await sn_atf.navigate('/bulk_convert_store_app_confirm.do?sysparm_tab=save')
await screen.findByRole('heading', { name: 'Bulk App Clone Assistant', timeout: 20000 })

async function poll(fn, what) {
    for (var i = 0; i < 240; i++) {
        if (await sn_atf.evaluate(fn)) { return }
        await sn_atf.delay(500)
    }
    throw new Error('Timed out waiting for ' + what)
}

await poll(function () { return BAC.loaded.save === true }, 'the app list to load')
await sn_atf.evaluate(function () { BAC.busy = true })
await poll(function () { return BAC.loader === false }, 'the save status checks to stop')

await sn_atf.evaluate(function () {
    BAC.busy = false
    BAC.apps.save = [
        { sys_id: 'atf_a', name: 'Alpha App', scope: 'x_demo_alpha', version: '1.0.0', isConverted: false },
        { sys_id: 'atf_b', name: 'Beta App', scope: 'x_demo_beta', version: '2.1.0', isConverted: false },
        { sys_id: 'atf_c', name: 'Gamma Tool', scope: 'x_demo_gamma', version: '1.0.0', isConverted: false }
    ]
    BAC.saveState = {
        atf_a: { ok: true, saveStatus: 'saved', repoVersion: '1.0.0', nextVersion: '', lastPublished: '2026-01-05 10:00:00', lastChanged: '2026-01-01 10:00:00' },
        atf_b: { ok: true, saveStatus: 'changed', repoVersion: '2.1.0', nextVersion: '2.2.0', lastPublished: '2026-01-02 10:00:00', lastChanged: '2026-01-04 10:00:00' },
        atf_c: { ok: true, saveStatus: 'unpublished_version', currentVersion: '1.0.0', nextVersion: '1.1.0' }
    }
    BAC.status.save = {}
    BAC.checked.save = {}
    BAC.touched.save = false
    BAC.filters.save = { q: '', needs: false, statuses: {}, failed: false }
    BAC.loaded.save = true
    applyDefaultSaveSelection()
})

const paneSave = await screen.findBySelector('#pane-save')
const save = within(paneSave)
const search = await save.getByPlaceholderText('Search apps')

function names() {
    return screen.queryAllBySelector('#tbl-save tbody tr strong').map(function (el) { return el.textContent })
}
const text = function (sel) { return screen.queryAllBySelector(sel)[0].textContent.replace(/\s+/g, ' ').trim() }

// All three rows show, with their versions and save status
await waitFor(() => expect(names()).toEqual(['Alpha App', 'Beta App', 'Gamma Tool']))
expect(screen.queryAllBySelector('#legend-save .label').length).toBe(5)
expect(text('#legend-save')).toContain("can't tell when it was published")
expect(text('#installed-save-atf_b')).toBe('2.1.0')
expect(screen.queryAllBySelector('#tbl-save th').map(function (el) { return el.textContent })).not.toContain('Published Version')
expect(text('#target-save-atf_a')).toBe('1.0.0')
expect(text('#target-save-atf_b')).toMatch(/^2\.1\.0\s*\S\s*2\.2\.0$/)
expect(text('#save-atf_a')).toContain('Published')
expect(text('#save-atf_a')).toContain('Published 2026-01-05.')
expect(text('#save-atf_b')).toContain('Changed')
expect(text('#save-atf_b')).toContain('Changed 2026-01-04, published 2026-01-02.')
expect(text('#save-atf_b')).toContain('Recent changes')
expect(text('#save-atf_c')).toContain('Unpublished')
expect(text('#save-atf_c')).toContain('Version 1.0.0 is not in the App Repo.')
expect(text('#save-atf_c')).not.toContain('Recent changes')

// Search matches name, scope and version, ignoring case
await user.type(search, 'BETA')
await waitFor(() => expect(names()).toEqual(['Beta App']))
await user.clear(search)
await user.type(search, 'x_demo_g')
await waitFor(() => expect(names()).toEqual(['Gamma Tool']))
await user.clear(search)
await user.type(search, '2.1.0')
await waitFor(() => expect(names()).toEqual(['Beta App']))
await user.clear(search)
await user.type(search, 'zzz')
await waitFor(() => expect(text('#table-save .bac-empty')).toBe('No apps to show.'))
await user.clear(search)
await waitFor(() => expect(names().length).toBe(3))

// Default selection is every app at risk: not Alpha, which is published
await waitFor(() => expect(text('#count-save')).toBe('2 selected'))
const publish = await save.getByRole('button', { name: 'Publish', exact: true })
const toStore = await save.getByRole('button', { name: 'Convert to Store', exact: true })
expect(publish).toBeEnabled()
// Neither selected app is saved in the App Repo, so Convert to Store stays off
expect(toStore).toBeDisabled()

// "Needs publishing" hides the published app
await user.click(await screen.findBySelector('input[data-chip="needs"]'))
await waitFor(() => expect(names()).toEqual(['Beta App', 'Gamma Tool']))
expect(text('#chipcount-needs')).toBe('(2)')

// A status chip narrows further, and the banner counts what the filters hide
await user.click(await screen.findBySelector('input[data-status="unpublished_version"]'))
await waitFor(() => expect(names()).toEqual(['Gamma Tool']))
expect(text('#chipcount-unpublished_version')).toBe('(1)')
expect(text('#banner-save')).toContain('2 apps may have work that has not been saved yet')
expect(text('#banner-save')).toContain('(1 hidden by filters)')

// Clear the filters
await user.click(await screen.findBySelector('input[data-chip="needs"]'))
await user.click(await screen.findBySelector('input[data-status="unpublished_version"]'))
await waitFor(() => expect(names().length).toBe(3))

// Checking the published app turns Convert to Store on, because it is saved in the App Repo
await user.click(await screen.findBySelector('input.bac-check[data-id="atf_a"]'))
await waitFor(() => expect(text('#count-save')).toBe('3 selected'))
await waitFor(() => expect(toStore).toBeEnabled())

// The header box checks every visible app, then unchecks them on the second click
await user.click(await screen.findBySelector('input.bac-all'))
await waitFor(() => expect(text('#count-save')).toBe('3 selected'))
await waitFor(() => expect(screen.queryAllBySelector('input.bac-all')[0]).toBeChecked())
await user.click(await screen.findBySelector('input.bac-all'))
await waitFor(() => expect(text('#count-save')).toBe('0 selected'))
await waitFor(() => expect(publish).toBeDisabled())
expect(publish).toHaveAttribute('title', 'Check at least one app.')
expect(toStore).toBeDisabled()

// A publish whose App Repo upload fails assumes nothing: no version bump and no saved status, and the row links to the job.
// A job that failed only at the git push after its App Repo upload finished is a success: Published, with a short git warning
// and links. The platform calls are stubbed, so nothing is published.
const pub = JSON.parse(await sn_atf.evaluate(function () {
    var saved = { GlideAjax: window.GlideAjax, pollTracker: pollTracker, readChildTrackers: readChildTrackers, callConsole: callConsole }
    var children = []
    window.GlideAjax = function () { this.addParam = function () {}; this.getXMLAnswer = function (cb) { cb('0123456789abcdef0123456789abcdef') } }
    pollTracker = function (id, onComplete, onFailed) { onFailed({ state: '3', message: 'This operation failed', result: JSON.stringify({ 'error.message': 'Repository authentication failed', 'error.code': '1001' }) }) }
    readChildTrackers = function (id, done) { done(children) }
    callConsole = function (name, params, cb) { cb() }
    var out = {}
    try {
        var run = { published: 0, failed: 0, publishedIds: [] }
        startPublish('atf_b', { appName: 'Beta App', currentVersion: '2.1.0', nextVersion: '2.2.0' }, run, function () {})
        out.failed = { run: run, hasState: !!BAC.saveState.atf_b, version: findApp('save', 'atf_b').version, status: BAC.status.save.atf_b }
        children = [{ state: '2', message: 'Success!', result: JSON.stringify({ appName: 'REPOAPP0000000001' }) }]
        var run2 = { published: 0, failed: 0, publishedIds: [] }
        startPublish('atf_c', { appName: 'Gamma Tool', currentVersion: '1.0.0', nextVersion: '1.1.0' }, run2, function () {})
        out.later = { run: run2, state: BAC.saveState.atf_c && BAC.saveState.atf_c.saveStatus, version: findApp('save', 'atf_c').version, status: BAC.status.save.atf_c, cell: document.getElementById('save-atf_c').textContent.replace(/\s+/g, ' ').trim() }
    } finally {
        window.GlideAjax = saved.GlideAjax
        pollTracker = saved.pollTracker
        readChildTrackers = saved.readChildTrackers
        callConsole = saved.callConsole
    }
    return JSON.stringify(out)
}))
expect(pub.failed.run).toEqual({ published: 0, failed: 1, publishedIds: [] })
expect(pub.failed.hasState).toBe(false)
expect(pub.failed.version).toBe('2.1.0')
expect(pub.failed.status.label).toBe('Failed')
expect(pub.failed.status.note).toContain('Version before the publish: 2.1.0. Attempted version: 2.2.0.')
expect(pub.failed.status.note).toContain('The platform said: Repository authentication failed')
expect(pub.failed.status.linkText).toBe('Publish job details')
expect(decodeURIComponent(pub.failed.status.href)).toContain('sys_execution_tracker_list.do?sysparm_query=sys_id=0123456789abcdef0123456789abcdef^ORparent=0123456789abcdef0123456789abcdef')
expect(pub.later.run).toEqual({ published: 1, failed: 0, publishedIds: ['atf_c'] })
expect(pub.later.state).toBe('saved')
expect(pub.later.version).toBe('1.1.0')
expect(pub.later.status.label).toBe('Published')
expect(pub.later.status.note).toBe('Publish succeeded, Git push failed.')
expect(pub.later.status.links.map(function (l) { return l.text })).toEqual(['Repository settings', 'Open in Studio'])
expect(pub.later.cell).toBe('Published Publish succeeded, Git push failed. Repository settings · Open in Studio')
