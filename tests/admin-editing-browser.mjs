// Isolated organizer UI regression tests. Every API response is a fixture; no staging writes.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { spawn } from 'node:child_process'
import { ACTS, DAYS, FESTIVAL, POIS, STAGES } from '../src/data.ts'
import { launch, promiseScrollIntoView } from './browser.mjs'

const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const WEB = `http://127.0.0.1:${port}`, API = 'https://realm-admin-fixture.test'
const server = spawn(process.execPath, ['node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore', env: { ...process.env, VITE_API_URL: API } })
const stop = () => { if (!server.killed) server.kill('SIGTERM') }
process.on('exit', stop)
for (let i = 0; ; i++) {
  try { if ((await fetch(WEB)).ok) break } catch {}
  if (i > 100) throw new Error('Admin test server did not start')
  await new Promise(resolve => setTimeout(resolve, 100))
}
const browser = await launch()
const deferred = () => { let resolve; const promise = new Promise(r => { resolve = r }); return { promise, resolve } }
const errors = []
const unknown = []
const makeBundle = (slug, name) => structuredClone({ festival: { ...FESTIVAL, slug, name, status: 'published', modules: { ...FESTIVAL.modules }, updatedAt: 1 }, days: DAYS, stages: STAGES, acts: ACTS.map(({ change, ...act }) => act), pois: POIS, legal: { imprint: 'Festival Impressum', privacy: 'Festival Datenschutz', minAge: 16, platform: { imprint: 'Plattform Impressum', privacy: 'Plattform Datenschutz' } } })
async function open(map = false) {
  const context = await browser.newContext({ viewport: { width: 1200, height: 900 }, locale: 'de-DE' })
  context.setDefaultTimeout(10000)
  await context.addInitScript(promiseScrollIntoView)
  await context.addInitScript(() => sessionStorage.setItem('realm.admin', 'fixture-admin'))
  const fixture = {
    calls: [], mode: 'ok', gate: null, readinessFailed: false,
    bundles: { 'realm-open-air': makeBundle('realm-open-air', 'Realm Test Nord'), nordlicht: makeBundle('nordlicht', 'Realm Test Süd') },
    faq: [{ id: 'one', question: 'Wo ist Wasser?', answer: 'Am Eingang.', category: 'Service', keywords: '', source: '', status: 'published', sort: 0, updatedAt: 1 }, { id: 'two', question: 'Wann ist Einlass?', answer: 'Ab 16 Uhr.', category: 'Service', keywords: '', source: '', status: 'published', sort: 1, updatedAt: 1 }], changes: [], announcements: [],
  }
  fixture.tileCalls = []; fixture.tileFail = false
  fixture.satelliteCalls = []
  await context.route('https://www.google.com/maps/**', route => {
    fixture.satelliteCalls.push(route.request().url())
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Satellite fixture</title><p>Satellite fixture</p>' })
  })
  await context.route('https://tile.openstreetmap.org/**', route => {
    fixture.tileCalls.push(route.request().url())
    return fixture.tileFail ? route.abort('failed') : route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') })
  })
  fixture.orthophotoCalls = []; fixture.orthophotoFail = false
  await context.route('https://ags.cuzk.gov.cz/**', route => { fixture.orthophotoCalls.push(route.request().url()); return fixture.orthophotoFail ? route.abort('failed') : route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64') }) })
  if (map) {
    const bundle = fixture.bundles['realm-open-air']
    bundle.stages = []; bundle.acts = []; bundle.festival.siteMap = null; bundle.festival.mapPlan = null
    bundle.pois = [{ id: 'a', cat: 'info', name: 'Alpha', detail: '', important: true, x: 100, y: 200 }, { id: 'b', cat: 'info', name: 'Beta', detail: '', important: true, x: 900, y: 200 }]
  }
  await context.route(API + '/**' , async route => {
    const request = route.request(), path = new URL(request.url()).pathname, method = request.method()
    const body = request.postDataJSON() ?? null, slug = request.headers()['x-festival'] ?? 'realm-open-air'
    fixture.calls.push({ path, method, body, slug })
    const send = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) })
    if (method !== 'GET') {
      if (fixture.gate) { const gate = fixture.gate; fixture.gate = null; gate.started.resolve(); await gate.release.promise }
      if (fixture.mode === 'offline') return route.abort('failed')
      if (fixture.mode === 'expired') return send({ error: 'Sitzung abgelaufen' }, 401)
      if (fixture.mode === 'gone') return send({ error: 'Meldung nicht gefunden' }, 404)
      if (fixture.mode === 'failed') return send({ error: 'Speichern fehlgeschlagen' }, 500)
    }
    if (path === '/api/admin/me') return send({ id: 'test-admin', name: 'Testverwaltung', role: 'platform', mfa: true, personal: true, festivals: Object.keys(fixture.bundles) })
    if (path === '/api/admin/festivals') return send(Object.values(fixture.bundles).map(b => ({ slug: b.festival.slug, name: b.festival.name, status: b.festival.status })))
    if (path === '/api/admin/audit') return send([{ by: 'Testverwaltung', action: 'PUT /api/admin/festivals/realm-open-air/map', status: 200, at: 1796250000000 }, { by: 'Testverwaltung', action: 'POST /api/admin/festivals/realm-open-air/import', status: 200, at: 1796240000000 }])
    if (/\/readiness$/.test(path)) return fixture.readinessFailed ? send({ error: 'Nicht erreichbar' }, 503) : send({ checks: [{ id: 'medical', kind: 'data', ok: false, text: 'Sanität auf der Karte prüfen' }, { id: 'preview', kind: 'confirm', ok: false, text: 'Besucher-Vorschau wurde angesehen' }] })
    const bundle = path.match(/^\/api\/festivals\/([^/]+)$/)
    if (bundle) return send(fixture.bundles[bundle[1]])
    if (path.endsWith('/sessions') || path.endsWith('/accounts') || path.endsWith('/reports') || path.endsWith('/snapshots')) return send([])
    if (path.endsWith('/analytics')) return send({ minGroup: 3, acts: [] })
    if (path === '/api/timetable/changes') return send(fixture.changes)
    if (path === '/api/announcements') return send(fixture.announcements)
    if (path === '/api/admin/announcements') { fixture.announcements.push({ ...body, id: 'announcement', ageMin: 0, validMin: null }); return send(fixture.announcements.at(-1)) }
    if (path.endsWith('/theme')) { fixture.bundles[slug].festival.theme = body; return send(body) }
    if (path.endsWith('/modules')) { fixture.bundles[slug].festival.modules = body; return send(body) }
    if (path === '/api/admin/platform/legal') { for (const b of Object.values(fixture.bundles)) b.legal.platform = body; return send(body) }
    if (path.endsWith('/legal')) { Object.assign(fixture.bundles[slug].legal, body); return send(body) }
    if (path.endsWith('/faq') && method === 'GET') return send(fixture.faq)
    if (path.includes('/faq/') && method === 'PUT') { fixture.faq = fixture.faq.map(f => f.id === body.id ? body : f); return send(body) }
    if (path.endsWith('/map')) { const b = fixture.bundles[slug]; b.festival.mapPlan = body.mapPlan; if (body.siteMap !== undefined) b.festival.siteMap = body.siteMap; b.pois = [...body.pois, ...b.pois.filter(p => p.cat === 'stage')]; return send({ stages: body.stages.length, pois: body.pois.length }) }
    if (path.endsWith('/import')) return send({ dryRun: body.dryRun, mode: body.mode, written: !body.dryRun, summary: { rows: body.rows.length, created: 1, updated: 0, unchanged: 0, removed: 0, stagesCreated: 0 }, errors: [], warnings: [] })
    if (path.startsWith('/api/admin/timetable/')) { const actId = path.split('/').pop(); fixture.changes = [{ ...body, actId, start: body.start ?? null, end: body.end ?? null, stage: body.stage ?? null }]; return send(fixture.changes[0]) }
    unknown.push(`${method} ${path}`)
    return send({ error: 'Unexpected fixture request' }, 404)
  })
  const page = await context.newPage()
  page.on('pageerror', e => errors.push(e.message))
  await page.goto(WEB + '/#admin')
  await page.getByRole('heading', { name: 'Übersicht · Realm Test Nord' }).waitFor()
  return { page, context, fixture }
}
const tab = (page, name) => page.getByRole('tab', { name, exact: true }).click()
async function decision(page, action, accept) {
  const next = page.waitForEvent('dialog', { timeout: 10000 }).then(async dialog => {
    const message = dialog.message()
    if (accept) await dialog.accept(); else await dialog.dismiss()
    assert.match(message, /Ungespeicherte Änderungen/)
  })
  await Promise.all([action(), next])
}
const hasUnloadWarning = page => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))
const step = async (label, run, map = false) => {
  if (process.env.ADMIN_CASE && !label.includes(process.env.ADMIN_CASE)) return
  console.log('→', label)
  const env = await open(map)
  try { await run(env); console.log('✓', label) } catch (error) { console.error(error); throw error } finally { await env.context.close() }
}
try {
  await step('overview has real checks, partial-error recovery and mobile layout', async ({ page, fixture }) => {
    await page.getByText('Sanität auf der Karte prüfen').waitFor()
    await page.getByText('Karte gespeichert', { exact: true }).waitFor()
    await page.getByText('Timetable-Import geprüft oder durchgeführt', { exact: true }).waitFor()
    fixture.readinessFailed = true
    await tab(page, 'Meldungen'); await tab(page, 'Übersicht')
    await page.getByRole('alert').getByText(/Prüfstand ist unvollständig/).waitFor()
    assert.equal(await page.getByText(/technischen Datenprüfungen sind erfüllt/).count(), 0)
    fixture.readinessFailed = false
    await page.getByRole('button', { name: 'Erneut laden' }).click()
    await page.getByText('Sanität auf der Karte prüfen').waitFor()
    await page.setViewportSize({ width: 320, height: 740 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' })
    const violations = await page.evaluate(async () => (await axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => ({ id: v.id, nodes: v.nodes.map(n => n.target) })))
    assert.deepEqual(violations, [])
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/admin-overview-mobile.png`, fullPage: true })
  })
  await step('unsaved announcement: cancel/confirm navigation and unload protection', async ({ page }) => {
    await tab(page, 'Meldungen')
    await page.getByLabel('Titel', { exact: true }).fill('Nicht verlieren')
    assert.equal(await hasUnloadWarning(page), true)
    await decision(page, () => tab(page, 'Branding'), false)
    assert.equal(await page.getByLabel('Titel', { exact: true }).inputValue(), 'Nicht verlieren')
    await decision(page, () => tab(page, 'Branding'), true)
    await page.getByRole('heading', { name: 'Branding', exact: true }).waitFor()
    assert.equal(await hasUnloadWarning(page), false)
  })
  await step('festival selection preserves draft on cancel and drops it only after confirmation', async ({ page }) => {
    await tab(page, 'Bühnen')
    await page.getByLabel('Name Bühne 1').fill('Meine neue Bühne')
    await decision(page, () => page.getByRole('combobox', { name: /^Festival/ }).selectOption('nordlicht'), false)
    assert.equal(await page.getByRole('combobox', { name: /^Festival/ }).inputValue(), 'realm-open-air')
    assert.equal(await page.getByLabel('Name Bühne 1').inputValue(), 'Meine neue Bühne')
    await decision(page, () => page.getByRole('combobox', { name: /^Festival/ }).selectOption('nordlicht'), true)
    await page.waitForURL(/f=nordlicht/)
    assert.equal(await hasUnloadWarning(page), false)
  })
  await step('pending save prevents typing, navigation and duplicate requests', async ({ page, fixture }) => {
    await tab(page, 'Branding')
    await page.getByLabel('Farbe als Hex-Wert').fill('#4fd1c5')
    const gate = { started: deferred(), release: deferred() }; fixture.gate = gate
    await page.getByRole('button', { name: 'Branding speichern' }).click()
    await gate.started.promise
    assert.equal(await page.getByLabel('Farbe als Hex-Wert').isDisabled(), true)
    assert.equal(await page.getByRole('tab', { name: 'Übersicht', exact: true }).isDisabled(), true)
    assert.equal(await hasUnloadWarning(page), true)
    gate.release.resolve()
    await page.getByText('Branding gespeichert – die App zeigt es beim nächsten Öffnen').waitFor()
    assert.equal(fixture.calls.filter(c => c.method === 'PUT' && c.path.endsWith('/theme')).length, 1)
    assert.equal(await hasUnloadWarning(page), false)
    await tab(page, 'Übersicht')
  })
  await step('failed and offline saves preserve a draft and allow retry', async ({ page, fixture }) => {
    await tab(page, 'Meldungen')
    const title = page.getByLabel('Titel', { exact: true })
    await title.fill('Entwurf bleibt erhalten')
    for (const mode of ['failed', 'offline']) {
      fixture.mode = mode
      await page.getByRole('button', { name: 'Veröffentlichen', exact: true }).click()
      await page.getByText(mode === 'failed' ? 'Speichern fehlgeschlagen' : 'Keine Verbindung zum Server', { exact: true }).waitFor()
      assert.equal(await title.inputValue(), 'Entwurf bleibt erhalten')
      assert.equal(await hasUnloadWarning(page), true)
    }
    fixture.mode = 'ok'
    await page.getByRole('button', { name: 'Veröffentlichen', exact: true }).click()
    await page.getByText('Meldung veröffentlicht', { exact: true }).waitFor()
    assert.equal(await title.inputValue(), '')
    assert.equal(await hasUnloadWarning(page), false)
  })
  await step('expired session and changing FAQ records retain unsaved input', async ({ page, fixture }) => {
    await tab(page, 'FAQ')
    await page.getByRole('button', { name: /Wo ist Wasser/ }).click()
    assert.equal(await hasUnloadWarning(page), false)
    await page.getByRole('textbox', { name: 'Antwort', exact: true }).fill('Neue Antwort im Entwurf')
    fixture.mode = 'expired'
    await page.getByRole('button', { name: 'Speichern', exact: true }).click()
    await page.getByText('Sitzung abgelaufen', { exact: true }).waitFor()
    assert.equal(await page.getByRole('textbox', { name: 'Antwort', exact: true }).inputValue(), 'Neue Antwort im Entwurf')
    assert.equal(await hasUnloadWarning(page), true)
    await decision(page, () => page.getByRole('button', { name: /Wann ist Einlass/ }).click(), false)
    assert.equal(await page.getByRole('textbox', { name: 'Antwort', exact: true }).inputValue(), 'Neue Antwort im Entwurf')
    await decision(page, () => page.getByRole('button', { name: 'Abmelden', exact: true }).click(), false)
    assert.equal(await page.getByRole('textbox', { name: 'Antwort', exact: true }).inputValue(), 'Neue Antwort im Entwurf')
  })
  await step('a deleted announcement keeps the edited text available for copying', async ({ page, fixture }) => {
    fixture.announcements.push({ id: 'old', title: 'Aktive Meldung', body: 'Vorher', severity: 'info', ageMin: 0, validMin: null })
    await tab(page, 'Meldungen')
    await page.getByRole('button', { name: '„Aktive Meldung“ bearbeiten', exact: true }).click()
    await page.getByLabel('Titel', { exact: true }).fill('Meine überarbeitete Meldung')
    fixture.mode = 'gone'
    await page.getByRole('button', { name: 'Änderungen speichern', exact: true }).click()
    await page.getByText(/Deine Eingaben bleiben zum Kopieren erhalten/).waitFor()
    assert.equal(await page.getByLabel('Titel', { exact: true }).inputValue(), 'Meine überarbeitete Meldung')
    assert.equal(await hasUnloadWarning(page), true)
  })
  await step('saving festival legal text does not discard the separate platform draft', async ({ page, fixture }) => {
    await tab(page, 'Recht')
    await page.getByRole('textbox', { name: 'Impressum der Plattform', exact: true }).fill('Plattform ENTWURF')
    await page.getByRole('textbox', { name: 'Impressum', exact: true }).fill('Festival NEU')
    await page.getByRole('button', { name: 'Speichern', exact: true }).click()
    await page.getByText('Rechtstexte gespeichert', { exact: true }).waitFor()
    assert.equal(await page.getByRole('textbox', { name: 'Impressum der Plattform', exact: true }).inputValue(), 'Plattform ENTWURF')
    assert.equal(fixture.bundles['realm-open-air'].legal.platform.imprint, 'Plattform Impressum')
    assert.equal(await hasUnloadWarning(page), true)
    await page.getByRole('button', { name: 'Plattform-Texte speichern', exact: true }).click()
    await page.getByText('Plattform-Texte gespeichert', { exact: true }).waitFor()
    assert.equal(await hasUnloadWarning(page), false)
  })
  await step('changing the selected act and leaving an import requires consent', async ({ page }) => {
    await tab(page, 'Live-Änderungen')
    await page.locator('.list-item').filter({ hasText: ACTS[0].artist }).first().click()
    await page.getByLabel('Hinweis für Besucher (optional)').fill('Wichtiger Entwurf')
    await decision(page, () => page.locator('.list-item').filter({ hasText: ACTS[1].artist }).first().click(), false)
    assert.equal(await page.getByLabel('Hinweis für Besucher (optional)').inputValue(), 'Wichtiger Entwurf')
    await decision(page, () => tab(page, 'Import'), true)
    await page.getByLabel('Timetable als CSV einfügen').fill('Act;Bühne;Tag;Beginn\nTest;Main;1;20:00')
    await decision(page, () => tab(page, 'Übersicht'), false)
    assert.match(await page.getByLabel('Timetable als CSV einfügen').inputValue(), /Test;Main/)
  })
  await step('import review locks its inputs and changed text invalidates the previous review', async ({ page, fixture }) => {
    await tab(page, 'Import')
    const csv = page.getByLabel('Timetable als CSV einfügen')
    await csv.fill('Act;Bühne;Tag;Beginn;Ende\nTest;Main;1;20:00;21:00')
    const gate = { started: deferred(), release: deferred() }; fixture.gate = gate
    await page.getByRole('button', { name: 'Eingefügten Text prüfen', exact: true }).click()
    await gate.started.promise
    assert.equal(await csv.isDisabled(), true)
    assert.equal(await page.getByRole('radio', { name: 'Ersetzen', exact: true }).isDisabled(), true)
    gate.release.resolve()
    await page.locator('.import-summary').waitFor()
    assert.equal(await page.getByRole('button', { name: /– importieren/ }).isEnabled(), true)
    await csv.fill('Act;Bühne;Tag;Beginn;Ende\nAnderer Act;Main;1;21:00;22:00')
    assert.equal(await page.locator('.import-summary').count(), 0)
    assert.equal(await page.getByRole('button', { name: /– importieren/ }).count(), 0)
    assert.ok(fixture.calls.filter(c => c.path.endsWith('/import')).every(c => c.body.dryRun))
  })
  await step('map: location, drawing, safe detour, icons, failed save and durable review', async ({ page, fixture }) => {
    await tab(page, 'Karte')
    assert.equal(fixture.tileCalls.length, 0)
    assert.equal(await page.getByRole('button', { name: 'OpenStreetMap laden', exact: true }).isDisabled(), true)
    assert.equal(await page.getByRole('button', { name: 'Satellit bei Google Maps', exact: true }).isDisabled(), true)
    await page.getByLabel('Koordinaten oder Kartenlink').fill('https://www.google.com/maps/@50.1,14.4,16z')
    await page.getByRole('button', { name: 'Koordinaten auslesen' }).click()
    assert.equal(await page.getByLabel('Breitengrad', { exact: true }).inputValue(), '50.1')
    await page.getByRole('button', { name: 'Standort übernehmen' }).click()
    await page.getByRole('link', { name: 'OpenStreetMap', exact: true }).waitFor()
    await page.waitForFunction(() => document.querySelectorAll('[data-testid="map-tiles"] image').length > 0)
    assert.ok(fixture.tileCalls.length > 0 && fixture.tileCalls.length < 50)
    const satellite = page.getByRole('link', { name: 'Satellit bei Google Maps (neuer Tab)', exact: true })
    const originalLink = new URL(await satellite.getAttribute('href'))
    assert.equal(originalLink.origin, 'https://www.google.com')
    assert.equal(originalLink.searchParams.get('basemap'), 'satellite')
    assert.equal(originalLink.searchParams.get('map_action'), 'map')
    const center = originalLink.searchParams.get('center').split(',').map(Number)
    assert.ok(Math.abs(center[0] - 50.1) < 1e-8 && Math.abs(center[1] - 14.4) < 1e-8)
    await page.getByRole('button', { name: 'Karte vergrößern', exact: true }).click()
    await page.getByRole('button', { name: 'Nach rechts', exact: true }).click()
    const movedLink = new URL(await satellite.getAttribute('href'))
    assert.ok(Number(movedLink.searchParams.get('zoom')) > Number(originalLink.searchParams.get('zoom')))
    assert.ok(Number(movedLink.searchParams.get('center').split(',')[1]) > center[1])
    await page.getByRole('button', { name: 'Ganzes Gelände', exact: true }).click()
    assert.equal(await satellite.getAttribute('href'), originalLink.href)
    assert.equal(fixture.satelliteCalls.length, 0, 'No Google request before an explicit click')
    const at = async (x, y) => {
      const canvas = page.getByLabel('Karte bearbeiten', { exact: true }); await canvas.scrollIntoViewIfNeeded()
      const screen = await canvas.evaluate((svg, { x, y }) => { const p = new DOMPoint(x, y).matrixTransform(svg.getScreenCTM()); return { x: p.x, y: p.y } }, { x, y })
      await page.mouse.click(screen.x, screen.y)
    }
    await page.getByRole('button', { name: 'Gelände umranden', exact: true }).click()
    for (const [x, y] of [[10, 10], [990, 10], [990, 930], [10, 930]]) await at(x, y)
    assert.equal(await page.getByRole('button', { name: /^Geländeecke \d/ }).count(), 4)
    await page.getByRole('button', { name: 'Wand / Sperre zeichnen', exact: true }).click()
    await at(500, 20); await at(500, 600)
    await page.getByRole('button', { name: 'Wegpunkte verbinden', exact: true }).click()
    for (const [x, y] of [[150, 200], [150, 700], [850, 700], [850, 200]]) await at(x, y)
    assert.equal(await page.getByRole('button', { name: /^Wegpunkt w/ }).count(), 4)
    const choose = async name => page.locator('.map-place-list').getByRole('button', { name: new RegExp(name) }).click()
    await choose('Alpha'); await page.getByLabel('Zugang über Wegpunkt').selectOption('w1')
    await page.getByLabel('Symbol').selectOption('coffee')
    await choose('Beta'); await page.getByLabel('Zugang über Wegpunkt').selectOption('w4')
    await page.getByLabel('Startort').selectOption('a'); await page.getByLabel('Zielort').selectOption('b')
    await page.getByText('Testweg: 1800 m · ungefähr 26 Min.', { exact: true }).waitFor()
    assert.equal(await page.getByTestId('route-preview').count(), 1)
    const reviewed = page.getByLabel('Gelände, Zugänge und offene Wege vor Ort oder anhand eines freigegebenen Plans geprüft.')
    await reviewed.check()
    fixture.mode = 'failed'
    await page.getByRole('button', { name: 'Karte speichern', exact: true }).click()
    await page.getByText('Speichern fehlgeschlagen', { exact: true }).waitFor()
    assert.equal(await reviewed.isChecked(), true)
    assert.equal(await hasUnloadWarning(page), true)
    fixture.mode = 'ok'
    await page.getByRole('button', { name: 'Karte speichern', exact: true }).click()
    await page.getByText('Karte gespeichert', { exact: true }).waitFor()
    assert.equal(await hasUnloadWarning(page), false)
    const stored = fixture.bundles['realm-open-air'].festival.mapPlan
    assert.equal(stored.verified, true); assert.equal(stored.nodes.length, 4); assert.equal(stored.boundary.length, 4)
    assert.equal(stored.styles.a.icon, 'coffee'); assert.equal(stored.barriers.length, 1)
    const callsBefore = fixture.calls.filter(c => c.method !== 'GET').length
    const popupPromise = page.waitForEvent('popup')
    await satellite.click()
    const popup = await popupPromise
    await popup.waitForLoadState()
    assert.equal(await popup.evaluate(() => window.opener), null)
    assert.equal(new URL(popup.url()).searchParams.get('basemap'), 'satellite')
    await popup.close()
    assert.equal(fixture.satelliteCalls.length, 1)
    assert.equal(fixture.calls.filter(c => c.method !== 'GET').length, callsBefore)
    assert.equal(await hasUnloadWarning(page), false)
    assert.equal(await reviewed.isChecked(), true)
    await tab(page, 'Übersicht'); await tab(page, 'Karte')
    assert.equal(await reviewed.isChecked(), true)
    await page.getByRole('button', { name: 'Wegpunkt w2 – mit Pfeiltasten verschieben', exact: true }).locator('circle').last().click()
    await page.getByRole('button', { name: 'w2 nach w3: Weg sperren', exact: true }).click()
    assert.equal(await reviewed.isChecked(), false)
    await page.getByLabel('Startort').selectOption('a'); await page.getByLabel('Zielort').selectOption('b')
    await page.getByText('Kein durchgängiger geprüfter Weg zwischen diesen Orten.', { exact: true }).waitFor()
    assert.equal(await page.getByTestId('route-preview').count(), 0)
    await page.getByRole('button', { name: 'Rückgängig', exact: true }).click()
    await page.getByText('Testweg: 1800 m · ungefähr 26 Min.', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Wiederholen', exact: true }).click()
    assert.equal(await page.getByTestId('route-preview').count(), 0)
    await page.getByRole('button', { name: 'Rückgängig', exact: true }).click()
    await page.getByRole('button', { name: 'Wegpunkte verbinden', exact: true }).click()
    await page.getByRole('button', { name: 'Wegpunkt w1 – mit Pfeiltasten verschieben', exact: true }).locator('circle').last().click()
    await page.getByRole('button', { name: 'Wegpunkt w4 – mit Pfeiltasten verschieben', exact: true }).locator('circle').last().click()
    await page.getByText('Eine offene Wegverbindung verlässt das Gelände oder berührt eine Wand/Sperre.', { exact: true }).waitFor()
    assert.equal(await reviewed.isDisabled(), true)
    assert.equal(await page.getByTestId('route-preview').count(), 0)
    await page.getByRole('button', { name: 'Rückgängig', exact: true }).click()
    await page.getByText('Testweg: 1800 m · ungefähr 26 Min.', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Auswählen / Verschieben', exact: true }).click()
    await page.setViewportSize({ width: 320, height: 740 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await page.evaluate(() => window.scrollTo(0, 0))
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/admin-map-mobile.png`, fullPage: true })
    await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' })
    const violations = await page.evaluate(async () => (await axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => ({ id: v.id, nodes: v.nodes.map(n => ({ target: n.target, summary: n.failureSummary })) })))
    assert.deepEqual(violations, [])
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/admin-map-mobile.png`, fullPage: true })
    await page.setViewportSize({ width: 1400, height: 1100 })
    await page.getByLabel('Karte bearbeiten', { exact: true }).scrollIntoViewIfNeeded()
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/admin-map-desktop.png` })
  }, true)
  await step('map: offline basemap fallback, numeric/keyboard editing and location undo', async ({ page, fixture }) => {
    await tab(page, 'Karte'); fixture.tileFail = true
    await page.getByLabel('Breitengrad', { exact: true }).fill('50.1'); await page.getByLabel('Längengrad', { exact: true }).fill('14.4')
    await page.getByRole('button', { name: 'Standort übernehmen' }).click()
    await page.getByText('Kartenunterlage nicht erreichbar. Eingezeichnete Orte und Wege bleiben sichtbar.', { exact: true }).waitFor()
    await page.getByRole('button', { name: 'Rückgängig', exact: true }).click()
    assert.equal(await page.getByLabel('Breitengrad', { exact: true }).inputValue(), '')
    await page.getByRole('button', { name: 'Wiederholen', exact: true }).click()
    assert.equal(await page.getByLabel('Breitengrad', { exact: true }).inputValue(), '50.1')
    await page.getByRole('button', { name: 'Alpha – mit Pfeiltasten verschieben', exact: true }).press('Shift+ArrowRight')
    assert.equal(await page.getByLabel('Position X', { exact: true }).inputValue(), '125')
    await page.getByLabel('Position X', { exact: true }).fill('130')
    await page.getByRole('button', { name: 'Karte speichern', exact: true }).click()
    await page.getByText('Karte gespeichert', { exact: true }).waitFor()
    assert.equal(fixture.bundles['realm-open-air'].pois[0].x, 130)
    assert.equal(fixture.bundles['realm-open-air'].festival.mapPlan.verified, false)
  }, true)
  await step('map design: orthophoto, vector areas, layers, 3D and saved visitor plan', async ({ page, fixture }) => {
    await tab(page, 'Karte')
    assert.equal(fixture.orthophotoCalls.length, 0)
    await page.getByLabel('Breitengrad', { exact: true }).fill('50.55'); await page.getByLabel('Längengrad', { exact: true }).fill('13.65')
    await page.getByRole('button', { name: 'Standort übernehmen' }).click()
    await page.getByRole('button', { name: 'Luftbild ČR laden', exact: true }).click()
    await page.waitForFunction(() => document.querySelector('[data-testid="reference-image"]'))
    await page.getByRole('link', { name: 'ČÚZK · Ortofoto ČR', exact: true }).waitFor()
    assert.ok(fixture.orthophotoCalls.length > 0)
    await page.getByRole('button', { name: 'Fläche zeichnen', exact: true }).click()
    await page.getByLabel('Karte bearbeiten', { exact: true }).scrollIntoViewIfNeeded()
    const canvas = await page.getByLabel('Karte bearbeiten', { exact: true }).boundingBox()
    await page.mouse.click(canvas.x + canvas.width * .3, canvas.y + canvas.height * .3)
    await page.mouse.click(canvas.x + canvas.width * .5, canvas.y + canvas.height * .3)
    assert.equal(await page.getByRole('button', { name: 'Karte speichern', exact: true }).isDisabled(), true, 'unfinished shape cannot be lost on save')
    await page.mouse.click(canvas.x + canvas.width * .4, canvas.y + canvas.height * .5)
    await page.getByRole('button', { name: 'Fläche abschließen', exact: true }).click()
    assert.equal(await page.getByRole('button', { name: /^Flächenecke \d/ }).count(), 3)
    await page.getByRole('button', { name: 'Fläche löschen', exact: true }).click()
    await page.getByLabel('Neue Fläche', { exact: true }).selectOption('building')
    await page.getByRole('button', { name: 'Rechteck setzen', exact: true }).click()
    await page.getByLabel('Flächenname', { exact: true }).fill('Testhalle')
    await page.getByLabel('Flächenfarbe', { exact: true }).fill('#ff4757')
    await page.getByLabel('Höhe (m)', { exact: true }).fill('12')
    assert.equal(await page.getByLabel('Fläche für Wege sperren', { exact: true }).isChecked(), true)
    await page.getByLabel('Textwinkel (°)', { exact: true }).fill('-25')
    await page.getByRole('button', { name: 'Flächenecke 1 – mit Pfeiltasten verschieben', exact: true }).press('ArrowLeft')
    await page.getByRole('button', { name: 'Ecke danach einfügen', exact: true }).click()
    assert.equal(await page.getByRole('button', { name: /^Flächenecke \d/ }).count(), 5)
    await page.getByRole('button', { name: 'Flächenecke entfernen', exact: true }).click()
    assert.equal(await page.getByRole('button', { name: /^Flächenecke \d/ }).count(), 4)
    await page.getByRole('button', { name: 'Fläche duplizieren', exact: true }).click()
    await page.getByLabel('Flächenname', { exact: true }).fill('Camping Test')
    await page.getByLabel('Höhe (m)', { exact: true }).fill('0')
    await page.getByLabel('Fläche für Wege sperren', { exact: true }).uncheck()
    await page.getByLabel('Flächenfarbe', { exact: true }).fill('#84cc16')
    await page.getByRole('button', { name: 'Ganze Fläche – mit Pfeiltasten verschieben', exact: true }).press('Shift+ArrowDown')
    await page.getByRole('button', { name: 'Eine Ebene zurück', exact: true }).click()
    const layerOrder = await page.locator('.map-area-list .grow').allTextContents()
    assert.deepEqual(layerOrder, ['Testhalle', 'Camping Test'])
    await page.getByRole('button', { name: 'Fläche löschen', exact: true }).click()
    await page.getByRole('button', { name: 'Rückgängig', exact: true }).click()
    assert.equal(await page.locator('.map-area-list .list-item').count(), 2)
    await page.getByLabel('Flächen anzeigen', { exact: true }).uncheck()
    assert.equal(await page.getByTestId('design-areas').count(), 0)
    await page.getByLabel('Flächen anzeigen', { exact: true }).check()
    await page.getByRole('button', { name: '3D-Vorschau', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: '3D-Vorschau', exact: true })
    await dialog.waitFor()
    assert.equal(await dialog.getByTestId('reference-image').count(), 0)
    assert.deepEqual(await dialog.locator('[data-area-height]').evaluateAll(nodes => nodes.map(n => Number(n.getAttribute('data-area-height')))), [0, 12], 'flat ground stays below buildings')
    await dialog.getByRole('slider', { name: 'Drehung', exact: true }).fill('40')
    assert.deepEqual(await dialog.locator('[data-area-height]').evaluateAll(nodes => nodes.map(n => Number(n.getAttribute('data-area-height')))), [0, 12], 'rotation does not cover buildings with ground')
    await page.setViewportSize({ width: 320, height: 740 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' })
    assert.deepEqual(await page.evaluate(async () => (await axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), [])
    await page.setViewportSize({ width: 1200, height: 900 })
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/admin-design-3d.png` })
    await page.keyboard.press('Escape')
    assert.equal(await page.getByRole('dialog').count(), 0)
    fixture.mode = 'failed'
    await page.getByRole('button', { name: 'Karte speichern', exact: true }).click()
    await page.getByText('Speichern fehlgeschlagen', { exact: true }).waitFor()
    assert.equal(await page.locator('.map-area-list .list-item').count(), 2)
    fixture.mode = 'ok'
    await page.getByRole('button', { name: 'Karte speichern', exact: true }).click()
    await page.getByText('Karte gespeichert', { exact: true }).waitFor()
    const stored = fixture.bundles['realm-open-air'].festival.mapPlan
    assert.equal(stored.design.source, 'cuzk'); assert.equal(stored.design.areas.length, 2)
    assert.equal(JSON.stringify(stored).includes('WMSServer'), false, 'working imagery is not stored in the plan')
    await tab(page, 'Übersicht'); await tab(page, 'Karte')
    assert.equal(await page.locator('.map-area-list .list-item').count(), 2)
    assert.equal(await page.getByTestId('reference-image').count(), 0, 'reference does not auto-load')
    await page.setViewportSize({ width: 320, height: 740 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' })
    assert.deepEqual(await page.evaluate(async () => (await axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), [])
    await page.setViewportSize({ width: 1400, height: 1100 })
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/admin-design-editor.png`, fullPage: true })
    if (process.env.DESIGN_DEMO) {
      const area = (id, name, kind, color, height, points) => ({ id, name, kind, color, height, points: points.map(([x, y]) => ({ x, y })), blocked: ['building', 'water'].includes(kind), label: { x: points.reduce((n, p) => n + p[0], 0) / points.length, y: id === 'mainstage' ? 385 : points.reduce((n, p) => n + p[1], 0) / points.length }, labelSize: kind === 'stage' ? 26 : 20, labelAngle: 0 })
      fixture.bundles['realm-open-air'].festival.mapPlan.design.areas = [
        area('site', 'FESTIVAL PARK', 'zone', '#293445', 0, [[90,250],[910,250],[950,800],[100,850]]),
        area('lake', 'SEE', 'water', '#075985', 0, [[80,50],[800,50],[930,140],[760,220],[140,210]]),
        area('camp', 'CAMPING', 'camping', '#84cc16', 0, [[100,280],[350,280],[350,470],[90,470]]),
        area('chill', 'CHILL VILLAGE', 'green', '#166534', 0, [[100,500],[350,500],[350,780],[120,800]]),
        area('mainstage', 'MAIN STAGE', 'stage', '#ff4757', 18, [[480,300],[526,300],[526,342],[664,342],[664,300],[710,300],[710,420],[480,420]]),
        area('tent', 'BASS TENT', 'building', '#8b5cf6', 12, [[767,490],[893,490],[920,570],[893,650],[767,650],[740,570]]),
        area('foodzone', 'FOOD COURT', 'food', '#f97316', 4, [[470,650],[670,650],[670,760],[470,760]]),
      ]
      fixture.bundles['realm-open-air'].festival.mapPlan.boundary = [{ x: 80, y: 240 }, { x: 920, y: 240 }, { x: 970, y: 830 }, { x: 80, y: 870 }]
      await page.reload(); await page.getByRole('heading', { name: 'Übersicht · Realm Test Nord' }).waitFor(); await tab(page, 'Karte')
      await page.getByRole('button', { name: '3D-Vorschau', exact: true }).click()
      await page.getByRole('dialog').getByRole('slider', { name: 'Zoom', exact: true }).fill('1.2')
      if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/admin-design-demo.png` })
      await page.keyboard.press('Escape')
    }
    fixture.orthophotoFail = true
    await page.getByRole('button', { name: 'Karte vergrößern', exact: true }).click()
    await page.getByRole('button', { name: 'Luftbild ČR laden', exact: true }).click()
    await page.getByText('Luftbild nicht erreichbar. Deine Flächen und Wege bleiben erhalten.', { exact: true }).waitFor()
    assert.equal(await page.locator('.map-area-list .list-item').count(), process.env.DESIGN_DEMO ? 7 : 2)
  }, true)
  await step('stage templates: resize, rotate, persist and keep 3D optional', async ({ page, fixture }) => {
    await tab(page, 'Karte')
    assert.equal(await page.getByRole('dialog').count(), 0)
    await page.getByLabel('Breitengrad', { exact: true }).fill('50.55'); await page.getByLabel('Längengrad', { exact: true }).fill('13.65')
    await page.getByRole('button', { name: 'Standort übernehmen' }).click()
    assert.equal(await page.locator('.stage-template').count(), 6)
    await page.getByRole('button', { name: 'Stage mit Türmen einsetzen', exact: true }).click()
    assert.equal(await page.getByRole('dialog').count(), 0, 'adding a template does not enable 3D')
    assert.equal(await page.getByRole('button', { name: /^Flächenecke \d/ }).count(), 8)
    assert.equal(await page.getByLabel('Fläche für Wege sperren', { exact: true }).isChecked(), true)
    await page.getByLabel('Flächenbreite (m)', { exact: true }).fill('60')
    assert.equal(Number(await page.getByLabel('Flächentiefe (m)', { exact: true }).inputValue()), 40)
    await page.getByLabel('Proportionen beibehalten', { exact: true }).uncheck()
    await page.getByLabel('Flächentiefe (m)', { exact: true }).fill('30')
    const handle = page.getByRole('button', { name: 'Fläche skalieren – mit Pfeiltasten verschieben', exact: true })
    await handle.scrollIntoViewIfNeeded()
    const box = await handle.boundingBox()
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down()
    await page.mouse.move(box.x + box.width / 2 + 20, box.y + box.height / 2 + 10, { steps: 4 }); await page.mouse.up()
    assert.ok(Number(await page.getByLabel('Flächenbreite (m)', { exact: true }).inputValue()) > 60)
    await page.getByRole('button', { name: 'Rückgängig', exact: true }).click()
    await page.locator('.map-area-list .list-item').first().click()
    assert.equal(Number(await page.getByLabel('Flächenbreite (m)', { exact: true }).inputValue()), 60)
    assert.equal(Number(await page.getByLabel('Flächentiefe (m)', { exact: true }).inputValue()), 30)
    await page.getByLabel('Flächendrehung (°)', { exact: true }).fill('45')
    assert.equal(Number(await page.getByLabel('Flächenbreite (m)', { exact: true }).inputValue()), 60)
    assert.equal(Number(await page.getByLabel('Flächentiefe (m)', { exact: true }).inputValue()), 30)
    await page.getByRole('button', { name: 'Karte speichern', exact: true }).click()
    await page.getByText('Karte gespeichert', { exact: true }).waitFor()
    const area = fixture.bundles['realm-open-air'].festival.mapPlan.design.areas[0]
    assert.equal(area.rotation, 45); assert.equal(area.points.length, 8)
    await page.reload(); await page.getByRole('heading', { name: 'Übersicht · Realm Test Nord' }).waitFor(); await tab(page, 'Karte')
    assert.equal(await page.getByRole('dialog').count(), 0)
    await page.locator('.map-area-list .list-item').first().click()
    assert.equal(Number(await page.getByLabel('Flächendrehung (°)', { exact: true }).inputValue()), 45)
    await page.getByRole('button', { name: '3D-Vorschau', exact: true }).click()
    await page.getByRole('dialog', { name: '3D-Vorschau' }).waitFor(); await page.keyboard.press('Escape')
    assert.equal(await page.getByRole('dialog').count(), 0)
    await page.setViewportSize({ width: 320, height: 740 })
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    await page.addScriptTag({ path: 'node_modules/axe-core/axe.min.js' })
    assert.deepEqual(await page.evaluate(async () => (await axe.run()).violations.filter(v => ['serious', 'critical'].includes(v.impact)).map(v => v.id)), [])
  }, true)
  assert.deepEqual(errors, [], 'Browser errors')
  assert.deepEqual(unknown, [], 'Unmocked API calls')
  console.log('Admin editing browser checks passed')
} finally { await browser.close(); stop() }
