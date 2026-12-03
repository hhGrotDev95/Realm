// Native-shaped browser coverage for reminder intent, reconciliation, and tap routing.
// The Capacitor bridge is a deterministic fixture; this does not verify iOS delivery.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:net'
import { spawn } from 'node:child_process'
import { ACTS, DAYS, FESTIVAL as BASE_FESTIVAL, POIS, STAGES } from '../src/data.ts'
import { launch, promiseScrollIntoView } from './browser.mjs'

const socket = createServer()
socket.listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const WEB = `http://127.0.0.1:${port}`
const API = 'https://realm-reminder-fixture.test'
const FESTIVAL = 'realm-open-air'
const OTHER_FESTIVAL = 'moonrise-gardens'
const bundleFor = (slug, name, suffix) => JSON.parse(JSON.stringify({
  festival: { ...BASE_FESTIVAL, slug, name, location: `${name} grounds`, status: 'published', updatedAt: 1 },
  days: DAYS, stages: STAGES.map(stage => ({ ...stage, name: `${stage.name}${suffix ? ` ${suffix}` : ''}` })),
  acts: ACTS.map(({ change, ...act }) => ({ ...act, artist: `${act.artist}${suffix ? ` ${suffix}` : ''}` })), pois: POIS,
  legal: { imprint: null, privacy: null, minAge: 16, platform: { imprint: null, privacy: null } },
}))
const bundles = {
  [FESTIVAL]: bundleFor(FESTIVAL, 'Realm Open Air', ''),
  [OTHER_FESTIVAL]: bundleFor(OTHER_FESTIVAL, 'Moonrise Gardens', 'Moonrise'),
}
const server = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', String(port), '--strictPort'], { stdio: 'ignore', env: { ...process.env, VITE_API_URL: API } })
const stopServer = () => { if (!server.killed) server.kill('SIGTERM') }
process.on('exit', stopServer)
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(WEB)).ok) break } catch {}
  if (i === 99) throw new Error('Vite did not start')
  await new Promise(resolve => setTimeout(resolve, 100))
}

const browser = await launch()
const byId = Object.fromEntries(ACTS.map(act => [act.id, act]))
const initialState = (clockMode = 'real', overrides = {}) => ({
  guest: { id: 'guest-reminder', nickname: 'Mira', color: '#A58CFF', secured: null },
  clockMode, phase: 'during', plan: [], reminders: {}, session: null, signedOut: false, outbox: [],
  ...overrides,
})

