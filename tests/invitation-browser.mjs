// Native-shaped browser regression coverage for festival-scoped invitations. The Capacitor
// bridge and API are deterministic fixtures; no browser scenario calls a live Realm service.
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer as createNetServer } from 'node:net'
import { spawn } from 'node:child_process'
import { ACTS, DAYS, FESTIVAL, POIS, STAGES } from '../src/data.ts'
import { launch, promiseScrollIntoView } from './browser.mjs'

const listenPort = async () => {
  const server = createNetServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const { port } = server.address()
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()))
  return port
}

const webPort = await listenPort()
const WEB = `http://127.0.0.1:${webPort}`
const API = 'https://realm-invitation-fixture.test'
const PUBLIC = 'https://realm-staging.heidlhannes95.workers.dev'
const FESTIVALS = ['realm-open-air', 'moonrise-gardens']
const CODES = ['ABCD-EFGH', 'JKMN-PQRS', 'TUVW-2345', 'WXYZ-6789']
const server = spawn('npx', ['vite', '--host', '127.0.0.1', '--port', String(webPort), '--strictPort'], {
  stdio: 'ignore',
  env: { ...process.env, VITE_API_URL: API, VITE_PUBLIC_APP_URL: PUBLIC },
})
const stopServer = () => { if (!server.killed) server.kill('SIGTERM') }
process.on('exit', stopServer)
for (let i = 0; i < 100; i++) {
  try { if ((await fetch(WEB)).ok) break } catch {}
  if (i === 99) throw new Error('Vite did not start')
  await new Promise((resolve) => setTimeout(resolve, 100))
}

const browser = await launch()
const actData = ACTS.map(({ change, ...act }) => act)
const bundleFor = (slug, name, suffix) => JSON.parse(JSON.stringify({
  festival: { ...FESTIVAL, slug, name, location: `${name} grounds`, status: 'published', updatedAt: 1, modules: { crew: true, plan: true } },
  days: DAYS,
  stages: STAGES.map((stage) => ({ ...stage, name: `${stage.name} ${suffix}` })),
  acts: actData.map((act) => ({ ...act, artist: `${act.artist} ${suffix}` })),
  pois: POIS,
  legal: { imprint: null, privacy: null, minAge: 16, platform: { imprint: null, privacy: null } },
}))
const bundles = {
  [FESTIVALS[0]]: bundleFor(FESTIVALS[0], 'Realm North', 'North'),
  [FESTIVALS[1]]: bundleFor(FESTIVALS[1], 'Moonrise Gardens', 'Moonrise'),
}
const cacheKey = (slug) => `realm.bundle:${slug}`
const stateKey = (slug) => `realm.v2:${slug}`
const deferred = () => {
  let resolve
  const promise = new Promise((done) => { resolve = done })
  return { promise, resolve }
}
const seedState = (slug, overrides = {}) => ({
  guest: { id: `guest-${slug}`, nickname: `Guest ${slug}`, color: '#A58CFF', secured: null },
  phase: 'during', clockMode: 'demo', plan: [slug === FESTIVALS[0] ? '1-maduk' : '2-kairo'], attended: {}, resolved: {}, reminders: {},
  meetups: [], declined: [], votes: {}, myUpdates: [], chat: [], shareLocation: false, myPlace: null,
  stepsOptIn: false, myPins: [], dismissed: [], planNotices: [], session: null, signedOut: false, sessionRevision: '',
  crewRef: null, remote: null, remoteReports: [], reportsFetchedAt: 0, pendingJoin: null,
  outbox: slug === FESTIVALS[0] ? [{ id: 'outbox-source', kind: 'message', crewId: 'old-crew', text: 'still queued', at: 1 }] : [],
  outboxSent: [], announcements: null, timetableChanges: null, ...overrides,
})

