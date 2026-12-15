// Native-shaped browser coverage for reminder intent, reconciliation, and tap routing.
// The Capacitor bridge is a deterministic fixture; this does not verify iOS delivery.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir } from 'node:fs/promises'
import { createServer } from 'node:net'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { ACTS, DAYS, FESTIVAL as BASE_FESTIVAL, POIS, STAGES } from '../src/data.ts'
import { instant } from '../src/festivalTime.ts'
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
const defaultBundles = {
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
  clockMode, phase: 'during', plan: [], reminders: {}, reminderPreferences: { automatic: false, minutes: 15 }, session: null, signedOut: false, outbox: [],
  ...overrides,
})

async function open({
  authorization = 'notDetermined', permissionResult = 'authorized', action = null, clockMode = 'real', stateOverrides = {},
  festival = FESTIVAL, navigate = true, locale = 'de-DE', viewport = { width: 390, height: 844 },
  bundles = defaultBundles, now = '2027-06-01T12:00:00Z',
} = {}) {
  const context = await browser.newContext({ viewport, locale, timezoneId: 'America/New_York' })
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
      authorization, permissionResult, scheduled: [], failNextReplace: false, failNextReplaceCode: null, settingsOpened: 0,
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
        const call = { method, options }
        try {
          const persisted = JSON.parse(localStorage.getItem(`realm.v2:${options.festival ?? 'realm-open-air'}`) || 'null')
          call.persistedPlan = persisted?.plan ?? null
          call.persistedPreferences = persisted?.reminderPreferences ?? null
        } catch {}
        fixture.calls.push(call)
        if (method === 'getStatus') return fixture.status(options.festival)
        if (method === 'requestPermission') {
          fixture.authorization = fixture.permissionResult
          return fixture.status(options.festival)
        }
        if (method === 'replace') {
          fixture.scheduled = fixture.scheduled.filter(x => x.festival !== options.festival)
          if (fixture.failNextReplace || options.reminders.length > 50) {
            const code = options.reminders.length > 50 ? 'LIMIT' : (fixture.failNextReplaceCode ?? 'OS_REJECTED')
            fixture.failNextReplace = false
            const error = new Error('OS rejected notification request')
            fixture.failNextReplaceCode = null
            error.code = code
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
  await page.clock.install({ time: new Date(now) })
  await page.goto(`${WEB}/?f=${encodeURIComponent(festival)}`)
  if (!action && navigate) {
    await page.locator('nav').getByText('Line-up', { exact: true }).click()
    await page.locator('.days .day-btn').nth(1).click()
  }
  return { context, page, errors }
}

const actCard = (page, id) => page.locator('.act-main').filter({ hasText: byId[id].artist })
// A sheet's heading exists while its entry animation is still below the viewport.
// Wait for the dialog to enter the screen, then keep Playwright's ordinary actionability checks.
async function waitForSheetInViewport(page) {
  await page.waitForFunction(() => {
    const sheet = document.querySelector('.sheet')
    if (!sheet) return false
    const r = sheet.getBoundingClientRect()
    return r.width > 0 && r.height > 0 && r.top >= -1 && r.left >= -1 && r.bottom <= innerHeight + 1 && r.right <= innerWidth + 1
  })
}
async function openAct(page, id) {
  try {
    await actCard(page, id).click()
    await page.locator('.sheet').getByRole('heading', { name: byId[id].artist }).waitFor()
    await waitForSheetInViewport(page)
  } catch (error) {
    const snapshot = await page.evaluate(() => ({
      url: location.href,
      selectedDay: [...document.querySelectorAll('.days .day-btn')].find(button => button.getAttribute('aria-pressed') === 'true')?.innerText,
      visibleActs: [...document.querySelectorAll('.act-main')].slice(0, 12).map(node => node.innerText),
    }))
    throw new Error(`${error.message}\nAct-opening diagnostics (${id}): ${JSON.stringify(snapshot)}`, { cause: error })
  }
  return page.locator('.sheet')
}
async function closeAct(page, sheet) {
  await sheet.getByRole('button', { name: 'Schließen' }).click()
  await page.locator('.sheet').waitFor({ state: 'detached' })
}
const reminderButton = sheet => sheet.getByRole('button', { name: 'Erinnerung' })
const isEnglish = async page => (await page.locator('html').getAttribute('lang'))?.startsWith('en')
const reminderDialog = (page, english = false) => page.getByRole('dialog', { name: english ? 'Reminders for my plan' : 'Erinnerungen für Mein Plan' })
const nativeCalls = page => page.evaluate(() => window.__realmReminder.calls)
const expectedFireAt = (id, lead) => instant(DAYS[byId[id].day].date, byId[id].start - lead, BASE_FESTIVAL.timezone)
async function openPlanSettings(page) {
  await page.locator('.sheet').waitFor({ state: 'detached' })
  await page.locator('nav').getByText('Line-up', { exact: true }).click()
  const english = await isEnglish(page)
  await page.getByRole('button', { name: english ? 'Reminders for my plan' : 'Erinnerungen für Mein Plan' }).click()
  await reminderDialog(page, english).waitFor()
  await waitForSheetInViewport(page)
  const choice = page.getByRole('combobox', { name: english ? 'Reminder time' : 'Erinnerungszeitpunkt' })
  await choice.waitFor()
  return choice
}
async function closePlanSettings(page) {
  const english = await isEnglish(page)
  await reminderDialog(page, english).getByRole('button', { name: english ? 'Close' : 'Schließen' }).click()
  await page.locator('.sheet').waitFor({ state: 'detached' })
}
async function waitForPlanSchedule(page, ids, label = 'schedule', total = ids.length, fireAtById = {}) {
  const expected = [...ids].sort()
  try {
    await page.waitForFunction(({ festival, expectedIds, expectedTimes }) => {
      const actual = window.__realmReminder.scheduled.filter(entry => entry.festival === festival).map(entry => entry.actId).sort()
      const entries = window.__realmReminder.scheduled.filter(entry => entry.festival === festival)
      return JSON.stringify(actual) === JSON.stringify(expectedIds) && Object.entries(expectedTimes).every(([id, fireAt]) => entries.some(entry => entry.actId === id && entry.fireAt === fireAt))
    }, { festival: FESTIVAL, expectedIds: expected, expectedTimes: fireAtById })
    // The exact count is shown in the reminder dialog; other sheets cover it.
    const english = await isEnglish(page)
    const dialog = reminderDialog(page, english)
    if (await dialog.count()) {
      await dialog.getByText(english ? `Scheduled on your iPhone: ${expected.length} of ${total}` : `Auf dem iPhone geplant: ${expected.length} von ${total}`, { exact: true }).waitFor()
    }
  } catch (error) {
    const diagnostics = await page.evaluate(() => {
      const fixture = window.__realmReminder
      let state = null
      try {
        const saved = JSON.parse(localStorage.getItem('realm.v2:realm-open-air') || 'null')
        state = saved && { plan: saved.plan, reminders: saved.reminders, reminderPreferences: saved.reminderPreferences }
      } catch {}
      return {
        calls: fixture.calls.map(({ method, options }) => ({ method, festival: options.festival, reminderIds: options.reminders?.map(entry => entry.actId), fireAt: options.reminders?.map(entry => entry.fireAt) })),
        status: fixture.status('realm-open-air'), scheduled: fixture.scheduled.map(({ festival, actId, fireAt }) => ({ festival, actId, fireAt })),
        savedState: state,
      }
    })
    throw new Error(`${error.message}\nReminder status wait failed (${label}); safe fixture diagnostics: ${JSON.stringify(diagnostics)}`, { cause: error })
  }
  const scheduled = await page.evaluate(() => window.__realmReminder.scheduled.filter(entry => entry.festival === 'realm-open-air').map(({ actId, fireAt }) => ({ actId, fireAt })))
  return scheduled.sort((a, b) => a.actId.localeCompare(b.actId))
}
async function waitForReminderStatus(locator, page, label, errors = []) {
  try { await locator.waitFor() }
  catch (error) {
    let diagnostics = { fixtureUnavailable: true }
    try {
      diagnostics = await page.evaluate(() => {
        const fixture = window.__realmReminder
        let savedState = null
        try {
          const saved = JSON.parse(localStorage.getItem('realm.v2:realm-open-air') || 'null')
          savedState = saved && { clockMode: saved.clockMode, plan: saved.plan, reminders: saved.reminders, reminderPreferences: saved.reminderPreferences }
        } catch {}
        return {
          calls: fixture.calls.map(({ method, options }) => ({ method, festival: options.festival, reminderIds: options.reminders?.map(entry => entry.actId), fireAt: options.reminders?.map(entry => entry.fireAt) })),
          status: fixture.status('realm-open-air'), scheduled: fixture.scheduled.map(({ festival, actId, fireAt }) => ({ festival, actId, fireAt })),
          selected: document.querySelector('.sheet button[aria-label="Erinnerung"]')?.getAttribute('aria-pressed') ?? null,
          statusText: document.querySelector('[data-testid="native-reminder-status"]')?.textContent ?? null,
          disabled: document.querySelector('.sheet button[aria-label="Erinnerung"]')?.disabled ?? null,
          visibility: document.visibilityState,
          tapEvents: window.__reminderTapEvents ?? [],
          savedState,
        }
      })
    } catch (diagnosticError) { diagnostics = { fixtureUnavailable: true, error: String(diagnosticError) } }
    throw new Error(`${error.message}\nReminder status wait failed (${label}); safe fixture diagnostics: ${JSON.stringify({ ...diagnostics, pageErrors: errors })}`, { cause: error })
  }
}

try {
  // Permission is requested only after the visitor taps; denial keeps the reminder off.
  {
    const { context, page, errors } = await open({ permissionResult: 'denied' })
    try {
      const sheet = await openAct(page, '1-maduk')
      const section = sheet.getByTestId('native-reminder-status')
      await section.waitFor()
      assert.equal((await nativeCalls(page)).filter(call => call.method === 'requestPermission').length, 0)
      await page.evaluate(() => {
        window.__reminderTapEvents = []
        for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
          document.addEventListener(type, event => {
            const button = event.target instanceof Element ? event.target.closest('button') : null
            window.__reminderTapEvents.push({ type, trusted: event.isTrusted, label: button?.getAttribute('aria-label') ?? null, disabled: button?.disabled ?? null, pressed: button?.getAttribute('aria-pressed') ?? null })
            window.__reminderTapEvents = window.__reminderTapEvents.slice(-20)
          }, { capture: true, passive: true })
        }
      })
      await reminderButton(sheet).click()
      await waitForReminderStatus(section.getByText('Mitteilungen sind ausgeschaltet. Du kannst sie in den iPhone-Einstellungen erlauben.'), page, 'first permission denial', errors)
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
      await waitForReminderStatus(section.getByText('Auf dem iPhone geplant · 15 Min. vorher', { exact: true }), page, 'manual bell grant')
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

  // Choosing plan automation requests permission explicitly, replaces old manual choices, and schedules every current plan act.
  {
    const plan = ['1-maduk', '1-somna']
    const { context, page, errors } = await open({
      authorization: 'notDetermined', permissionResult: 'authorized',
      stateOverrides: { plan, reminders: { '1-black-meridian': true } },
    })
    try {
      const choice = await openPlanSettings(page)
      assert.equal((await nativeCalls(page)).filter(call => call.method === 'requestPermission').length, 0, 'startup does not request automatic permission')
      await choice.selectOption('15')
      const scheduled = await waitForPlanSchedule(page, plan, 'automatic permission and initial plan')
      assert.equal((await nativeCalls(page)).filter(call => call.method === 'requestPermission').length, 1, 'choosing a plan reminder setting is explicit consent')
      assert.deepEqual(scheduled, plan.map(actId => ({ actId, fireAt: expectedFireAt(actId, 15) })).sort((a, b) => a.actId.localeCompare(b.actId)))
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('realm.v2:realm-open-air')))
      assert.deepEqual(saved.reminderPreferences, { automatic: true, minutes: 15 })
      assert.deepEqual(saved.reminders, {}, 'entering automatic mode clears old manual bell choices')
      assert.deepEqual(saved.plan, plan)
      const dialog = reminderDialog(page)
      const hints = dialog.getByRole('button', { name: 'Hinweise zu Erinnerungen' })
      assert.equal(await hints.getAttribute('aria-expanded'), 'false', 'reminder explanations start collapsed')
      assert.equal(await dialog.getByText('Neue Favoriten werden automatisch berücksichtigt, entfernte Acts nicht mehr erinnert.', { exact: false }).count(), 0)
      await hints.click()
      assert.equal(await hints.getAttribute('aria-expanded'), 'true')
      await dialog.getByText('Neue Favoriten werden automatisch berücksichtigt, entfernte Acts nicht mehr erinnert.', { exact: false }).waitFor()
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  // Automatic mode follows favorites and lead-time edits; muted acts stay out while dates replan exactly.
  {
    const plan = ['1-maduk', '1-somna']
    const { context, page, errors } = await open({
      authorization: 'authorized',
      stateOverrides: { plan, reminderPreferences: { automatic: true, minutes: 15 } },
    })
    try {
      let choice = await openPlanSettings(page)
      let scheduled = await waitForPlanSchedule(page, plan, 'automatic reload state', plan.length, {
        '1-maduk': expectedFireAt('1-maduk', 15), '1-somna': expectedFireAt('1-somna', 15),
      })
      assert.deepEqual(scheduled, plan.map(actId => ({ actId, fireAt: expectedFireAt(actId, 15) })).sort((a, b) => a.actId.localeCompare(b.actId)))

      await closePlanSettings(page)
      await page.getByRole('tab', { name: 'Alle', exact: true }).click()
      const addedSheet = await openAct(page, '1-satellite-lovers')
      await addedSheet.getByRole('button', { name: 'Zum Plan' }).click()
      scheduled = await waitForPlanSchedule(page, ['1-maduk', '1-satellite-lovers', '1-somna'], 'favorite added')
      assert.ok(scheduled.some(entry => entry.actId === '1-satellite-lovers' && entry.fireAt === expectedFireAt('1-satellite-lovers', 15)))
      const added = addedSheet.getByRole('button', { name: 'In deinem Plan' })
      await added.click()
      scheduled = await waitForPlanSchedule(page, plan, 'favorite removed')
      assert.deepEqual(scheduled, plan.map(actId => ({ actId, fireAt: expectedFireAt(actId, 15) })).sort((a, b) => a.actId.localeCompare(b.actId)), 'removing a favorite cancels its automatic notification')
      await closeAct(page, addedSheet)

      const sheet = await openAct(page, '1-maduk')
      const bell = reminderButton(sheet)
      assert.equal(await bell.getAttribute('aria-pressed'), 'true')
      await bell.click()
      scheduled = await waitForPlanSchedule(page, ['1-somna'], 'plan act muted', 1, { '1-somna': expectedFireAt('1-somna', 15) })
      assert.equal(await bell.getAttribute('aria-pressed'), 'false')
      let saved = await page.evaluate(() => JSON.parse(localStorage.getItem('realm.v2:realm-open-air')))
      assert.equal(saved.reminders['1-maduk'], false, 'the per-act automatic opt-out persists')
      assert.deepEqual(scheduled, [{ actId: '1-somna', fireAt: expectedFireAt('1-somna', 15) }])

      await closeAct(page, sheet)
      choice = await openPlanSettings(page)
      await choice.selectOption('30')
      scheduled = await waitForPlanSchedule(page, ['1-somna'], '15-to-30-minute replan', 1, { '1-somna': expectedFireAt('1-somna', 30) })
      saved = await page.evaluate(() => JSON.parse(localStorage.getItem('realm.v2:realm-open-air')))
      assert.deepEqual(saved.reminderPreferences, { automatic: true, minutes: 30 })
      assert.equal(saved.reminders['1-maduk'], false, 'changing the lead keeps the mute')
      assert.deepEqual(scheduled, [{ actId: '1-somna', fireAt: expectedFireAt('1-somna', 30) }])
      if (process.env.REMINDER_SCREENSHOT) {
        await reminderDialog(page).screenshot({ path: process.env.REMINDER_SCREENSHOT, animations: 'disabled' })
      }

      // Replan the same pending act from 30 back to 15 minutes without removing it.
      await choice.selectOption('15')
      scheduled = await waitForPlanSchedule(page, ['1-somna'], '30-to-15-minute replan', 1, { '1-somna': expectedFireAt('1-somna', 15) })
      assert.deepEqual(scheduled, [{ actId: '1-somna', fireAt: expectedFireAt('1-somna', 15) }], 'changing back from 30 to 15 recalculates the same pending act')
      saved = await page.evaluate(() => JSON.parse(localStorage.getItem('realm.v2:realm-open-air')))
      assert.equal(saved.reminders['1-maduk'], false, 'changing the lead keeps the mute')

      // Turning automation off while a request is pending cancels it and clears automatic overrides.
      await choice.selectOption('off')
      await waitForPlanSchedule(page, [], 'automatic mode turned off')
      saved = await page.evaluate(() => JSON.parse(localStorage.getItem('realm.v2:realm-open-air')))
      assert.deepEqual(saved.reminderPreferences, { automatic: false, minutes: 15 })
      assert.deepEqual(saved.reminders, {}, 'turning automation off clears its opt-outs')
      assert.deepEqual(saved.plan, ['1-maduk', '1-somna'], 'turning automation off leaves the plan intact')

      // Individual bells still work in manual mode and use the selected lead time.
      await closePlanSettings(page)
      const manualPlanSheet = await openAct(page, '1-maduk')
      await reminderButton(manualPlanSheet).click()
      scheduled = await waitForPlanSchedule(page, ['1-maduk'], 'manual bell after automatic mode')
      assert.deepEqual(scheduled, [{ actId: '1-maduk', fireAt: expectedFireAt('1-maduk', 15) }])
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  // The phone is in New York. The Saturday programme in Prague continues into Sunday.
  {
    const bundles = structuredClone(defaultBundles)
    const winter = bundles[FESTIVAL]
    winter.festival.timezone = 'Europe/Prague'
    winter.days.forEach((day, i) => { day.date = `2027-01-${22 + i}` })
    const actId = '1-maduk'
    const other = '1-somna'
    const plan = [actId, other]
    const { context, page, errors } = await open({
      bundles, now: '2027-01-23T12:00:00Z', authorization: 'authorized',
      stateOverrides: { plan, reminderPreferences: { automatic: true, minutes: 30 } },
    })
    try {
      await openPlanSettings(page)
      const unchanged = { [other]: Date.parse('2027-01-23T22:00:00+01:00') }
      const original = { ...unchanged, [actId]: Date.parse('2027-01-23T19:50:00+01:00') }
      await waitForPlanSchedule(page, plan, 'original winter timetable', 2, original)

      let changes = [{ actId, start: 24 * 60 + 10, end: 25 * 60, stage: null, cancelled: false, note: null }]
      await page.route(`${API}/api/timetable/changes*`, route => route.fulfill({ json: changes }))
      // Exercise the real one-minute timetable refresh, without reloading or touching the bell.
      await page.clock.fastForward(61_000)
      await waitForPlanSchedule(page, plan, '00:10 set, reminder on the preceding evening', 2, {
        ...unchanged, [actId]: Date.parse('2027-01-23T23:40:00+01:00'),
      })
      assert.match(await page.evaluate(id => window.__realmReminder.scheduled.find(r => r.actId === id).body, actId), /00:10/)

      changes = [{ ...changes[0], cancelled: true }]
      await page.clock.fastForward(61_000)
      await waitForPlanSchedule(page, [other], 'cancelled set only', 1, unchanged)
      changes = []
      await page.clock.fastForward(61_000)
      await waitForPlanSchedule(page, plan, 'published timetable restored without duplicates', 2, original)
      assert.equal((await nativeCalls(page)).some(call => call.method === 'requestPermission'), false)
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  // Authorized automatic settings survive reload and re-arm without another permission prompt.
  {
    const plan = ['1-maduk', '1-somna']
    const { context, page, errors } = await open({
      authorization: 'authorized',
      stateOverrides: { plan, reminderPreferences: { automatic: true, minutes: 30 } },
    })
    try {
      await openPlanSettings(page)
      let scheduled = await waitForPlanSchedule(page, plan, 'saved automatic state')
      assert.deepEqual(scheduled, plan.map(actId => ({ actId, fireAt: expectedFireAt(actId, 30) })).sort((a, b) => a.actId.localeCompare(b.actId)))
      await page.reload()
      const choice = await openPlanSettings(page)
      assert.equal(await choice.inputValue(), '30')
      scheduled = await waitForPlanSchedule(page, plan, 'automatic schedule after reload')
      assert.deepEqual(scheduled, plan.map(actId => ({ actId, fireAt: expectedFireAt(actId, 30) })).sort((a, b) => a.actId.localeCompare(b.actId)))
      const calls = await nativeCalls(page)
      assert.equal(calls.filter(call => call.method === 'requestPermission').length, 0, 'reload never prompts again')
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  // A favorite is not scheduled until its new plan persists; Retry alone saves and re-arms it after storage recovers.
  {
    const plan = ['1-maduk']
    const { context, page, errors } = await open({
      authorization: 'authorized', stateOverrides: { plan, reminderPreferences: { automatic: true, minutes: 15 } },
    })
    try {
      await openPlanSettings(page)
      await waitForPlanSchedule(page, plan, 'before blocked favorite write')
      await page.evaluate(() => {
        const original = Storage.prototype.setItem
        window.__restoreReminderStorage = () => { Storage.prototype.setItem = original }
        Storage.prototype.setItem = function (key, value) {
          if (key === 'realm.v2:realm-open-air') throw new DOMException('fixture storage full', 'QuotaExceededError')
          return original.call(this, key, value)
        }
      })

      await closePlanSettings(page)
      await page.getByRole('tab', { name: 'Alle', exact: true }).click()
      const sheet = await openAct(page, '1-satellite-lovers')
      await sheet.getByRole('button', { name: 'Zum Plan' }).click()
      await closeAct(page, sheet)
      await openPlanSettings(page)
      await page.getByRole('alert').getByText('Erinnerung nicht gespeichert: Speicher des Geräts voll oder gesperrt.').waitFor()
      await waitForPlanSchedule(page, [], 'storage-blocked favorite cancels existing plan request', 2)
      const beforeRetry = await page.evaluate(() => JSON.parse(localStorage.getItem('realm.v2:realm-open-air')))
      assert.deepEqual(beforeRetry.plan, plan, 'the blocked favorite never reaches persisted intent')
      assert.equal((await nativeCalls(page)).some(call => call.method === 'replace' && call.options.reminders?.some(entry => entry.actId === '1-satellite-lovers')), false, 'unpersisted favorite is never scheduled')

      await page.evaluate(() => window.__restoreReminderStorage())
      await page.getByRole('button', { name: 'Erneut versuchen' }).click()
      const scheduled = await waitForPlanSchedule(page, ['1-maduk', '1-satellite-lovers'], 'storage retry without another plan edit')
      assert.ok(scheduled.some(entry => entry.actId === '1-satellite-lovers' && entry.fireAt === expectedFireAt('1-satellite-lovers', 15)))
      const replaceCall = (await nativeCalls(page)).find(call => call.method === 'replace' && call.options.reminders?.some(entry => entry.actId === '1-satellite-lovers'))
      assert.deepEqual(replaceCall?.persistedPlan, ['1-maduk', '1-satellite-lovers'], 'the new plan was stored before native replacement started')
      assert.deepEqual(replaceCall?.persistedPreferences, { automatic: true, minutes: 15 })
      const recovered = await page.evaluate(() => JSON.parse(localStorage.getItem('realm.v2:realm-open-air')))
      assert.deepEqual(recovered.plan, ['1-maduk', '1-satellite-lovers'])
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  // Denied permission does not persist automatic mode or claim a plan schedule.
  {
    const plan = ['1-maduk', '1-somna']
    const { context, page, errors } = await open({
      permissionResult: 'denied', stateOverrides: { plan },
    })
    try {
      const choice = await openPlanSettings(page)
      await choice.selectOption('15')
      await page.getByRole('alert').getByText('Mitteilungen sind ausgeschaltet. Du kannst sie in den iPhone-Einstellungen erlauben.').waitFor()
      await waitForPlanSchedule(page, [], 'denied plan setting')
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('realm.v2:realm-open-air')))
      assert.deepEqual(saved.reminderPreferences, { automatic: false, minutes: 15 })
      assert.deepEqual(saved.reminders, {})
      assert.equal((await nativeCalls(page)).filter(call => call.method === 'requestPermission').length, 1)
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  // A bulk automatic replacement above the app-owned cap keeps intent but reports zero scheduled.
  {
    const plan = ACTS.slice(0, 51).map(act => act.id)
    const { context, page, errors } = await open({
      authorization: 'authorized', stateOverrides: { plan },
    })
    try {
      const choice = await openPlanSettings(page)
      await choice.selectOption('15')
      await page.getByRole('alert').getByText('Auf diesem Gerät sind höchstens 50 Realm-Erinnerungen gleichzeitig möglich.').waitFor()
      await waitForPlanSchedule(page, [], 'automatic plan over native cap', plan.length)
      const calls = await nativeCalls(page)
      assert.equal(calls.filter(call => call.method === 'replace' && call.options.reminders?.length === plan.length).length, 1, 'over-limit bulk scheduling is not silently truncated or retried')
      assert.equal(await page.evaluate(() => window.__realmReminder.scheduled.length), 0)
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem('realm.v2:realm-open-air')))
      assert.equal(saved.reminderPreferences.automatic, true, 'the persisted intent remains available for a later retry')
      assert.deepEqual(saved.plan, plan)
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

  // Demo time disables automatic choices; switching to real time alone never asks permission.
  {
    const plan = ['1-maduk']
    const { context, page, errors } = await open({
      clockMode: 'demo', authorization: 'notDetermined', permissionResult: 'authorized',
      stateOverrides: { plan },
    })
    try {
      const choice = await openPlanSettings(page)
      const dialog = reminderDialog(page)
      assert.equal(await choice.locator('option[value="15"]').isDisabled(), true)
      assert.equal(await choice.locator('option[value="30"]').isDisabled(), true)
      await dialog.getByText('Demo-Uhr aktiv. Erinnerungen brauchen Echtzeit.', { exact: true }).waitFor()
      assert.equal((await nativeCalls(page)).filter(call => call.method === 'requestPermission').length, 0)
      assert.equal((await nativeCalls(page)).some(call => call.method === 'replace' && call.options.reminders?.length), false)

      await dialog.getByRole('button', { name: 'Echtzeit verwenden' }).click()
      await page.waitForFunction(() => JSON.parse(localStorage.getItem('realm.v2:realm-open-air'))?.clockMode === 'real')
      await page.waitForFunction(() => !document.querySelector('#plan-reminder-choice option[value="15"]')?.disabled)
      assert.equal(await choice.locator('option[value="15"]').isDisabled(), false)
      assert.equal(await choice.locator('option[value="30"]').isDisabled(), false)
      assert.equal((await nativeCalls(page)).filter(call => call.method === 'requestPermission').length, 0, 'switching to real time is not notification consent')
      assert.equal(await page.evaluate(() => window.__realmReminder.scheduled.length), 0)

      await choice.selectOption('15')
      const scheduled = await waitForPlanSchedule(page, plan, 'real-time opt-in from demo')
      assert.deepEqual(scheduled, [{ actId: '1-maduk', fireAt: expectedFireAt('1-maduk', 15) }])
      assert.equal((await nativeCalls(page)).filter(call => call.method === 'requestPermission').length, 1, 'selecting the reminder explicitly requests permission')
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

  // Logout cancels the automatic plan and turns automation off before local state can re-arm it.
  {
    const { context, page, errors } = await open({
      authorization: 'authorized',
      navigate: false,
      stateOverrides: {
        guest: { id: 'guest-reminder', nickname: 'Mira', color: '#A58CFF', secured: 'code', recoveryCode: 'ABCD-EFGH' },
        session: { id: 'guest-reminder', token: 'fixture-token' }, plan: ['1-maduk'],
        reminderPreferences: { automatic: true, minutes: 15 },
      },
    })
    try {
      await openPlanSettings(page)
      await waitForPlanSchedule(page, ['1-maduk'], 'automatic reminder before logout')
      await closePlanSettings(page)
      await page.getByRole('button', { name: 'Profil & Einstellungen' }).click()
      await waitForSheetInViewport(page)
      await page.getByRole('button', { name: 'Abmelden', exact: true }).click()
      await page.getByText('Sichere deinen Recovery-Code, bevor du dich abmeldest.').waitFor()
      await page.getByLabel('Ich habe meinen Recovery-Code sicher gespeichert.').check()
      await page.getByRole('button', { name: 'Abmelden', exact: true }).last().click()
      await page.getByRole('status').getByText('Abgemeldet', { exact: true }).waitFor()
      const state = await page.evaluate(() => JSON.parse(localStorage.getItem('realm.v2:realm-open-air')))
      assert.deepEqual(state.reminders, {})
      assert.equal(state.reminderPreferences.automatic, false, 'logout disables automatic scheduling before the auth pause ends')
      await openPlanSettings(page)
      await waitForPlanSchedule(page, [], 'logged-out automatic schedule settled')
      const final = await page.evaluate(() => ({
        calls: window.__realmReminder.calls.map(({ method, options }) => ({ method, festival: options.festival, reminderIds: options.reminders?.map(entry => entry.actId) })),
        scheduled: window.__realmReminder.scheduled.map(({ festival, actId, fireAt }) => ({ festival, actId, fireAt })),
      }))
      const cancelIndex = final.calls.findIndex(call => call.method === 'cancel' && call.festival === FESTIVAL)
      const afterCancel = final.calls.findIndex((call, index) => index > cancelIndex && call.method === 'replace' && call.reminderIds?.length === 0)
      assert.ok(cancelIndex >= 0)
      assert.ok(afterCancel >= 0)
      assert.deepEqual(final.scheduled, [], 'no automatic reminder remains after logout reconciliation')
      assert.equal(final.calls.slice(cancelIndex + 1).some(call => call.method === 'replace' && call.reminderIds?.length), false, 'the logged-out plan is not re-armed')
      assert.deepEqual(errors, [])
    } finally { await context.close() }
  }

  {
    const screenshots = process.env.REMINDER_SCREENSHOT_DIR
    if (screenshots) await mkdir(screenshots, { recursive: true })
    for (const locale of ['de-DE', 'en-US']) for (const width of [320, 390]) {
      const { context, page, errors } = await open({ locale, viewport: { width, height: 844 }, stateOverrides: { plan: ['1-maduk'] } })
      try {
        const english = locale.startsWith('en')
        const toolbar = page.locator('.lineup-toolbar')
        await toolbar.getByText(english ? 'My plan' : 'Mein Plan', { exact: true }).click()
        await actCard(page, '1-maduk').waitFor()
        await page.evaluate(() => document.fonts.ready.then(() => true))
        const compact = await toolbar.evaluate(bar => {
          const buttons = [...bar.querySelectorAll('button')].map(button => button.getBoundingClientRect())
          return buttons.length > 0 && buttons.every(b => b.left >= 0 && b.right <= innerWidth + 1 &&
            b.top < buttons[0].bottom && b.bottom > buttons[0].top)
        })
        assert.ok(compact, `${locale} ${width}px: all toolbar buttons fit on one row`)
        assert.equal(await page.locator('#plan-reminder-choice').count(), 0, 'no permanent settings above the plan')
        await openPlanSettings(page)
        if (screenshots) await reminderDialog(page, english).screenshot({
          path: join(screenshots, `reminders-${english ? 'en' : 'de'}-${width}.png`),
          animations: 'disabled',
        })
        await closePlanSettings(page)
        assert.deepEqual(errors, [])
      } finally { await context.close() }
    }
  }

  console.log('✓ Native reminder browser cases: permission, long-range schedule, cancellation, failure, demo suppression, cold/warm cross-festival taps, logout')
} finally {
  await browser.close()
  stopServer()
}