async function open({ authorization = 'notDetermined', permissionResult = 'authorized', action = null, clockMode = 'real', stateOverrides = {}, festival = FESTIVAL, navigate = true } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'de-DE', timezoneId: 'America/New_York' })
  await context.addInitScript(promiseScrollIntoView)
  await context.route(`${API}/api/**`, async route => {
    const url = new URL(route.request().url())
    const match = url.pathname.match(/^\/api\/festivals\/([^/]+)$/)
    if (url.pathname === '/api/festivals') return route.fulfill({ contentType: 'application/json', body: JSON.stringify(Object.values(bundles).map(x => ({ slug: x.festival.slug, name: x.festival.name, location: x.festival.location }))) })
    if (match) return route.fulfill({ contentType: 'application/json', body: JSON.stringify(bundles[match[1]] ?? { error: 'Not found' }), status: bundles[match[1]] ? 200 : 404 })
    if (url.pathname === '/api/announcements' || url.pathname === '/api/timetable/changes' || url.pathname === '/api/reports' || url.pathname === '/api/me/moderation') return route.fulfill({ contentType: 'application/json', body: '[]' })
    if (url.pathname === '/api/me') return route.fulfill({ contentType: 'application/json', body: JSON.stringify({ id: 'guest-reminder', nickname: 'Mira', color: '#A58CFF', secured: true, crews: [], plan: [] }) })
    return route.fulfill({ status: 204, body: '' })
  })
  await context.addInitScript(({ authorization, permissionResult, action, state, bundles }) => {
    if (sessionStorage.getItem('reminderFixtureSeeded') !== '1') {
      localStorage.setItem('realm.festival', state.festival)
      for (const [slug, bundle] of Object.entries(bundles)) localStorage.setItem(`realm.bundle:${slug}`, JSON.stringify(bundle))
      for (const slug of Object.keys(bundles)) localStorage.setItem(`realm.v2:${slug}`, JSON.stringify(state.forFestival[slug] ?? state.data))
      localStorage.setItem('realm.v2', JSON.stringify(state.data))
      sessionStorage.setItem('reminderFixtureSeeded', '1')
    }
    window.__realmReminder = {
      calls: [], listeners: {}, actions: action ? [action] : [],
      authorization, permissionResult, scheduled: [], failNextReplace: false, settingsOpened: 0,
      status(festival) {
        return { authorization: this.authorization, alerts: this.authorization === 'authorized', sounds: this.authorization === 'authorized', scheduled: this.scheduled.filter(x => !festival || x.festival === festival).map(({ actId, fireAt }) => ({ actId, fireAt })), total: this.scheduled.length, limit: 50 }
      },
      emit(event, value) { for (const callback of this.listeners[event] ?? []) callback(value) },
    }
    window.webkit = { messageHandlers: { bridge: {} } }
    const header = (name, promises, callbacks = []) => ({ name, methods: [...promises.map(name => ({ name, rtype: 'promise' })), ...callbacks.map(name => ({ name, rtype: 'callback' }))] })
    window.Capacitor = {
      PluginHeaders: [
        header('RealmSecureSession', ['read', 'write']),
        header('RealmAppLinks', ['consumeLink', 'removeAllListeners'], ['addListener', 'removeListener']),
        header('RealmReminders', ['getStatus', 'requestPermission', 'replace', 'cancel', 'openSettings', 'consumeAction', 'removeAllListeners'], ['addListener', 'removeListener']),
      ],
      nativePromise: async (plugin, method, options = {}) => {
        if (plugin === 'RealmSecureSession') return method === 'read' ? { value: null } : undefined
        if (plugin === 'RealmAppLinks') return method === 'consumeLink' ? { url: null } : undefined
        if (plugin !== 'RealmReminders') throw new Error(`Unexpected native plugin ${plugin}`)
        const fixture = window.__realmReminder
        fixture.calls.push({ method, options })
        if (method === 'getStatus') return fixture.status(options.festival)
        if (method === 'requestPermission') {
          fixture.authorization = fixture.permissionResult
          return fixture.status(options.festival)
        }
        if (method === 'replace') {
          fixture.scheduled = fixture.scheduled.filter(x => x.festival !== options.festival)
          if (fixture.failNextReplace) {
            fixture.failNextReplace = false
            const error = new Error('OS rejected notification request')
            error.code = 'OS_REJECTED'
            throw error
          }
          if (options.reminders.length && !['authorized', 'provisional', 'ephemeral'].includes(fixture.authorization)) {
            const error = new Error('Notification permission is not authorized')
            error.code = 'NOT_AUTHORIZED'
            throw error
          }
          fixture.scheduled = fixture.scheduled.filter(x => x.festival !== options.festival).concat(options.reminders.map(x => ({ ...x, festival: options.festival })))
          return fixture.status(options.festival)
        }
        if (method === 'cancel') {
          fixture.scheduled = options.festival ? fixture.scheduled.filter(x => x.festival !== options.festival) : []
          return fixture.status(options.festival)
        }
        if (method === 'openSettings') { fixture.settingsOpened++; return }
        if (method === 'consumeAction') return { action: fixture.actions.shift() ?? null }
        if (method === 'removeAllListeners') { fixture.listeners = {}; return }
        throw new Error(`Unexpected native reminder method ${method}`)
      },
      nativeCallback: (plugin, method, options, callback) => {
        if (plugin === 'RealmReminders' && method === 'addListener') {
          const event = options.eventName
          window.__realmReminder.listeners[event] ??= []
          window.__realmReminder.listeners[event].push(callback)
          return Promise.resolve(`reminder-${event}-${window.__realmReminder.listeners[event].length}`)
        }
        if (method === 'addListener') return Promise.resolve('listener')
        return Promise.resolve(undefined)
      },
    }
  }, { authorization, permissionResult, action, bundles, state: {
    festival,
    data: initialState(clockMode, stateOverrides),
    forFestival: { [festival]: initialState(clockMode, stateOverrides) },
  } })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.clock.install({ time: new Date('2027-06-01T12:00:00Z') })
  await page.goto(`${WEB}/?f=${encodeURIComponent(festival)}`)
  if (!action && navigate) {
    await page.locator('nav').getByText('Line-up', { exact: true }).click()
    await page.locator('.days .day-btn').nth(1).click()
  }
  return { context, page, errors }
}