function fixtureApi() {
  const calls = []
  const unavailableFestivals = new Set()
  const festivalGates = new Map()
  let joinGate = null
  let guestGate = null
  const joinedCodes = new Map()
  const handler = async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    const path = url.pathname
    const body = request.postDataJSON?.() ?? null
    const festival = await request.headerValue('x-festival')
    calls.push({ method: request.method(), path, festival, body, origin: url.origin })
    const send = (value, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(value) })
    if (path === '/api/festivals') return send(FESTIVALS.map((slug) => ({ slug, name: bundles[slug].festival.name, location: bundles[slug].festival.location })))
    const match = path.match(/^\/api\/festivals\/([^/]+)$/)
    if (match && unavailableFestivals.has(match[1])) return route.abort('failed')
    if (match && festivalGates.has(match[1])) {
      const gate = festivalGates.get(match[1])
      festivalGates.delete(match[1])
      gate.started.resolve()
      await gate.release.promise
      return send({ error: 'Not found' }, 404)
    }
    if (match) return bundles[match[1]] ? send(bundles[match[1]]) : send({ error: 'Not found' }, 404)
    if (path === '/api/reports' || path === '/api/announcements' || path === '/api/timetable/changes' || path === '/api/me/moderation') return send([])
    if (path === '/api/guests' && request.method() === 'POST') {
      if (guestGate) {
        const gate = guestGate
        guestGate = null
        gate.started.resolve()
        await gate.release.promise
      }
      return send({ id: 'fixture-guest', token: 'fixture-token', nickname: body?.nickname ?? null, color: body?.color ?? '#A58CFF' })
    }
    if (path === '/api/me' && request.method() === 'GET') return send({ id: 'guest-named', nickname: 'Mira', color: '#A58CFF', secured: false, crews: [], plan: [] })
    if (path === '/api/crews/join' && request.method() === 'POST') {
      if (joinGate) {
        const gate = joinGate
        joinGate = null
        gate.started.resolve()
        await gate.release.promise
      }
      joinedCodes.set(`joined-${festival}`, body?.code ?? '')
      return send({ id: `joined-${festival}`, name: `Joined ${festival}`, code: body?.code ?? '', approveJoins: false })
    }
    if (path.startsWith('/api/crews/')) {
      const id = path.slice('/api/crews/'.length)
      return send({ crew: { id, name: `Joined ${festival}`, code: joinedCodes.get(id) ?? '', approveJoins: false }, owner: 'fixture-owner', me: 'fixture-guest', serverTime: Date.now(), members: [], messages: [], meetups: [] })
    }
    return route.fulfill({ status: 204 })
  }
  return {
    calls,
    handler,
    failFestival: (slug) => unavailableFestivals.add(slug),
    allowFestival: (slug) => {
      unavailableFestivals.delete(slug)
      if (!bundles[slug]) bundles[slug] = bundleFor(slug, 'Future Lantern', 'Future')
    },
    holdFestival: (slug) => {
      const gate = { started: deferred(), release: deferred() }
      festivalGates.set(slug, gate)
      return gate
    },
    holdNextJoin: () => (joinGate = { started: deferred(), release: deferred() }),
    holdNextGuest: () => (guestGate = { started: deferred(), release: deferred() }),
  }
}

async function contextFor({ seed = {}, coldUrl = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 400, height: 860 }, locale: 'de-DE' })
  const api = fixtureApi()
  await context.route(`${API}/api/**`, api.handler)
  await context.exposeBinding('__realmNativeCall', async (_source, plugin, method, options) => {
    if (plugin === 'RealmSecureSession') {
      if (method === 'read') return { value: null }
      if (method === 'write') return
    }
    if (plugin === 'RealmAppLinks') {
      if (method === 'consumeLink') return { url: native.urls.shift() ?? null }
      if (method === 'addListener') return { callbackId: 'realm-link-listener' }
      if (method === 'removeAllListeners') return
    }
    throw new Error(`Unexpected native call ${plugin}.${method}`)
  })
  const native = { urls: coldUrl ? [coldUrl] : [], callback: null }
  await context.addInitScript(promiseScrollIntoView)
  await context.addInitScript((initialStorage) => {
    Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => sessionStorage.getItem('realm.testOffline') !== '1' })
    window.__realmSetOnline = (online) => {
      if (online) sessionStorage.removeItem('realm.testOffline')
      else sessionStorage.setItem('realm.testOffline', '1')
      window.dispatchEvent(new Event(online ? 'online' : 'offline'))
    }
    window.webkit = { messageHandlers: { bridge: {} } }
    window.Capacitor = {
      PluginHeaders: [
        { name: 'RealmSecureSession', methods: [{ name: 'read', rtype: 'promise' }, { name: 'write', rtype: 'promise' }] },
        { name: 'RealmAppLinks', methods: [{ name: 'consumeLink', rtype: 'promise' }, { name: 'removeAllListeners', rtype: 'promise' }, { name: 'addListener', rtype: 'callback' }, { name: 'removeListener', rtype: 'callback' }] },
      ],
      nativePromise: (plugin, method, options) => window.__realmNativeCall(plugin, method, options),
      nativeCallback: (plugin, method, options, callback) => {
        if (plugin === 'RealmAppLinks' && method === 'addListener') window.__realmLinkCallback = callback
        return Promise.resolve('realm-link-listener')
      },
    }
    for (const [key, value] of Object.entries(initialStorage)) localStorage.setItem(key, value)
  }, seed)
  const page = await context.newPage()
  const pageErrors = []
  const pageLogs = []
  page.on('pageerror', (error) => pageErrors.push(error.message))
  page.on('console', (message) => { if (message.type() === 'error' || message.type() === 'log') pageLogs.push(message.text()) })
  return { context, page, native, api, pageErrors, pageLogs }
}