const actCard = (page, id) => page.locator('.act-main').filter({ hasText: byId[id].artist })
async function openAct(page, id) {
  await actCard(page, id).click()
  await page.locator('.sheet').getByRole('heading', { name: byId[id].artist }).waitFor()
  return page.locator('.sheet')
}
const reminderButton = sheet => sheet.getByRole('button', { name: 'Erinnerung' })
const nativeCalls = page => page.evaluate(() => window.__realmReminder.calls)

try {
  // Permission is requested only after the visitor taps; denial keeps the reminder off.
  {
    const { context, page, errors } = await open({ permissionResult: 'denied' })
    try {
      const sheet = await openAct(page, '1-maduk')
      const section = sheet.getByTestId('native-reminder-status')
      await section.waitFor()
      assert.equal((await nativeCalls(page)).filter(call => call.method === 'requestPermission').length, 0)
      await reminderButton(sheet).click()
      await section.getByText('Mitteilungen sind ausgeschaltet. Du kannst sie in den iPhone-Einstellungen erlauben.').waitFor()
      assert.equal(await reminderButton(sheet).getAttribute('aria-pressed'), 'false')
      const calls = await nativeCalls(page)
      assert.equal(calls.filter(call => call.method === 'requestPermission').length, 1)
      assert.equal(calls.filter(call => call.method === 'replace' && call.options.reminders?.some(x => x.actId === '1-maduk')).length, 0)
      const settings = section.getByRole('button', { name: 'Mitteilungseinstellungen öffnen' })
      await settings.click()
      assert.equal(await page.evaluate(() => window.__realmReminder.settingsOpened), 1)
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  // A granted permission schedules the festival-time instant even beyond a browser timer's range.
  {
    const { context, page, errors } = await open()
    try {
      const sheet = await openAct(page, '1-maduk')
      const section = sheet.getByTestId('native-reminder-status')
      const button = reminderButton(sheet)
      await button.click()
      await section.getByText('Auf dem iPhone geplant · 15 Min. vorher', { exact: true }).waitFor()
      assert.equal(await button.getAttribute('aria-pressed'), 'true')
      const calls = await nativeCalls(page)
      const replace = calls.find(call => call.method === 'replace' && call.options.reminders?.some(x => x.actId === '1-maduk'))
      assert.ok(replace, 'an actual pending OS request must be replaced')
      const reminder = replace.options.reminders.find(x => x.actId === '1-maduk')
      assert.equal(replace.options.festival, FESTIVAL)
      assert.equal(reminder.title.length > 0, true)
      assert.equal(reminder.body.length > 0, true)
      const expected = Date.UTC(2027, 6, 16, 18, 5)
      assert.equal(reminder.fireAt, expected, 'Friday 20:20 Berlin (15 min early) resolves in UTC summer time')
      assert.ok(reminder.fireAt - Date.now() > 2 ** 31 - 1, 'native scheduling reaches beyond the browser timeout horizon')

      await button.click()
      await page.waitForFunction(() => window.__realmReminder.scheduled.length === 0)
      await page.waitForFunction(() => window.__realmReminder.calls.some(x => x.method === 'cancel' || (x.method === 'replace' && x.options.reminders?.length === 0)))
      assert.equal(await section.getByText('Auf dem iPhone geplant · 15 Min. vorher', { exact: true }).count(), 0, 'removed requests are not reported as scheduled')
      assert.equal(await button.getAttribute('aria-pressed'), 'false')
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  // Migrated saved intent remains selected without a startup prompt; permission is requested by an explicit settings CTA.
  {
    const { context, page, errors } = await open({ stateOverrides: { reminders: { '1-maduk': true } } })
    try {
      const sheet = await openAct(page, '1-maduk')
      const section = sheet.getByTestId('native-reminder-status')
      const button = reminderButton(sheet)
      await button.waitFor()
      assert.equal(await button.getAttribute('aria-pressed'), 'true', 'the preexisting reminder choice is retained')
      const allow = section.getByRole('button', { name: 'Mitteilungen erlauben' })
      await allow.waitFor()
      let calls = await nativeCalls(page)
      assert.equal(calls.filter(call => call.method === 'requestPermission').length, 0, 'startup never prompts without a tap')
      assert.ok(calls.some(call => call.method === 'replace' && call.options.reminders?.some(entry => entry.actId === '1-maduk')), 'startup reconciles the retained request and observes the OS denial')
      assert.equal(await section.getByText('Auf dem iPhone geplant · 15 Min. vorher', { exact: true }).count(), 0)
      await allow.click()
      await section.getByText('Auf dem iPhone geplant · 15 Min. vorher', { exact: true }).waitFor()
      calls = await nativeCalls(page)
      assert.equal(calls.filter(call => call.method === 'requestPermission').length, 1, 'one explicit tap makes one permission request')
      assert.equal(await button.getAttribute('aria-pressed'), 'true')
      assert.ok(await page.evaluate(() => window.__realmReminder.scheduled.some(entry => entry.actId === '1-maduk')))
      const persisted = await page.evaluate(() => JSON.parse(localStorage.getItem('realm.v2:realm-open-air')))
      assert.equal(persisted.reminders['1-maduk'], true)
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  // If that explicit permission tap is denied, keep the old intent and show settings, never a false schedule.
  {
    const { context, page, errors } = await open({ permissionResult: 'denied', stateOverrides: { reminders: { '1-maduk': true } } })
    try {
      const sheet = await openAct(page, '1-maduk')
      const section = sheet.getByTestId('native-reminder-status')
      const button = reminderButton(sheet)
      const allow = section.getByRole('button', { name: 'Mitteilungen erlauben' })
      await allow.waitFor()
      assert.equal(await button.getAttribute('aria-pressed'), 'true')
      const replaceCallsBeforeRequest = (await nativeCalls(page)).filter(call => call.method === 'replace' && call.options.reminders?.some(entry => entry.actId === '1-maduk')).length
      await allow.click()
      await section.getByText('Mitteilungen sind ausgeschaltet. Du kannst sie in den iPhone-Einstellungen erlauben.').waitFor()
      assert.equal(await button.getAttribute('aria-pressed'), 'true')
      assert.equal(await page.evaluate(() => window.__realmReminder.scheduled.length), 0)
      assert.equal(await section.getByText('Auf dem iPhone geplant · 15 Min. vorher', { exact: true }).count(), 0)
      assert.equal(await section.getByRole('button', { name: 'Mitteilungseinstellungen öffnen' }).count(), 1)
      const calls = await nativeCalls(page)
      assert.equal(calls.filter(call => call.method === 'requestPermission').length, 1)
      assert.equal(calls.filter(call => call.method === 'replace' && call.options.reminders?.some(entry => entry.actId === '1-maduk')).length, replaceCallsBeforeRequest, 'denial does not retry the unauthorized schedule')
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  // A failed native replacement keeps local intent but never claims the OS scheduled it.
  {
    const { context, page, errors } = await open({ authorization: 'authorized' })
    try {
      const sheet = await openAct(page, '1-maduk')
      await page.evaluate(() => { window.__realmReminder.failNextReplace = true })
      const button = reminderButton(sheet)
      await button.click()
      const section = sheet.getByTestId('native-reminder-status')
      await section.getByText('Erinnerungen konnten nicht aktualisiert werden. Bitte erneut versuchen.').waitFor()
      assert.equal(await button.getAttribute('aria-pressed'), 'true', 'the saved desired intent remains selected for retry')
      assert.equal(await page.evaluate(() => window.__realmReminder.scheduled.length), 0)
      assert.equal(await section.getByText('Auf dem iPhone geplant · 15 Min. vorher', { exact: true }).count(), 0)
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  // Demo mode never requests permission or arms a native notification.
  {
    const { context, page, errors } = await open({ clockMode: 'demo' })
    try {
      const sheet = await openAct(page, '1-maduk')
      await reminderButton(sheet).click()
      await sheet.getByTestId('native-reminder-status').locator('[role="status"]').filter({ hasText: 'Im Demo-Modus werden keine iPhone-Erinnerungen geplant.' }).waitFor()
      const calls = await nativeCalls(page)
      assert.equal(calls.some(call => call.method === 'requestPermission' || (call.method === 'replace' && call.options.reminders?.length)), false)
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  // Cold and warm native actions open their festival's requested act, then consume the URL marker.
  {
    const { context, page, errors } = await open({ action: { festival: FESTIVAL, actId: '1-maduk' } })
    try {
      await page.locator('.sheet').getByRole('heading', { name: byId['1-maduk'].artist }).waitFor()
      await page.waitForFunction(() => !new URL(location.href).searchParams.has('reminder'))
      const callbackAvailable = await page.waitForFunction(() => (window.__realmReminder.listeners.actionAvailable ?? []).length > 0).then(() => true)
      assert.equal(callbackAvailable, true)
      await page.evaluate(() => {
        window.__realmReminder.actions.push({ festival: 'realm-open-air', actId: '1-somna' })
        window.__realmReminder.emit('actionAvailable')
      })
      await page.locator('.sheet').getByRole('heading', { name: byId['1-somna'].artist }).waitFor()
      const calls = await nativeCalls(page)
      assert.ok(calls.filter(call => call.method === 'consumeAction').length >= 2)
      assert.ok(calls.filter(call => call.method === 'getStatus' || call.method === 'replace').every(call => call.options.festival === FESTIVAL))
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  // Cold tap can select a different cached festival before boot, then open the requested act.
  {
    const { context, page, errors } = await open({ action: { festival: OTHER_FESTIVAL, actId: '1-maduk' } })
    try {
      await page.locator('.sheet').getByRole('heading', { name: 'Maduk Moonrise' }).waitFor()
      assert.equal(new URL(page.url()).searchParams.get('f'), OTHER_FESTIVAL)
      await page.waitForFunction(() => !new URL(location.href).searchParams.has('reminder'))
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  // Warm cross-festival tap saves the current tenant's plan before carrying the reminder to its target.
  {
    const { context, page, errors } = await open({ stateOverrides: { plan: ['1-somna'] } })
    try {
      await page.getByRole('tab', { name: 'Alle', exact: true }).click()
      const sourceSheet = await openAct(page, '1-maduk')
      await sourceSheet.getByRole('button', { name: 'Zum Plan' }).click()
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('realm.v2:realm-open-air')).plan.includes('1-maduk'))
      await page.evaluate(() => {
        window.__realmReminder.actions.push({ festival: 'moonrise-gardens', actId: '1-maduk' })
        window.__realmReminder.emit('actionAvailable')
      })
      await page.locator('.sheet').getByRole('heading', { name: 'Maduk Moonrise' }).waitFor()
      assert.equal(new URL(page.url()).searchParams.get('f'), OTHER_FESTIVAL)
      await page.waitForFunction(() => !new URL(location.href).searchParams.has('reminder'))
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('realm.v2:realm-open-air')))
      assert.deepEqual(saved.plan, ['1-somna', '1-maduk'], 'source festival plan survives the native tenant switch')
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  // Logout cancels this device's scheduled requests and clears its saved local reminder choices.
  {
    const { context, page, errors } = await open({
      authorization: 'authorized',
      navigate: false,
      stateOverrides: {
        guest: { id: 'guest-reminder', nickname: 'Mira', color: '#A58CFF', secured: 'code', recoveryCode: 'ABCD-EFGH' },
        session: { id: 'guest-reminder', token: 'fixture-token' }, reminders: { '1-maduk': true },
      },
    })
    try {
      await page.getByRole('button', { name: 'Profil & Einstellungen' }).click()
      await page.getByRole('button', { name: 'Abmelden', exact: true }).click()
      await page.getByText('Sichere deinen Recovery-Code, bevor du dich abmeldest.').waitFor()
      await page.getByLabel('Ich habe meinen Recovery-Code sicher gespeichert.').check()
      await page.getByRole('button', { name: 'Abmelden', exact: true }).last().click()
      await page.getByRole('status').getByText('Abgemeldet', { exact: true }).waitFor()
      await page.waitForFunction(() => window.__realmReminder.scheduled.length === 0)
      const calls = await nativeCalls(page)
      assert.ok(calls.some(call => call.method === 'cancel' && call.options.festival === FESTIVAL))
      const state = await page.evaluate(() => JSON.parse(localStorage.getItem('realm.v2:realm-open-air')))
      assert.deepEqual(state.reminders, {})
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  console.log('✓ Native reminder browser cases: permission, long-range schedule, cancellation, failure, demo suppression, cold/warm cross-festival taps, logout')
} finally {
  await browser.close()
  stopServer()
}