const baseSeed = (selected = FESTIVALS[0], overrides = {}) => ({
  'realm.festival': selected,
  ...Object.fromEntries(FESTIVALS.map((slug) => [cacheKey(slug), JSON.stringify(bundles[slug])])),
  ...Object.fromEntries(FESTIVALS.map((slug) => [stateKey(slug), JSON.stringify(seedState(slug))])),
  ...overrides,
})
const openCrew = (page) => page.getByRole('navigation', { name: 'Hauptnavigation' }).getByRole('button', { name: 'Crew' }).click()
const joinCalls = (api) => api.calls.filter((call) => call.method === 'POST' && call.path === '/api/crews/join')
const emitLink = async (page, native, url) => {
  native.urls.push(url)
  await page.evaluate(() => window.__realmLinkCallback?.({}))
}
const inviteUrl = (slug, code) => `${PUBLIC}/?f=${slug}&join=${code}`

try {
  // Cold native launch resolves the tenant first and presents the invite without joining.
  {
    const { context, page, api } = await contextFor({ seed: baseSeed(), coldUrl: inviteUrl(FESTIVALS[1], CODES[0]) })
    await page.goto(WEB)
    await page.getByRole('heading', { name: 'Wo sind meine Leute?' }).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('f'), FESTIVALS[1])
    assert.equal(await page.getByRole('region', { name: 'Einladung' }).getByRole('button', { name: 'Beitreten' }).isEnabled(), true)
    assert.equal(joinCalls(api).length, 0, 'cold link must not submit a join request before the visitor taps')
    assert.equal((await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), stateKey(FESTIVALS[0]))).plan[0], '1-maduk')
    assert.equal((await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), stateKey(FESTIVALS[1]))).plan[0], '2-kairo')
    await context.close()
  }

  // A warm same-tenant event updates the invitation in place; duplicate delivery never submits it.
  {
    const { context, page, native, api } = await contextFor({ seed: baseSeed() })
    await page.goto(WEB)
    await page.getByRole('navigation', { name: 'Hauptnavigation' }).waitFor()
    await openCrew(page)
    await emitLink(page, native, inviteUrl(FESTIVALS[0], CODES[1]))
    const invitation = page.getByRole('region', { name: 'Einladung' })
    await invitation.getByText('Du wurdest in eine Crew eingeladen').waitFor()
    assert.equal(new URL(page.url()).searchParams.get('f'), null, 'warm same-tenant link should not reload or add a festival query')
    await emitLink(page, native, inviteUrl(FESTIVALS[0], CODES[1]))
    await page.waitForTimeout(100)
    assert.equal(joinCalls(api).length, 0)
    assert.equal(await invitation.getByRole('button', { name: 'Beitreten' }).isVisible(), true)
    await context.close()
  }

  // A warm cross-tenant event opens the target and saves source state, including queued work.
  {
    const source = seedState(FESTIVALS[0], { plan: ['1-maduk', '2-kairo'], outbox: [{ id: 'pending-note', kind: 'message', crewId: 'old-crew', text: 'keep me', at: 7 }] })
    const { context, page, native, api } = await contextFor({ seed: baseSeed(FESTIVALS[0], { [stateKey(FESTIVALS[0])]: JSON.stringify(source) }) })
    await page.goto(WEB)
    await page.getByRole('navigation', { name: 'Hauptnavigation' }).waitFor()
    await openCrew(page)
    await emitLink(page, native, inviteUrl(FESTIVALS[1], CODES[2]))
    // Both festivals are already seeded and both Crew pages share their heading.
    // Wait for this navigation and the new invitation, not the still-visible source page.
    await page.waitForURL(url => url.searchParams.get('f') === FESTIVALS[1])
    await page.getByRole('heading', { name: 'Wo sind meine Leute?' }).waitFor()
    await page.waitForFunction(({ key, code }) => JSON.parse(localStorage.getItem(key) ?? 'null')?.pendingJoin === code,
      { key: stateKey(FESTIVALS[1]), code: CODES[2] })
    assert.equal(new URL(page.url()).searchParams.get('f'), FESTIVALS[1])
    assert.equal(joinCalls(api).length, 0)
    const sourceSaved = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), stateKey(FESTIVALS[0]))
    assert.deepEqual(sourceSaved.plan, source.plan)
    assert.deepEqual(sourceSaved.outbox, source.outbox)
    assert.equal(sourceSaved.guest.id, source.guest.id, 'source identity state must remain scoped to its own festival')
    await context.close()
  }

  // The explicit tap is the sole join trigger. A current crew is neither left nor replaced.
  {
    const currentCrew = { id: 'crew-current', name: 'Existing Crew', code: 'LMNO-2345' }
    const state = seedState(FESTIVALS[0], { crewRef: currentCrew })
    const { context, page, native, api } = await contextFor({ seed: baseSeed(FESTIVALS[0], { [stateKey(FESTIVALS[0])]: JSON.stringify(state) }) })
    await page.goto(WEB)
    await page.getByRole('navigation', { name: 'Hauptnavigation' }).waitFor()
    await openCrew(page)
    await emitLink(page, native, inviteUrl(FESTIVALS[0], CODES[3]))
    const invitation = page.getByRole('region', { name: 'Einladung' })
    await invitation.getByText('Verlasse zuerst deine aktuelle Crew').waitFor()
    await page.waitForTimeout(150)
    assert.equal(joinCalls(api).length, 0)
    assert.equal(api.calls.some((call) => call.method === 'POST' && /\/leave$/.test(call.path)), false)
    assert.deepEqual((await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), stateKey(FESTIVALS[0]))).crewRef, currentCrew)
    await context.close()
  }

  // Untrusted origins, paths, admin paths and ambiguous duplicate parameters are ignored.
  {
    const invalid = [
      `https://evil.example/?f=${FESTIVALS[1]}&join=${CODES[0]}`,
      `${PUBLIC}/other?f=${FESTIVALS[1]}&join=${CODES[0]}`,
      `${PUBLIC}/admin?f=${FESTIVALS[1]}&join=${CODES[0]}`,
      `${PUBLIC}/?f=${FESTIVALS[1]}&f=${FESTIVALS[0]}&join=${CODES[0]}`,
    ]
    const { context, page, native, api } = await contextFor({ seed: baseSeed() })
    await page.goto(WEB)
    await page.getByRole('navigation', { name: 'Hauptnavigation' }).waitFor()
    await openCrew(page)
    for (const url of invalid) {
      await emitLink(page, native, url)
      await page.waitForTimeout(40)
    }
    assert.equal(new URL(page.url()).searchParams.get('f'), null)
    assert.equal(await page.getByRole('region', { name: 'Einladung' }).count(), 0)
    assert.equal(joinCalls(api).length, 0)
    assert.equal(api.calls.some((call) => call.festival === FESTIVALS[1]), false)
    await context.close()
  }

  // Boot failures keep accepting native links, both while the original fetch is pending and
  // after its error screen has rendered.
  {
    const { context, page, native, api } = await contextFor({ seed: baseSeed(), coldUrl: inviteUrl('missing-festival', CODES[0]) })
    const delayedFailure = api.holdFestival('missing-festival')
    await page.goto(WEB)
    await delayedFailure.started.promise
    await emitLink(page, native, inviteUrl(FESTIVALS[1], CODES[2]))
    delayedFailure.release.resolve()
    await page.getByRole('heading', { name: 'Wo sind meine Leute?' }).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('f'), FESTIVALS[1])
    assert.equal((await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), stateKey(FESTIVALS[1]))).pendingJoin, CODES[2])
    assert.equal(joinCalls(api).length, 0)
    await context.close()
  }
  {
    const { context, page, native, api } = await contextFor({ seed: baseSeed(), coldUrl: inviteUrl('missing-festival', CODES[0]) })
    await page.goto(WEB)
    await page.getByRole('alert').getByRole('heading', { name: 'Festival nicht erreichbar' }).waitFor()
    await emitLink(page, native, inviteUrl(FESTIVALS[1], CODES[3]))
    await page.getByRole('heading', { name: 'Wo sind meine Leute?' }).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('f'), FESTIVALS[1])
    assert.equal((await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), stateKey(FESTIVALS[1]))).pendingJoin, CODES[3])
    assert.equal(joinCalls(api).length, 0)
    await context.close()
  }

  // Replacing invitation A while its anonymous identity sheet is saving a nickname cancels A.
  {
    const anonymous = seedState(FESTIVALS[0], { guest: { id: 'guest-anon', nickname: null, color: '#A58CFF', secured: null } })
    const { context, page, native, api, pageErrors } = await contextFor({ seed: baseSeed(FESTIVALS[0], { [stateKey(FESTIVALS[0])]: JSON.stringify(anonymous) }) })
    const guestSave = api.holdNextGuest()
    await page.goto(WEB)
    await page.getByRole('navigation', { name: 'Hauptnavigation' }).waitFor()
    await openCrew(page)
    await emitLink(page, native, inviteUrl(FESTIVALS[0], CODES[0]))
    const invitation = page.getByRole('region', { name: 'Einladung' })
    await invitation.getByRole('button', { name: 'Beitreten' }).click()
    await page.getByRole('heading', { name: 'Wie sollen dich andere nennen?' }).waitFor()
    await page.getByPlaceholder('Spitzname').fill('Nora')
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Weiter' }).click()
    await guestSave.started.promise
    await emitLink(page, native, inviteUrl(FESTIVALS[0], CODES[1]))
    guestSave.release.resolve()
    await page.getByRole('region', { name: 'Einladung' }).getByText('Du wurdest in eine Crew eingeladen').waitFor()
    await page.waitForTimeout(350)
    assert.deepEqual(joinCalls(api).map((call) => call.body.code), [], 'superseded join must not run after identity creation resolves')
    assert.equal((await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), stateKey(FESTIVALS[0]))).pendingJoin, CODES[1])
    assert.equal(pageErrors.length, 0, pageErrors.join('\n'))
    await context.close()
  }

  // If join A is already in flight, its success cannot clear a newer B invitation or join B.
  {
    const named = seedState(FESTIVALS[0], {
      guest: { id: 'guest-named', nickname: 'Mira', color: '#A58CFF', secured: null },
      session: { id: 'guest-named', token: 'fixture-session-token' },
    })
    const { context, page, native, api } = await contextFor({ seed: baseSeed(FESTIVALS[0], { [stateKey(FESTIVALS[0])]: JSON.stringify(named) }) })
    await page.goto(WEB)
    await page.getByRole('navigation', { name: 'Hauptnavigation' }).waitFor()
    await openCrew(page)
    await emitLink(page, native, inviteUrl(FESTIVALS[0], CODES[0]))
    const joinGate = api.holdNextJoin()
    await page.getByRole('region', { name: 'Einladung' }).getByRole('button', { name: 'Beitreten' }).click()
    await joinGate.started.promise
    await emitLink(page, native, inviteUrl(FESTIVALS[0], CODES[1]))
    joinGate.release.resolve()
    await page.getByRole('region', { name: 'Einladung' }).getByText('Du wurdest in eine Crew eingeladen').waitFor()
    // B is persisted before A responds. Wait for A's acknowledged crew as well,
    // otherwise a faster browser reads crewRef while the join is still in flight.
    await page.waitForFunction(({ key, pending, joined }) => {
      const state = JSON.parse(localStorage.getItem(key) ?? 'null')
      return state?.pendingJoin === pending && state?.crewRef?.code === joined
    }, { key: stateKey(FESTIVALS[0]), pending: CODES[1], joined: CODES[0] })
    assert.equal(joinCalls(api).length, 1, 'warm B must wait for a separate consent tap')
    assert.equal(joinCalls(api)[0].body.code, CODES[0])
    assert.equal((await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), stateKey(FESTIVALS[0]))).crewRef.code, CODES[0])
    await context.close()
  }

  // Unknown uncached tenant while offline shows recovery actions. Retrying preserves the invite.
  {
    const { context, page, native, api } = await contextFor({ seed: baseSeed() })
    await page.goto(WEB)
    await page.getByRole('navigation', { name: 'Hauptnavigation' }).waitFor()
    api.failFestival('unknown-festival')
    await page.evaluate(() => window.__realmSetOnline(false))
    await openCrew(page)
    await emitLink(page, native, inviteUrl('unknown-festival', CODES[0]))
    await page.getByRole('alert').getByRole('heading', { name: 'Festival nicht erreichbar' }).waitFor()
    await page.getByRole('button', { name: 'Zurück zum letzten Festival' }).click()
    await page.getByRole('navigation', { name: 'Hauptnavigation' }).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('f'), FESTIVALS[0])
    await emitLink(page, native, inviteUrl('unknown-festival', CODES[0]))
    await page.getByRole('alert').getByRole('heading', { name: 'Festival nicht erreichbar' }).waitFor()
    api.allowFestival('unknown-festival')
    await page.evaluate(() => window.__realmSetOnline(true))
    await page.getByRole('button', { name: 'Erneut versuchen' }).click()
    await page.getByRole('heading', { name: 'Wo sind meine Leute?' }).waitFor()
    assert.equal((await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), stateKey('unknown-festival'))).pendingJoin, CODES[0], 'retry must retain the invitation for the recovered festival')
    await context.close()
  }

  // Cached tenant is usable offline, but joining stays disabled until the app observes reconnection.
  {
    const { context, page, native, api } = await contextFor({ seed: baseSeed() })
    await page.goto(WEB)
    await page.getByRole('navigation', { name: 'Hauptnavigation' }).waitFor()
    api.failFestival(FESTIVALS[1])
    await page.evaluate(() => window.__realmSetOnline(false))
    await openCrew(page)
    await emitLink(page, native, inviteUrl(FESTIVALS[1], CODES[1]))
    await page.getByRole('heading', { name: 'Wo sind meine Leute?' }).waitFor()
    const invitation = page.getByRole('region', { name: 'Einladung' })
    const join = invitation.getByRole('button', { name: 'Beitreten' })
    await join.waitFor()
    await invitation.getByText('Die Einladung bleibt gespeichert').waitFor()
    assert.equal(await join.isDisabled(), true)
    assert.equal(joinCalls(api).length, 0)
    api.allowFestival(FESTIVALS[1])
    await page.evaluate(() => window.__realmSetOnline(true))
    await page.waitForFunction(() => navigator.onLine)
    await join.click()
    await page.getByRole('heading', { name: 'Wie sollen dich andere nennen?' }).waitFor()
    await page.getByPlaceholder('Spitzname').fill('Nora')
    await page.getByRole('checkbox').check()
    await page.getByRole('button', { name: 'Weiter' }).click()
    await page.waitForFunction(() => JSON.parse(localStorage.getItem('realm.v2:moonrise-gardens') ?? 'null')?.crewRef?.id === 'joined-moonrise-gardens')
    assert.equal(joinCalls(api).length, 1)
    assert.equal(joinCalls(api)[0].body.code, CODES[1])
    await context.close()
  }

  // Website fallback accepts ?f and ?join together and leaves the festival selector in place.
  {
    const { context, page, api } = await contextFor({ seed: baseSeed() })
    await page.goto(`${WEB}/?f=${FESTIVALS[1]}&join=${CODES[2]}`)
    await page.getByRole('heading', { name: 'Wo sind meine Leute?' }).waitFor()
    await page.getByRole('navigation', { name: 'Hauptnavigation' }).waitFor()
    assert.equal(new URL(page.url()).searchParams.get('f'), FESTIVALS[1])
    const state = await page.evaluate((key) => JSON.parse(localStorage.getItem(key)), stateKey(FESTIVALS[1]))
    assert.equal(state.pendingJoin, CODES[2])
    assert.equal(joinCalls(api).length, 0)
    await context.close()
  }

  // The harness itself remains private and deterministic: no fixture secret appears in logs/storage.
  {
    const { context, page, native, api, pageErrors, pageLogs } = await contextFor({ seed: baseSeed(), coldUrl: inviteUrl(FESTIVALS[0], CODES[0]) })
    await page.goto(WEB)
    await page.getByRole('navigation', { name: 'Hauptnavigation' }).waitFor()
    const raw = await page.evaluate(() => Object.entries(localStorage).map(([key, value]) => `${key}=${value}`).join('\n'))
    assert.equal(raw.includes('fixture-token'), false)
    assert.equal(raw.includes('recovery-secret'), false)
    assert.equal([...api.calls].every((call) => call.origin === API), true, 'API traffic escaped the deterministic fixture origin')
    assert.equal(pageErrors.length, 0, pageErrors.join('\n'))
    assert.equal(pageLogs.some((line) => /fixture-token|recovery-secret/.test(line)), false)
    assert.equal(native.urls.length, 0)
    await context.close()
  }

  console.log('Invitation browser integration checks passed (native-shaped bridge; not iOS device proof)')
} finally {
  await browser.close()
  stopServer()
}
