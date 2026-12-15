// Integration tests: run against `wrangler dev --local` with a fresh local D1.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { rmSync } from 'node:fs'
import { createHash, createHmac } from 'node:crypto'

const PORT = 8799
const BASE = `http://127.0.0.1:${PORT}`
const persist = '.wrangler/test-state'
rmSync(persist, { recursive: true, force: true })

const run = (args) =>
  new Promise((res, rej) => {
    const p = spawn('npx', ['wrangler', ...args], { stdio: 'ignore' })
    p.on('exit', (code) => (code === 0 ? res() : rej(new Error('wrangler ' + args.join(' ') + ' failed'))))
  })
await run(['d1', 'migrations', 'apply', 'realm', '--local', '--persist-to', persist])
// a draft and an archived festival to test visibility and write protection
await run([
  'd1', 'execute', 'realm', '--local', '--persist-to', persist, '--command',
  "INSERT INTO festivals (id, slug, name, status, created_at, updated_at) VALUES ('fdraft', 'geheim', 'Geheimfestival', 'draft', 0, 0), ('farch', 'vorbei', 'Vorbei Fest', 'archived', 0, 0)",
])
const server = spawn('npx', ['wrangler', 'dev', '--local', '--port', String(PORT), '--persist-to', persist, '--var', 'ADMIN_TOKEN:test-admin-token', '--var', 'ALLOWED_ORIGINS:https://realm.app,capacitor://localhost', '--var', 'APP_LINKS_APP_ID:WWD3BX28GT.app.realm.festival', '--test-scheduled'], { stdio: process.env.REALM_TEST_LOG ? 'inherit' : 'ignore', detached: true })

for (let i = 0; ; i++) {
  try {
    if ((await fetch(BASE + '/api/health')).ok) break
  } catch {}
  if (i > 150) throw new Error('worker did not start')
  await new Promise((r) => setTimeout(r, 200))
}

async function api(method, path, token, body, festival = 'realm-open-air', origin) {
  const res = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(festival ? { 'X-Festival': festival } : {}), ...(token ? { Authorization: 'Bearer ' + token } : {}), ...(origin ? { Origin: origin } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  const text = await res.text()
  return { status: res.status, data: text ? JSON.parse(text) : null, headers: res.headers }
}

/** join by code and have the crew owner approve the request (new crews ask before anyone joins) */
async function joinApproved(owner, joiner, crew, festival) {
  const j = await api('POST', '/api/crews/join', joiner.token, { code: crew.code }, festival)
  if (j.data?.pending) await api('POST', `/api/crews/${crew.id}/members/${joiner.id}/approve`, owner.token, undefined, festival)
  return j
}

/** guests for the later tests come from their own address, so the per-IP signup limit does not get in the way */
let ipN = 0
async function newGuest(nickname) {
  const res = await fetch(BASE + '/api/guests', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': `10.0.0.${++ipN}` }, body: JSON.stringify({ nickname }) })
  return res.json()
}

/** publish with every confirmation of the go-live checklist (audit D10) */
const publish = (slug) => api('PATCH', `/api/admin/festivals/${slug}`, 'test-admin-token', { status: 'published', confirm: ['terrain', 'warnings', 'modules', 'moderation', 'preview'] }, null)

const mapVersion = async (slug, token = 'test-admin-token') => (await api('GET', `/api/festivals/${slug}?editor=map`, token, undefined, null)).data.festival.mapRevision
let passed = 0
const test = async (name, fn) => {
  await fn()
  passed++
  console.log('✓', name)
}

try {
  await test('serves public AASA JSON with invite-only app link scope', async () => {
    const get = await fetch(BASE + '/.well-known/apple-app-site-association')
    assert.equal(get.status, 200)
    assert.match(get.headers.get('content-type') ?? '', /^application\/json/)
    assert.equal(get.headers.get('location'), null)
    assert.match(get.headers.get('cache-control') ?? '', /public/)
    const body = await get.text()
    assert.deepEqual(JSON.parse(body), {
      applinks: {
        details: [{
          appIDs: ['WWD3BX28GT.app.realm.festival'],
          components: [
            { '#': '?*', exclude: true },
            { '/': '/', '?': { f: '??*', join: '????-????' } },
          ],
        }],
      },
    })
    const head = await fetch(BASE + '/.well-known/apple-app-site-association', { method: 'HEAD' })
    assert.equal(head.status, 200)
    assert.equal(await head.text(), '')
    // The local HTTP runtime may stream GET without Content-Length; HEAD describes its body.
    assert.equal(head.headers.get('content-length'), String(Buffer.byteLength(body)))
  })

  let lea, ben, crew

  await test('legal texts (Welle 7): platform and festival, in the festival document; going live needs them', async () => {
    const A = 'test-admin-token'
    assert.deepEqual((await api('GET', '/api/legal', null, undefined, null)).data, { imprint: null, privacy: null })
    const doc = (await api('GET', '/api/festivals/nordlicht', null, undefined, null)).data
    assert.deepEqual(doc.legal, { imprint: null, privacy: null, minAge: 16, platform: { imprint: null, privacy: null } })
    // going live without any legal notice is refused (D10 checklist)
    const ready = (await api('GET', '/api/admin/festivals/nordlicht/readiness', A, undefined, null)).data.checks
    assert.deepEqual(ready.filter((x) => ['imprint', 'privacy'].includes(x.id)).map((x) => x.ok), [false, false])
    assert.equal((await api('PUT', '/api/admin/platform/legal', A, { imprint: 'Realm GmbH (Platzhalter)', privacy: 'Plattform-Datenschutz (Platzhalter)' }, null)).status, 200)
    assert.equal((await api('PUT', '/api/admin/festivals/nordlicht/legal', A, { privacy: 'Datenschutz Nordlicht', minAge: 18 }, null)).data.minAge, 18)
    assert.equal((await api('PUT', '/api/admin/festivals/nordlicht/legal', A, { minAge: 40 }, null)).status, 400)
    const d2 = (await api('GET', '/api/festivals/nordlicht', null, undefined, null)).data.legal
    assert.deepEqual(d2, { imprint: null, privacy: 'Datenschutz Nordlicht', minAge: 18, platform: { imprint: 'Realm GmbH (Platzhalter)', privacy: 'Plattform-Datenschutz (Platzhalter)' } })
    const r2 = (await api('GET', '/api/admin/festivals/nordlicht/readiness', A, undefined, null)).data.checks
    assert.ok(r2.filter((x) => ['imprint', 'privacy'].includes(x.id)).every((x) => x.ok))
    await api('PUT', '/api/admin/festivals/nordlicht/legal', A, { privacy: null, minAge: 16 }, null)
  })

  await test('creates guests; nickname is optional', async () => {
    const a = await api('POST', '/api/guests', null, { nickname: 'Lea', color: '#FF8A65' })
    assert.equal(a.status, 201)
    assert.match(a.data.token, /^[\w-]{40,}$/)
    lea = a.data
    const b = await api('POST', '/api/guests', null, {})
    assert.equal(b.data.nickname, null)
    ben = b.data
  })

  await test('rejects missing or wrong tokens', async () => {
    assert.equal((await api('GET', '/api/me')).status, 401)
    assert.equal((await api('GET', '/api/me', 'nope')).status, 401)
  })

  await test('social actions require a name', async () => {
    const r = await api('POST', '/api/crews', ben.token, { name: 'X' })
    assert.equal(r.status, 403)
    const p = await api('PATCH', '/api/me', ben.token, { nickname: 'Ben' })
    assert.equal(p.data.nickname, 'Ben')
  })

  await test('validates input', async () => {
    assert.equal((await api('PATCH', '/api/me', lea.token, { color: 'red' })).status, 400)
    assert.equal((await api('POST', '/api/crews', lea.token, { name: 'x'.repeat(41) })).status, 400)
    assert.equal((await api('PUT', '/api/me/plan', lea.token, { acts: 'nope' })).status, 400)
  })

  await test('creates a crew and joins it by code (case/format-insensitive)', async () => {
    const c = await api('POST', '/api/crews', lea.token, { name: 'Zeltplatz 14' })
    assert.equal(c.status, 201)
    crew = c.data
    const j = await api('POST', '/api/crews/join', ben.token, { code: crew.code.toLowerCase().replace('-', ' ') })
    assert.equal(j.status, 200)
    assert.equal(j.data.id, crew.id)
    // new crews ask the owner first; until then the joiner sees nothing but the name
    assert.equal(j.data.pending, true)
    assert.equal(j.data.code, '')
    assert.deepEqual((await api('GET', `/api/crews/${crew.id}`, ben.token)).data, { pending: true, crew: { id: crew.id, name: 'Zeltplatz 14', code: '' } })
    assert.equal((await api('POST', `/api/crews/${crew.id}/messages`, ben.token, { text: 'Hallo?' })).status, 403)
    assert.equal((await api('POST', `/api/crews/${crew.id}/members/${ben.id}/approve`, ben.token)).status, 403)
    assert.equal((await api('POST', `/api/crews/${crew.id}/members/${ben.id}/approve`, lea.token)).status, 204)
    assert.equal((await api('GET', `/api/crews/${crew.id}`, ben.token)).data.crew.code, crew.code)
    assert.equal((await api('POST', '/api/crews/join', ben.token, { code: 'ZZZZ-ZZZZ' })).status, 404)
  })

  await test('non-members cannot read a crew', async () => {
    const outsider = (await api('POST', '/api/guests', null, { nickname: 'Eve' })).data
    assert.equal((await api('GET', `/api/crews/${crew.id}`, outsider.token)).status, 404)
  })

  await test('plans are shared within the crew', async () => {
    await api('PUT', '/api/me/plan', lea.token, { acts: ['1-maduk', '1-arcturus', '1-maduk'] })
    await api('PUT', '/api/me/plan', ben.token, { acts: ['1-maduk'] })
    const s = (await api('GET', `/api/crews/${crew.id}`, ben.token)).data
    const l = s.members.find((m) => m.id === lea.id)
    assert.deepEqual(l.plan.sort(), ['1-arcturus', '1-maduk'])
  })

  await test('location is hidden unless shared', async () => {
    await api('PUT', `/api/crews/${crew.id}/location`, lea.token, { share: false, location: 'generator' })
    let s = (await api('GET', `/api/crews/${crew.id}`, ben.token)).data
    assert.equal(s.members.find((m) => m.id === lea.id).location, null)
    await api('PUT', `/api/crews/${crew.id}/location`, lea.token, { share: true, location: 'generator' })
    s = (await api('GET', `/api/crews/${crew.id}`, ben.token)).data
    assert.equal(s.members.find((m) => m.id === lea.id).location, 'generator')
    assert.equal((await api('PUT', `/api/crews/${crew.id}/location`, lea.token, { share: true, location: 'mars' })).status, 400)
  })

  await test('chat messages and incremental polling', async () => {
    const m1 = await api('POST', `/api/crews/${crew.id}/messages`, lea.token, { text: 'Wer kommt zu Maduk?' })
    assert.equal(m1.status, 201)
    await new Promise((r) => setTimeout(r, 5))
    await api('POST', `/api/crews/${crew.id}/messages`, ben.token, { text: 'Ich!' })
    const all = (await api('GET', `/api/crews/${crew.id}`, lea.token)).data.messages
    assert.equal(all.length, 2)
    const fresh = (await api('GET', `/api/crews/${crew.id}?since=${m1.data.at}`, lea.token)).data.messages
    assert.deepEqual(
      fresh.map((m) => m.text),
      ['Ich!'],
    )
  })

  await test('client ids make retries idempotent', async () => {
    const id = 'm_retry0000001'
    const a = await api('POST', `/api/crews/${crew.id}/messages`, ben.token, { id, text: 'Doppelt?' })
    const b = await api('POST', `/api/crews/${crew.id}/messages`, ben.token, { id, text: 'Doppelt?' })
    assert.equal(a.status, 201)
    assert.equal(b.status, 200)
    const msgs = (await api('GET', `/api/crews/${crew.id}`, lea.token)).data.messages.filter((m) => m.id === id)
    assert.equal(msgs.length, 1)
    assert.equal((await api('POST', `/api/crews/${crew.id}/messages`, lea.token, { id, text: 'Kapern' })).status, 409)
    assert.equal((await api('POST', `/api/crews/${crew.id}/messages`, lea.token, { id: 'x', text: 'kaputt' })).status, 400)
    const mt = { id: 'mt_retry000001', place: 'Bar', day: 1, min: 1200 }
    assert.equal((await api('POST', `/api/crews/${crew.id}/meetups`, lea.token, mt)).status, 201)
    assert.equal((await api('POST', `/api/crews/${crew.id}/meetups`, lea.token, mt)).status, 200)
    await api('DELETE', `/api/meetups/${mt.id}`, lea.token)
  })

  await test('moderation: delete own, flag others, owner deletes and removes', async () => {
    const eve = (await api('POST', '/api/guests', null, { nickname: 'Eve' })).data
    await joinApproved(lea, eve, crew)
    const spam = (await api('POST', `/api/crews/${crew.id}/messages`, eve.token, { text: 'Spam!' })).data
    const own = (await api('POST', `/api/crews/${crew.id}/messages`, ben.token, { text: 'Tippfehler' })).data
    const since = own.at - 1

    // authors delete their own messages, not others'
    assert.equal((await api('DELETE', `/api/crews/${crew.id}/messages/${spam.id}`, ben.token)).status, 403)
    assert.equal((await api('DELETE', `/api/crews/${crew.id}/messages/${own.id}`, ben.token)).status, 204)
    assert.equal((await api('DELETE', `/api/crews/${crew.id}/messages/${own.id}`, ben.token)).status, 404)

    // flags: not your own, idempotent per person, hidden at two
    assert.equal((await api('POST', `/api/crews/${crew.id}/messages/${spam.id}/flag`, eve.token, { category: 'spam', detail: 'Unverlangte Werbung' })).status, 400)
    assert.equal((await api('POST', `/api/crews/${crew.id}/messages/${spam.id}/flag`, ben.token, { category: 'spam', detail: 'Unverlangte Werbung' })).data.hidden, false)
    assert.equal((await api('POST', `/api/crews/${crew.id}/messages/${spam.id}/flag`, ben.token, { category: 'spam', detail: 'Unverlangte Werbung' })).data.flags, 1)
    assert.equal((await api('POST', `/api/crews/${crew.id}/messages/${spam.id}/flag`, lea.token, { category: 'spam', detail: 'Unverlangte Werbung' })).data.hidden, true)

    // incremental polls carry the deletion and the hide
    const inc = (await api('GET', `/api/crews/${crew.id}?since=${since}`, lea.token)).data.messages
    const d = inc.find((m) => m.id === own.id)
    assert.equal(d.deleted, true)
    assert.equal(d.text, null)
    const h = inc.find((m) => m.id === spam.id)
    assert.equal(h.hidden, true)
    assert.equal(h.text, null)
    assert.equal(h.flaggedByMe, true)
    // the author still sees their hidden text
    assert.equal((await api('GET', `/api/crews/${crew.id}`, eve.token)).data.messages.find((m) => m.id === spam.id).text, 'Spam!')

    // only the owner removes members; removed members cannot rejoin or read
    const state = (await api('GET', `/api/crews/${crew.id}`, lea.token)).data
    assert.equal(state.owner, lea.id)
    assert.equal((await api('DELETE', `/api/crews/${crew.id}/members/${eve.id}`, ben.token)).status, 403)
    assert.equal((await api('DELETE', `/api/crews/${crew.id}/members/${lea.id}`, lea.token)).status, 400)
    const removed = await api('DELETE', `/api/crews/${crew.id}/members/${eve.id}`, lea.token)
    assert.equal(removed.status, 200)
    assert.equal((await api('GET', `/api/crews/${crew.id}`, eve.token)).status, 404)
    assert.equal((await api('POST', '/api/crews/join', eve.token, { code: removed.data.code })).status, 403)
    crew.code = removed.data.code
    // owner deletes someone else's message
    const m2 = (await api('POST', `/api/crews/${crew.id}/messages`, ben.token, { text: 'Bitte löschen' })).data
    assert.equal((await api('DELETE', `/api/crews/${crew.id}/messages/${m2.id}`, lea.token)).status, 204)
  })

  await test('meetups with RSVPs; only the creator can cancel', async () => {
    const m = await api('POST', `/api/crews/${crew.id}/meetups`, lea.token, { place: 'Archive Entrance', poi: 'stage-archive', actId: '1-maduk', day: 1, min: 1210, note: 'Zusammen rüber' })
    assert.equal(m.status, 201)
    assert.deepEqual(m.data.going, [lea.id])
    await api('PUT', `/api/meetups/${m.data.id}/rsvp`, ben.token, { going: true })
    let s = (await api('GET', `/api/crews/${crew.id}`, lea.token)).data
    assert.deepEqual(s.meetups[0].going.sort(), [lea.id, ben.id].sort())
    await api('PUT', `/api/meetups/${m.data.id}/rsvp`, ben.token, { going: false })
    s = (await api('GET', `/api/crews/${crew.id}`, lea.token)).data
    assert.deepEqual(s.meetups[0].declined, [ben.id])
    assert.equal((await api('DELETE', `/api/meetups/${m.data.id}`, ben.token)).status, 403)
    assert.equal((await api('DELETE', `/api/meetups/${m.data.id}`, lea.token)).status, 204)
  })

  await test('steps: daily totals only, deletable', async () => {
    await api('PUT', '/api/me/steps', ben.token, { day: 1, total: 12840 })
    let s = (await api('GET', `/api/crews/${crew.id}`, lea.token)).data
    assert.equal(s.members.find((m) => m.id === ben.id).steps[0].total, 12840)
    assert.equal((await api('PUT', '/api/me/steps', ben.token, { day: 1, total: -5 })).status, 400)
    await api('DELETE', '/api/me/steps', ben.token)
    s = (await api('GET', `/api/crews/${crew.id}`, lea.token)).data
    assert.deepEqual(s.members.find((m) => m.id === ben.id).steps, [])
  })

  await test('reports: confirm, extend and retire', async () => {
    const r = await api('POST', '/api/reports', lea.token, { title: 'Wasser leer: Lagoon', place: 'Lagoon', poi: 'w2' })
    assert.equal(r.status, 201)
    assert.equal(r.data.validMin, 60)
    const v = await api('PUT', `/api/reports/${r.data.id}/vote`, ben.token, { kind: 'still' })
    assert.equal(v.status, 200)
    let list = (await api('GET', '/api/reports', ben.token)).data
    const mine = list.find((x) => x.id === r.data.id)
    assert.equal(mine.confirms, 2)
    assert.equal(mine.myVote, 'still')
    // the reporter's own "still" does not count again (audit F06)
    assert.equal((await api('PUT', `/api/reports/${r.data.id}/vote`, lea.token, { kind: 'still' })).status, 400)
    // one "fixed" from someone else is not enough …
    await api('PUT', `/api/reports/${r.data.id}/vote`, ben.token, { kind: 'fixed' })
    list = (await api('GET', '/api/reports', ben.token)).data
    assert.ok(list.some((x) => x.id === r.data.id))
    // … but the reporter can retire it
    await api('PUT', `/api/reports/${r.data.id}/vote`, lea.token, { kind: 'fixed' })
    list = (await api('GET', '/api/reports', ben.token)).data
    assert.ok(!list.some((x) => x.id === r.data.id))
  })

  await test('reports are rate limited', async () => {
    let last
    for (let i = 0; i < 6; i++) last = await api('POST', '/api/reports', ben.token, { title: 'Spam ' + i })
    assert.equal(last.status, 429)
  })

  await test('recovery code restores the profile and rotates the token', async () => {
    const { code } = (await api('POST', '/api/me/recovery', lea.token)).data
    assert.match(code, /^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/)
    const r = await api('POST', '/api/restore', null, { code: code.toLowerCase() })
    assert.equal(r.data.id, lea.id)
    assert.equal((await api('GET', '/api/me', lea.token)).status, 401)
    lea.token = r.data.token
    const me = (await api('GET', '/api/me', lea.token)).data
    assert.equal(me.secured, true)
    assert.equal(me.crews[0].id, crew.id)
  })

  await test('guest logout requires recovery and preserves the recoverable profile', async () => {
    assert.equal((await api('POST', '/api/me/logout', ben.token)).status, 409)
    assert.equal((await api('GET', '/api/me', ben.token)).status, 200)
    const { code } = (await api('POST', '/api/me/recovery', lea.token)).data
    const before = (await api('GET', '/api/me', lea.token)).data
    assert.equal((await api('POST', '/api/restore', null, { code, expectedId: ben.id })).status, 409)
    assert.equal((await api('GET', '/api/me', lea.token)).status, 200)
    assert.equal((await api('POST', '/api/me/logout', lea.token)).status, 204)
    assert.equal((await api('GET', '/api/me', lea.token)).status, 401)
    const restored = await api('POST', '/api/restore', null, { code, expectedId: lea.id })
    assert.equal(restored.status, 200)
    assert.equal(restored.data.id, lea.id)
    lea.token = restored.data.token
    const after = (await api('GET', '/api/me', lea.token)).data
    assert.deepEqual(after.crews, before.crews)
    assert.deepEqual(after.plan, before.plan)
  })

  await test('deleting the profile removes the guest and their data', async () => {
    assert.equal((await api('DELETE', '/api/me', ben.token)).status, 204)
    assert.equal((await api('GET', '/api/me', ben.token)).status, 401)
    const s = (await api('GET', `/api/crews/${crew.id}`, lea.token)).data
    assert.equal(s.members.length, 1)
    assert.ok(!s.messages.some((m) => m.from === ben.id))
  })

  await test('announcements: admin-only writes, public reads, expiry', async () => {
    const draft = { title: 'Gewitterwarnung ab 22:30', body: 'Open-Air-Bühnen pausieren kurz.', place: 'Gelände', severity: 'warning', validMin: 180 }
    assert.equal((await api('GET', '/api/admin/session', 'wrong')).status, 401)
    assert.equal((await api('GET', '/api/admin/session', 'test-admin-token')).status, 200)
    assert.equal((await api('POST', '/api/admin/announcements', null, draft)).status, 401)
    assert.equal((await api('POST', '/api/admin/announcements', lea.token, draft)).status, 401)
    assert.equal((await api('POST', '/api/admin/announcements', 'test-admin-token', { ...draft, severity: 'panic' })).status, 400)
    const a = await api('POST', '/api/admin/announcements', 'test-admin-token', draft)
    assert.equal(a.status, 201)
    assert.equal(a.data.validMin, 180)
    const pub = await api('GET', '/api/announcements')
    assert.equal(pub.status, 200)
    assert.ok(pub.data.some((x) => x.id === a.data.id && x.severity === 'warning'))
    const p = await api('PATCH', `/api/admin/announcements/${a.data.id}`, 'test-admin-token', { severity: 'critical', validMin: null })
    assert.equal(p.data.severity, 'critical')
    assert.equal(p.data.validMin, null)
    assert.equal(p.data.title, draft.title)
    const expired = await api('POST', '/api/admin/announcements', 'test-admin-token', { title: 'Läuft gerade ab', validMin: 10 })
    assert.equal(expired.status, 201)
    await run(['d1', 'execute', 'realm', '--local', '--persist-to', persist, '--command', `UPDATE announcements SET expires_at = 0 WHERE id = '${expired.data.id}'`])
    assert.equal((await api('PATCH', `/api/admin/announcements/${expired.data.id}`, 'test-admin-token', { validMin: null })).status, 404, 'an expired row cannot be edited or revived')
    assert.equal((await api('PATCH', `/api/admin/announcements/${expired.data.id}`, 'test-admin-token', { title: 'Warnung aktualisiert', severity: 'critical' })).status, 404, 'an expired row cannot be changed without a validity update')
    assert.ok(!(await api('GET', '/api/announcements')).data.some((x) => x.id === expired.data.id), 'expired announcement stays hidden publicly')
    // editing in the console: an English version can be added and removed again, without leftover English text
    const en = await api('PATCH', `/api/admin/announcements/${a.data.id}`, 'test-admin-token', { titleEn: 'Thunderstorm warning', bodyEn: 'Stages pause.' })
    assert.deepEqual(en.data.en, { title: 'Thunderstorm warning', body: 'Stages pause.' })
    assert.equal(en.data.ageMin, p.data.ageMin, 'editing keeps the age')
    const noEn = await api('PATCH', `/api/admin/announcements/${a.data.id}`, 'test-admin-token', { titleEn: null })
    assert.equal(noEn.data.en, undefined)
    const reEn = await api('PATCH', `/api/admin/announcements/${a.data.id}`, 'test-admin-token', { titleEn: 'Thunderstorm warning' })
    assert.deepEqual(reEn.data.en, { title: 'Thunderstorm warning', body: null }, 'old English text came back')
    assert.equal((await api('PATCH', '/api/admin/announcements/a-gibts-nicht', 'test-admin-token', { severity: 'info' })).status, 404)
    assert.equal((await api('DELETE', `/api/admin/announcements/${a.data.id}`, 'test-admin-token')).status, 204)
    assert.ok(!(await api('GET', '/api/announcements')).data.some((x) => x.id === a.data.id))
    assert.equal((await api('DELETE', `/api/admin/announcements/${a.data.id}`, 'test-admin-token')).status, 404)
    // an announcement prepared from a timetable change remembers its act (backlog 5g)
    assert.equal((await api('POST', '/api/admin/announcements', 'test-admin-token', { title: 'Verschoben: Niemand', actId: '9-niemand' })).status, 400)
    assert.equal((await api('POST', '/api/admin/announcements', 'test-admin-token', { title: 'Verschoben: Arcturus', actId: '1-arcturus' }, 'nordlicht')).status, 400) // act of another festival
    const linked = await api('POST', '/api/admin/announcements', 'test-admin-token', { title: 'Verschoben: Arcturus', actId: '1-arcturus' })
    assert.equal(linked.status, 201)
    assert.equal(linked.data.actId, '1-arcturus')
    assert.equal((await api('GET', '/api/announcements')).data.find((x) => x.id === linked.data.id).actId, '1-arcturus')
    assert.equal(a.data.actId, undefined)
    assert.equal((await api('PATCH', `/api/admin/announcements/${linked.data.id}`, 'test-admin-token', { severity: 'warning' })).data.actId, '1-arcturus')
    assert.equal((await api('DELETE', `/api/admin/announcements/${linked.data.id}`, 'test-admin-token')).status, 204)
    // a map point must belong to this festival, like an act
    assert.equal((await api('POST', '/api/admin/announcements', 'test-admin-token', { title: 'Shuttle', place: 'Shuttle-Terminal', poi: 'gibts-nicht' })).status, 400)
    assert.equal((await api('POST', '/api/admin/announcements', 'test-admin-token', { title: 'Pier', poi: 'stage-pier' })).status, 400) // point of another festival
    const atPoi = await api('POST', '/api/admin/announcements', 'test-admin-token', { title: 'Shuttle', place: 'Shuttle-Terminal', poi: 'sh1' })
    assert.equal(atPoi.status, 201)
    assert.equal((await api('GET', '/api/announcements')).data.find((x) => x.id === atPoi.data.id).poi, 'sh1')
    assert.equal((await api('PATCH', `/api/admin/announcements/${atPoi.data.id}`, 'test-admin-token', { poi: 'stage-pier' })).status, 400)
    // stage pins are derived from the stages ('stage-<id>'), not stored as points – they count too
    assert.equal((await api('PATCH', `/api/admin/announcements/${atPoi.data.id}`, 'test-admin-token', { place: 'Lagoon', poi: 'stage-lagoon' })).data.poi, 'stage-lagoon')
    assert.equal((await api('PATCH', `/api/admin/announcements/${atPoi.data.id}`, 'test-admin-token', { poi: 'stage-gibts-nicht' })).status, 400)
    assert.equal((await api('PATCH', `/api/admin/announcements/${atPoi.data.id}`, 'test-admin-token', { severity: 'warning' })).data.poi, 'stage-lagoon')
    assert.equal((await api('DELETE', `/api/admin/announcements/${atPoi.data.id}`, 'test-admin-token')).status, 204)
  })

  await test('timetable changes: admin-only, validated, public, revertible', async () => {
    const A = 'test-admin-token'
    assert.equal((await api('PUT', '/api/admin/timetable/1-arcturus', lea.token, { start: 1350, end: 1440 })).status, 401)
    assert.equal((await api('PUT', '/api/admin/timetable/1-arcturus', A, { start: 1350 })).status, 400)
    assert.equal((await api('PUT', '/api/admin/timetable/1-arcturus', A, { start: 1440, end: 1350 })).status, 400)
    assert.equal((await api('PUT', '/api/admin/timetable/1-arcturus', A, { stage: 'mars' })).status, 400)
    assert.equal((await api('PUT', '/api/admin/timetable/1-arcturus', A, {})).status, 400)
    assert.equal((await api('PUT', '/api/admin/timetable/..%2Fetc', A, { cancelled: true })).status, 400)
    const d = await api('PUT', '/api/admin/timetable/1-arcturus', A, { start: 1350, end: 1440, note: 'Technik' })
    assert.equal(d.status, 200)
    await api('PUT', '/api/admin/timetable/2-kairo', A, { cancelled: true })
    let list = (await api('GET', '/api/timetable/changes')).data
    assert.deepEqual(
      list.map((x) => x.actId).sort(),
      ['1-arcturus', '2-kairo'],
    )
    assert.equal(list.find((x) => x.actId === '2-kairo').cancelled, true)
    // upsert replaces the previous change
    await api('PUT', '/api/admin/timetable/1-arcturus', A, { stage: 'archive' })
    list = (await api('GET', '/api/timetable/changes')).data
    const a = list.find((x) => x.actId === '1-arcturus')
    assert.equal(a.start, null)
    assert.equal(a.stage, 'archive')
    assert.equal((await api('DELETE', '/api/admin/timetable/2-kairo', A)).status, 204)
    assert.equal((await api('DELETE', '/api/admin/timetable/2-kairo', A)).status, 404)
  })

  await test('festivals: public list and bundle, drafts hidden, header required', async () => {
    const list = (await api('GET', '/api/festivals', null, undefined, null)).data
    assert.deepEqual(
      list.map((f) => f.slug).sort(),
      ['nordlicht', 'realm-open-air'],
    )
    const b = (await api('GET', '/api/festivals/nordlicht', null, undefined, null)).data
    assert.equal(b.festival.name, 'Nordlicht Sessions')
    assert.deepEqual(
      b.stages.map((s) => s.id),
      ['pier', 'werft'],
    )
    assert.equal(b.acts.length, 5)
    assert.equal((await api('GET', '/api/festivals/gibts-nicht', null, undefined, null)).status, 404)
    // tenant routes refuse requests without or with an unknown festival
    assert.equal((await api('GET', '/api/announcements', null, undefined, null)).status, 400)
    assert.equal((await api('GET', '/api/announcements', null, undefined, 'gibts-nicht')).status, 404)
  })

  await test('tenant isolation: data of one festival is invisible and unreachable from another', async () => {
    const A = 'test-admin-token'
    const N = 'nordlicht'
    const nina = (await api('POST', '/api/guests', null, { nickname: 'Nina' })).data
    // crews: a realm crew cannot be read, joined or written to from nordlicht – even with the right id/code
    assert.equal((await api('GET', `/api/crews/${crew.id}`, lea.token, undefined, N)).status, 404)
    assert.equal((await api('POST', `/api/crews/${crew.id}/messages`, lea.token, { text: 'falsches Festival' }, N)).status, 404)
    assert.equal((await api('POST', '/api/crews/join', nina.token, { code: crew.code }, N)).status, 404)
    // plans are stored per festival; the colliding id "1-maduk" exists in both, unknown ids are rejected
    const p = (await api('PUT', '/api/me/plan', nina.token, { acts: ['1-maduk', '0-orra', '0-tidewater'] }, N)).data
    assert.deepEqual(p.acts.sort(), ['0-tidewater', '1-maduk'])
    assert.deepEqual(p.rejected, ['0-orra'])
    assert.deepEqual((await api('GET', '/api/me', nina.token, undefined, 'realm-open-air')).data.plan, [])
    assert.deepEqual((await api('GET', '/api/me', nina.token, undefined, N)).data.plan.sort(), ['0-tidewater', '1-maduk'])
    // announcements and timetable changes stay in their festival
    const ann = (await api('POST', '/api/admin/announcements', A, { title: 'Nur Nordlicht' }, N)).data
    assert.ok(!(await api('GET', '/api/announcements')).data.some((x) => x.id === ann.id))
    assert.ok((await api('GET', '/api/announcements', null, undefined, N)).data.some((x) => x.id === ann.id))
    assert.equal((await api('DELETE', `/api/admin/announcements/${ann.id}`, A)).status, 404)
    assert.equal((await api('PUT', '/api/admin/timetable/0-orra', A, { cancelled: true }, N)).status, 404)
    assert.equal((await api('PUT', '/api/admin/timetable/1-maduk', A, { stage: 'generator' }, N)).status, 400)
    assert.equal((await api('PUT', '/api/admin/timetable/1-maduk', A, { stage: 'pier' }, N)).status, 200)
    assert.ok(!(await api('GET', '/api/timetable/changes')).data.some((x) => x.actId === '1-maduk' && x.stage === 'pier'))
    // reports and votes
    const r = (await api('POST', '/api/reports', nina.token, { title: 'Kai gesperrt' }, N)).data
    assert.ok(!(await api('GET', '/api/reports', lea.token)).data.some((x) => x.id === r.id))
    assert.equal((await api('PUT', `/api/reports/${r.id}/vote`, lea.token, { kind: 'fixed' })).status, 404)
    // locations are validated against this festival's stages
    const nc = (await api('POST', '/api/crews', nina.token, { name: 'Hafen' }, N)).data
    assert.equal((await api('PUT', `/api/crews/${nc.id}/location`, nina.token, { share: true, location: 'generator' }, N)).status, 400)
    assert.equal((await api('PUT', `/api/crews/${nc.id}/location`, nina.token, { share: true, location: 'pier' }, N)).status, 200)
    // meetups only for acts of this festival
    assert.equal((await api('POST', `/api/crews/${nc.id}/meetups`, nina.token, { place: 'Kai', day: 0, min: 1100, actId: '0-orra' }, N)).status, 400)
  })

  await test('drafts are admin-only; archived festivals are read-only', async () => {
    assert.ok(!(await api('GET', '/api/festivals', null, undefined, null)).data.some((f) => f.slug === 'geheim'))
    assert.equal((await api('GET', '/api/festivals/geheim', null, undefined, null)).status, 404)
    assert.equal((await api('GET', '/api/festivals/geheim', 'test-admin-token', undefined, null)).status, 200)
    assert.equal((await api('GET', '/api/announcements', null, undefined, 'geheim')).status, 404)
    assert.equal((await api('POST', '/api/admin/announcements', 'test-admin-token', { title: 'Vorschau-Test' }, 'geheim')).status, 201)
    // archived: reading works, writing is refused for visitors but allowed for admins
    assert.equal((await api('GET', '/api/festivals/vorbei', null, undefined, null)).status, 200)
    assert.equal((await api('GET', '/api/announcements', null, undefined, 'vorbei')).status, 200)
    assert.equal((await api('POST', '/api/crews', lea.token, { name: 'Zu spät' }, 'vorbei')).status, 403)
    assert.equal((await api('PUT', '/api/me/plan', lea.token, { acts: [] }, 'vorbei')).status, 403)
    assert.equal((await api('POST', '/api/admin/announcements', 'test-admin-token', { title: 'Danke fürs Kommen' }, 'vorbei')).status, 201)
  })

  await test('festival setup: create draft, stages, import (dry run, errors, merge, replace, restore), publish', async () => {
    const A = 'test-admin-token'
    assert.equal((await api('POST', '/api/admin/festivals', lea.token, { name: 'Sommerwiese', startDate: '2027-06-04', days: 2 }, null)).status, 401)
    assert.equal((await api('POST', '/api/admin/festivals', A, { name: 'Sommerwiese', startDate: '4.6.2027', days: 2 }, null)).status, 400)
    const f = await api('POST', '/api/admin/festivals', A, { name: 'Sommerwiese Open Air', startDate: '2027-06-04', days: 2, location: 'Kiel' }, null)
    assert.equal(f.status, 201)
    assert.equal(f.data.slug, 'sommerwiese-open-air')
    assert.equal(f.data.status, 'draft')
    assert.equal((await api('POST', '/api/admin/festivals', A, { name: 'Sommerwiese Open Air', startDate: '2027-06-04', days: 2 }, null)).status, 409)
    const slug = f.data.slug
    let b = (await api('GET', `/api/festivals/${slug}`, A, undefined, null)).data
    assert.deepEqual(
      b.days.map((d) => [d.date, d.label]),
      [
        ['2027-06-04', 'Freitag'],
        ['2027-06-05', 'Samstag'],
      ],
    )
    // publishing an empty festival is refused
    assert.equal((await api('PATCH', `/api/admin/festivals/${slug}`, A, { status: 'published' }, null)).status, 400)
    assert.equal((await api('PUT', `/api/admin/festivals/${slug}/stages`, A, { stages: [{ name: 'Wiese' }, { name: 'Zelt', color: '#123456' }] }, null)).status, 200)

    const rows = [
      { row: 2, artist: 'Morgentau', stage: 'Wiese', day: 0, start: 1200, end: 1260 },
      { row: 3, artist: 'Nachtfalter', stage: 'Zelt', day: 0, start: 1440, end: 1530, genre: 'Techno' },
      { row: 4, artist: 'Morgentau', stage: 'Wiese', day: 0, start: 1200, end: 1260 },
      { row: 5, artist: 'Überlapp', stage: 'Wiese', day: 0, start: 1230, end: 1290 },
      { row: 6, artist: 'Neue Bühne', stage: 'Strand', day: 1, start: 1100, end: 1160 },
    ]
    const dry = (await api('POST', `/api/admin/festivals/${slug}/import`, A, { mode: 'merge', dryRun: true, rows }, null)).data
    assert.equal(dry.written, false)
    assert.deepEqual(dry.summary, { rows: 5, created: 4, updated: 0, unchanged: 0, removed: 0, stagesCreated: 1 })
    assert.deepEqual(
      dry.warnings.map((w) => w.row),
      [4, 5, 6],
    )
    assert.match(dry.warnings[0].message, /Doppelt \(wie Zeile 2\)/)
    assert.equal((await api('GET', `/api/festivals/${slug}`, A, undefined, null)).data.acts.length, 0)

    // errors block the whole import and carry row numbers
    const bad = await api('POST', `/api/admin/festivals/${slug}/import`, A, { mode: 'merge', rows: [...rows, { row: 7, artist: 'Falsch', stage: 'Wiese', day: 5, start: 1200, end: 1260 }, { row: 8, artist: 'Rückwärts', stage: 'Wiese', day: 0, start: 1300, end: 1200 }] }, null)
    assert.equal(bad.status, 422)
    assert.deepEqual(
      bad.data.errors.map((e) => e.row),
      [7, 8],
    )
    assert.equal((await api('GET', `/api/festivals/${slug}`, A, undefined, null)).data.acts.length, 0)

    const ok = (await api('POST', `/api/admin/festivals/${slug}/import`, A, { mode: 'merge', rows }, null)).data
    assert.equal(ok.written, true)
    b = (await api('GET', `/api/festivals/${slug}`, A, undefined, null)).data
    assert.deepEqual(
      b.acts.map((a) => a.id).sort(),
      ['0-morgentau', '0-nachtfalter', '0-ueberlapp', '1-neue-buehne'],
    )
    assert.ok(b.stages.some((st) => st.id === 'strand'))

    // going live (audit D10): what visitors rely on must exist, and the organizer confirms the rest
    const refused = await api('PATCH', '/api/admin/festivals/' + slug, A, { status: 'published' }, null)
    assert.equal(refused.status, 400)
    assert.deepEqual(refused.data.checks.filter((x) => !x.ok).map((x) => x.id), ['entrance', 'medical', 'faq', 'terrain', 'warnings', 'modules', 'moderation', 'preview'])
    assert.match(refused.data.checks.find((x) => x.id === 'modules').text, /Crew & Freunde, Crew-Chat/)
    assert.equal((await api('PUT', `/api/admin/festivals/${slug}/map`, A, { baseRevision: await mapVersion(slug), pois: [{ id: 'ein', cat: 'entrance', name: 'Haupteingang', x: 100, y: 100 }, { id: 'san', cat: 'medical', name: 'Sanität', x: 200, y: 200 }] }, null)).status, 200)
    await api('PUT', `/api/admin/festivals/${slug}/modules`, A, { faqbot: false }, null)
    const partial = await api('PATCH', '/api/admin/festivals/' + slug, A, { status: 'published', confirm: ['terrain', 'preview'] }, null)
    assert.deepEqual(partial.data.checks.filter((x) => !x.ok).map((x) => x.id), ['warnings', 'modules', 'moderation'])
    assert.deepEqual((await api('GET', `/api/admin/festivals/${slug}/readiness`, A, undefined, null)).data.checks.filter((x) => x.kind === 'data').every((x) => x.ok), true)
    assert.equal((await publish(slug)).status, 200)
    // a visitor favourites an act; re-importing with a new time keeps the id (and the favourite)
    const fan = (await api('POST', '/api/guests', null, { nickname: 'Fan' })).data
    assert.deepEqual((await api('PUT', '/api/me/plan', fan.token, { acts: ['0-nachtfalter'] }, slug)).data.acts, ['0-nachtfalter'])
    const re = (await api('POST', `/api/admin/festivals/${slug}/import`, A, { mode: 'merge', rows: [{ row: 2, artist: 'Nachtfalter', stage: 'Zelt', day: 0, start: 1470, end: 1560, genre: 'Techno' }] }, null)).data
    assert.deepEqual(re.summary, { rows: 1, created: 0, updated: 1, unchanged: 0, removed: 0, stagesCreated: 0 })
    assert.deepEqual((await api('GET', '/api/me', fan.token, undefined, slug)).data.plan, ['0-nachtfalter'])

    // replace removes acts missing from the file – after a snapshot that can be restored
    // (audit F16: the snapshot covers the whole visible timetable – a live cancellation and stage attributes too)
    assert.equal((await api('PUT', '/api/admin/timetable/0-morgentau', A, { cancelled: true, note: 'Krank' }, slug)).status, 200)
    const visible = async () => {
      const doc = (await api('GET', `/api/festivals/${slug}`, null, undefined, null)).data
      const changes = (await api('GET', '/api/timetable/changes', null, undefined, slug)).data
      return { acts: doc.acts.map((a) => a.id).sort(), stages: doc.stages.map((st) => [st.id, st.color]), changes: changes.map((ch) => [ch.actId, ch.cancelled, ch.note]) }
    }
    const before = await visible()
    const rep = (await api('POST', `/api/admin/festivals/${slug}/import`, A, { mode: 'replace', rows: [{ row: 2, artist: 'Nachtfalter', stage: 'Zelt', day: 0, start: 1470, end: 1560, genre: 'Techno' }] }, null)).data
    // the old cancellation must not hang over the new timetable (it did before)
    assert.deepEqual((await visible()).changes, [])
    assert.equal(rep.summary.removed, 3)
    assert.ok(rep.snapshotId)
    assert.equal((await api('GET', `/api/festivals/${slug}`, null, undefined, null)).data.acts.length, 1)
    const snaps = (await api('GET', `/api/admin/festivals/${slug}/snapshots`, A, undefined, null)).data
    assert.equal(snaps[0].id, rep.snapshotId)
    // a stage attribute changed after the snapshot comes back as saved
    await api('PUT', `/api/admin/festivals/${slug}/stages`, A, { stages: [{ id: 'wiese', name: 'Wiese', color: '#00ff88' }, { id: 'zelt', name: 'Zelt', color: '#123456' }, { id: 'strand', name: 'Strand' }] }, null)
    assert.equal((await api('POST', `/api/admin/festivals/${slug}/snapshots/${rep.snapshotId}/restore`, A, undefined, null)).data.restored, 4)
    assert.deepEqual(await visible(), before, 'restore brings back exactly what visitors saw before the import')
    // stages that still have acts cannot be removed
    assert.equal((await api('PUT', `/api/admin/festivals/${slug}/stages`, A, { stages: [{ name: 'Wiese' }] }, null)).status, 409)
    // archive and reactivate
    assert.equal((await api('PATCH', `/api/admin/festivals/${slug}`, A, { status: 'archived' }, null)).data.status, 'archived')
    assert.equal((await api('PUT', '/api/me/plan', fan.token, { acts: [] }, slug)).status, 403)
    assert.equal((await publish(slug)).data.status, 'published')
  })

  await test('replace import dry run: how many synced plans lose or follow removed acts (groups below 3 withheld)', async () => {
    const A = 'test-admin-token'
    const slug = 'sommerwiese-open-air'
    // the setup test left 0-morgentau, 0-nachtfalter, 0-ueberlapp, 1-neue-buehne, and "Fan" plans 0-nachtfalter
    for (const nick of ['P1', 'P2', 'P3']) assert.equal((await api('PUT', '/api/me/plan', (await newGuest(nick)).token, { acts: ['0-morgentau', '0-nachtfalter'] }, slug)).status, 200)
    assert.equal((await api('PUT', '/api/me/plan', (await newGuest('Solo')).token, { acts: ['0-ueberlapp'] }, slug)).status, 200)
    const keep = { row: 9, artist: 'Neue Bühne', stage: 'Strand', day: 1, start: 1100, end: 1160 }
    const dry = (rows, mode = 'replace') => api('POST', `/api/admin/festivals/${slug}/import`, A, { mode, dryRun: true, rows }, null).then((r) => r.data)

    // Morgentau moves to Saturday (new id, the app carries the plan along), Nachtfalter and Überlapp are dropped
    const moved = await dry([{ row: 2, artist: 'Morgentau', stage: 'Wiese', day: 1, start: 1200, end: 1260 }, keep])
    assert.equal(moved.summary.removed, 3)
    assert.deepEqual(moved.plans, {
      minGroup: 3,
      visitorsLosing: 5, // P1–P3, Fan, Solo
      visitorsFollowing: 3,
      acts: [
        { id: '0-nachtfalter', artist: 'Nachtfalter', day: 0, start: 1470, plans: 4, movedTo: null },
        { id: '0-morgentau', artist: 'Morgentau', day: 0, start: 1200, plans: 3, movedTo: '1-morgentau' },
      ],
    })
    // only Solo's act goes: some, but fewer than 3 – the exact number is withheld
    const few = await dry([
      { row: 2, artist: 'Morgentau', stage: 'Wiese', day: 0, start: 1200, end: 1260 },
      { row: 3, artist: 'Nachtfalter', stage: 'Zelt', day: 0, start: 1440, end: 1530, genre: 'Techno' },
      keep,
    ])
    assert.deepEqual(few.plans, { minGroup: 3, visitorsLosing: null, visitorsFollowing: 0, acts: [] })
    // an artist with a second, new set is not a move – that plan is lost
    const twoSets = await dry([
      { row: 2, artist: 'Morgentau', stage: 'Wiese', day: 1, start: 1200, end: 1260 },
      { row: 3, artist: 'Morgentau', stage: 'Strand', day: 1, start: 1300, end: 1360 },
      { row: 4, artist: 'Nachtfalter', stage: 'Zelt', day: 0, start: 1440, end: 1530, genre: 'Techno' },
      { row: 5, artist: 'Überlapp', stage: 'Wiese', day: 0, start: 1230, end: 1290 },
      keep,
    ])
    assert.deepEqual([twoSets.plans.visitorsLosing, twoSets.plans.visitorsFollowing, twoSets.plans.acts[0].movedTo], [3, 0, null])
    // merge removes nothing, so there is nothing to report; the dry runs wrote nothing
    assert.equal((await dry([keep], 'merge')).plans, null)
    assert.equal((await api('GET', `/api/festivals/${slug}`, null, undefined, null)).data.acts.length, 4)
  })

  await test('branding: validated colour (WCAG), font and logo; published in the festival document', async () => {
    const A = 'test-admin-token'
    const put = (body) => api('PUT', '/api/admin/festivals/nordlicht/theme', A, body, null)
    assert.equal((await api('PUT', '/api/admin/festivals/nordlicht/theme', lea.token, { brand: '#4fd1c5' }, null)).status, 401)
    assert.equal((await put({ brand: 'teal' })).status, 400)
    const dark = await put({ brand: '#1a1a6e' }) // dark blue: unreadable on the dark app background
    assert.equal(dark.status, 400)
    assert.match(dark.data.error, /Kontrast zu gering/)
    assert.equal((await put({ font: 'comic-sans' })).status, 400)
    assert.equal((await put({ logo: 'https://example.com/logo.png' })).status, 400)
    assert.equal((await put({ logo: 'data:image/png;base64,' + 'A'.repeat(200_001) })).status, 400)
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const ok = await put({ brand: '#4FD1C5', font: 'space', logo: png })
    assert.equal(ok.status, 200)
    const t = (await api('GET', '/api/festivals/nordlicht', null, undefined, null)).data.festival.theme
    assert.deepEqual(t, { brand: '#4fd1c5', font: 'space', logo: png })
  })

  await test('map editor: site plan, stage positions and pins; stage pins derive from stages', async () => {
    const A = 'test-admin-token'
    const put = async body => api('PUT', '/api/admin/festivals/nordlicht/map', A, { baseRevision: await mapVersion('nordlicht'), ...body }, null)
    const doc = () => api('GET', '/api/festivals/nordlicht', null, undefined, null).then((r) => r.data)
    assert.equal((await api('PUT', '/api/admin/festivals/nordlicht/map', lea.token, { pois: [] }, null)).status, 401)
    const before = await doc()
    assert.equal(before.festival.siteMap, null)
    assert.equal(before.pois.filter((p) => p.cat === 'stage').length, before.stages.length)
    assert.equal((await put({ pois: [{ id: 'x', cat: 'stage', name: 'Fake', x: 1, y: 1 }] })).status, 400)
    assert.equal((await put({ pois: [{ id: 'x', cat: 'water', name: 'W', x: 1001, y: 1 }] })).status, 400)
    assert.equal((await put({ pois: [{ id: 'stage-pier', cat: 'water', name: 'W', x: 1, y: 1 }] })).status, 400)
    assert.equal((await put({ stages: [{ id: 'nope', x: 1, y: 1 }] })).status, 400)
    assert.equal((await put({ siteMap: 'data:image/svg+xml;base64,AAAA' })).status, 400)
    const png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
    const pois = [
      { id: 'w1', cat: 'water', name: 'Wasser Hafen', detail: 'kostenlos', status: 'open', important: true, x: 100.4, y: 200 },
      { id: 'in1', cat: 'info', name: 'Info', x: 500, y: 900 },
    ]
    const ok = await put({ siteMap: png, stages: [{ id: 'pier', x: 120, y: 130 }], pois })
    assert.equal(ok.status, 200)
    const after = await doc()
    assert.equal(after.festival.siteMap, png)
    assert.deepEqual(after.stages.find((s) => s.id === 'pier'), { ...before.stages.find((s) => s.id === 'pier'), x: 120, y: 130 })
    assert.deepEqual(after.pois.find((p) => p.id === 'stage-pier'), { id: 'stage-pier', cat: 'stage', name: 'Pier', x: 120, y: 130, detail: 'Electronic · Waterfront', important: true })
    assert.deepEqual(after.pois.filter((p) => p.cat !== 'stage'), [
      { id: 'w1', cat: 'water', name: 'Wasser Hafen', x: 100, y: 200, detail: 'kostenlos', status: 'open', important: true },
      { id: 'in1', cat: 'info', name: 'Info', x: 500, y: 900, detail: '', important: false },
    ])
    // omitted fields stay as they are; null removes the plan
    assert.equal((await put({ siteMap: null })).status, 200)
    const cleared = await doc()
    assert.equal(cleared.festival.siteMap, null)
    assert.equal(cleared.pois.length, after.pois.length)
  })

  await test('concurrent map saves: only one complete layout wins, unversioned edits are rejected', async () => {
    const url = '/api/admin/festivals/nordlicht/map'
    const put = body => api('PUT', url, 'test-admin-token', body, null)
    const baseRevision = await mapVersion('nordlicht')
    assert.equal((await put({ pois: [] })).status, 428)
    const layouts = [220, 810].map(x => ({
      baseRevision, stages: [{ id: 'pier', x, y: 200 }],
      siteMap: x === 220 ? 'data:image/png;base64,AAAA' : null,
      pois: [{ id: 'point' + x, cat: 'water', name: 'Wasser', x, y: 250 }],
    }))
    const results = await Promise.all(layouts.map(put))
    assert.deepEqual(results.map(r => r.status).sort(), [200, 409])
    const winner = layouts[results.findIndex(r => r.status === 200)]
    const saved = (await api('GET', '/api/festivals/nordlicht', null, undefined, null)).data
    assert.equal(saved.stages.find(s => s.id === 'pier').x, winner.stages[0].x)
    assert.equal(saved.festival.siteMap, winner.siteMap)
    assert.deepEqual(saved.pois.filter(p => p.cat !== 'stage').map(p => p.id), [winner.pois[0].id])
    assert.equal(await mapVersion('nordlicht'), baseRevision + 1)
    assert.equal((await put({ baseRevision, pois: [], siteMap: null })).status, 409)
    assert.equal((await put({ baseRevision: baseRevision + 1, siteMap: null })).status, 200)
  })

  await test('map plans: validated atomic review, tenant isolation and legacy invalidation', async () => {
    const put = async body => api('PUT', '/api/admin/festivals/nordlicht/map', 'test-admin-token', { baseRevision: await mapVersion('nordlicht'), ...body }, null)
    const doc = () => api('GET', '/api/festivals/nordlicht', null, undefined, null).then(r => r.data)
    const before = await doc(), stages = before.stages.map(({ id, x, y }) => ({ id, x, y }))
    const pois = [{ id: 'a', cat: 'info', name: 'Alpha', x: 100, y: 200 }, { id: 'b', cat: 'info', name: 'Beta', x: 900, y: 200 }]
    const plan = { version: 1, verified: true, geo: { lat: 50.1, lng: 14.4, widthMeters: 1000 }, boundary: [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 940 }, { x: 0, y: 940 }], barriers: [[{ x: 500, y: 0 }, { x: 500, y: 600 }]], nodes: [{ id: 'n1', x: 100, y: 200 }, { id: 'n2', x: 100, y: 700 }, { id: 'n3', x: 900, y: 700 }, { id: 'n4', x: 900, y: 200 }], edges: [{ from: 'n1', to: 'n2', blocked: false }, { from: 'n2', to: 'n3', blocked: false }, { from: 'n3', to: 'n4', blocked: false }], access: [{ poi: 'a', node: 'n1' }, { poi: 'b', node: 'n4' }], styles: { a: { icon: 'coffee', color: '#000000' } } }
    assert.equal((await put({ mapPlan: plan })).status, 400, 'review needs complete pins')
    assert.equal((await put({ mapPlan: plan, stages: [...stages, stages[0]], pois })).status, 400)
    assert.equal((await put({ mapPlan: { ...plan, version: 99 }, stages, pois })).status, 400)
    const unsafe = { ...plan, edges: [...plan.edges, { from: 'n1', to: 'n4', blocked: false }] }
    assert.equal((await put({ mapPlan: unsafe, stages, pois })).status, 400, 'wall crossing rejected')
    assert.deepEqual((await doc()).pois, before.pois, 'rejected writes are atomic')
    assert.equal((await put({ mapPlan: { ...unsafe, verified: false }, stages, pois })).status, 200, 'incomplete draft is allowed')
    assert.equal((await put({ mapPlan: plan, stages, pois })).status, 200)
    assert.deepEqual((await doc()).festival.mapPlan, plan)
    assert.equal((await api('GET', '/api/festivals/realm-open-air', null)).data.festival.mapPlan, null, 'other festival unchanged')
    assert.equal((await put({ stages: [stages[0]] })).status, 200)
    assert.equal((await doc()).festival.mapPlan.verified, false, 'old client position write invalidates review')
    assert.equal((await put({ mapPlan: plan, stages, pois })).status, 200)
    assert.equal((await api('PUT', '/api/admin/festivals/nordlicht/stages', 'test-admin-token', { stages: before.stages }, null)).status, 200)
    assert.equal((await doc()).festival.mapPlan.verified, false, 'stage editor invalidates review')
    const design = { background: '#171b23', source: 'cuzk', areas: [{ id: 'hall', name: 'Testhall', kind: 'building', rotation: 30, points: [{ x: 400, y: 650 }, { x: 600, y: 650 }, { x: 600, y: 750 }, { x: 400, y: 750 }], color: '#334155', height: 12, blocked: true, label: { x: 500, y: 700 }, labelSize: 24, labelAngle: 0 }] }
    assert.equal((await put({ mapPlan: { ...plan, design }, stages, pois })).status, 400, 'review rejects a route through a building footprint')
    const invalidDesign = { ...design, areas: [{ ...design.areas[0], height: 61 }] }
    assert.equal((await put({ mapPlan: { ...plan, verified: false, design: invalidDesign }, stages, pois })).status, 400, 'draft schema validates design')
    assert.equal((await put({ mapPlan: { ...plan, verified: false, design }, stages, pois })).status, 200)
    assert.deepEqual((await doc()).festival.mapPlan.design, design)
    assert.equal((await put({ mapPlan: plan, stages, pois })).status, 200, 'older editor remains usable')
    assert.deepEqual((await doc()).festival.mapPlan.design, design, 'older editor must preserve unknown design')
    assert.equal((await doc()).festival.mapPlan.verified, false, 'older editor cannot approve unseen obstacles')
    const mixedDesign = { ...design, source: 'cuzk-tlbg' }
    assert.equal((await put({ mapPlan: { ...plan, verified: false, design: { ...design, source: 'tlbg' } }, stages, pois })).status, 200)
    assert.deepEqual((await doc()).festival.mapPlan.design, mixedDesign, 'new aerial source retains existing provenance')
    assert.equal((await put({ mapPlan: { ...plan, verified: false, design }, stages, pois })).status, 200)
    assert.deepEqual((await doc()).festival.mapPlan.design, mixedDesign, 'older design editor cannot drop Thüringen attribution')
    assert.equal((await put({ mapPlan: { ...plan, verified: false, design: { ...design, source: 'unknown' } }, stages, pois })).status, 400)
    assert.deepEqual((await doc()).festival.mapPlan.design, mixedDesign, 'invalid provenance write is atomic')
    const meadow = { ...design.areas[0], id: 'meadow', name: 'Camping', kind: 'camping', points: plan.boundary, blocked: false, walkable: true, height: 0 }
    const freePlan = { ...plan, barriers: [], nodes: [], edges: [], access: [], design: { ...mixedDesign, areas: [meadow] } }
    assert.equal((await put({ mapPlan: freePlan, stages, pois })).status, 200, 'reviewed free meadow needs no invented paths')
    assert.equal((await doc()).festival.mapPlan.design.areas[0].walkable, true)
    const { walkable, ...legacyArea } = meadow
    assert.equal((await put({ mapPlan: { ...freePlan, verified: false, design: { ...mixedDesign, areas: [legacyArea] } }, stages, pois })).status, 200)
    assert.equal((await doc()).festival.mapPlan.design.areas[0].walkable, true, 'legacy edits preserve free-area flag')
    assert.equal((await doc()).festival.mapPlan.verified, false)
    assert.equal((await put({ mapPlan: { ...freePlan, verified: false, design: { ...mixedDesign, areas: [{ ...meadow, walkable: false }] } }, stages, pois })).status, 200)
    assert.equal((await doc()).festival.mapPlan.design.areas[0].walkable, false, 'explicit opt-out is respected')
    assert.equal((await put({ mapPlan: { ...freePlan, design: { ...mixedDesign, areas: [{ ...meadow, blocked: true }] } }, stages, pois })).status, 400, 'blocked area cannot also be freely walkable')
    assert.equal((await put({ mapPlan: null, stages, pois: before.pois.filter(p => p.cat !== 'stage') })).status, 200)
    assert.equal((await doc()).festival.mapPlan, null)
  })

  await test('analytics: plan interest, community counts and FAQ-bot gaps – aggregated, small groups withheld', async () => {
    const A = 'test-admin-token'
    const N = 'nordlicht'
    const stats = () => api('GET', '/api/admin/festivals/nordlicht/analytics', A, undefined, null).then((r) => r.data)
    assert.equal((await api('GET', '/api/admin/festivals/nordlicht/analytics', lea.token, undefined, null)).status, 401)
    const before = await stats()
    // three visitors plan the same act, one plans another: only the first is reported
    const fans = []
    for (const name of ['Ana', 'Ben', 'Cem']) fans.push((await api('POST', '/api/guests', null, { nickname: name })).data)
    for (const g of fans) assert.equal((await api('PUT', '/api/me/plan', g.token, { acts: ['1-north-signal'] }, N)).status, 200)
    await api('PUT', '/api/me/plan', fans[0].token, { acts: ['1-north-signal', '0-tidewater'] }, N)
    const s = await stats()
    assert.equal(s.minGroup, 3)
    assert.deepEqual(s.acts.find((a) => a.id === '1-north-signal'), { id: '1-north-signal', plans: 3 })
    assert.equal(s.acts.find((a) => a.id === '0-tidewater'), undefined, 'a single planner must not be visible')
    assert.ok(s.withheldActs >= 1)
    assert.ok(s.profiles >= 3 && s.profiles >= before.profiles)
    // FAQ bot: anonymous events, no session; misses only show once several people asked the same
    const ev = (body) => api('POST', '/api/faq/events', null, body, N)
    assert.equal((await ev({ kind: 'miss', question: 'x' })).status, 400)
    assert.equal((await ev({ kind: 'hit', faqId: 'does-not-exist' })).status, 404)
    for (const q of ['Gibt es Duschen?', 'gibt es  duschen', 'GIBT ES DUSCHEN?!']) assert.equal((await ev({ kind: 'miss', question: q })).status, 204)
    assert.equal((await ev({ kind: 'miss', question: 'Wo finde ich Max Mustermann?' })).status, 204)
    const f = await stats()
    assert.deepEqual(f.faq.misses.map((m) => [m.question, m.n]), [['gibt es duschen', 3]])
    assert.equal((await api('DELETE', '/api/admin/festivals/nordlicht/analytics/faq-misses', A, { question: 'Gibt es Duschen?' }, null)).status, 204)
    assert.deepEqual((await stats()).faq.misses, [])
    // the module switch also covers the bot statistics
    await api('PUT', '/api/admin/festivals/nordlicht/modules', A, { faqbot: false }, null)
    assert.equal((await ev({ kind: 'miss', question: 'Gibt es Duschen?' })).status, 403)
    await api('PUT', '/api/admin/festivals/nordlicht/modules', A, { faqbot: true }, null)
  })

  await test('festival chat: opt-in module, three flags hide, organizer deletes or restores', async () => {
    const A = 'test-admin-token'
    const N = 'nordlicht'
    const say = (g, text) => api('POST', '/api/festival-chat', g.token, { text }, N)
    const read = (g, since) => api('GET', '/api/festival-chat' + (since ? '?since=' + since : ''), g.token, undefined, N).then((r) => r.data)
    const people = []
    for (const name of ['Ola', 'Pia', 'Quinn', 'Rex']) people.push((await api('POST', '/api/guests', null, { nickname: name })).data)
    const [ola, pia, quinn, rex] = people
    // off until the organizer switches it on
    assert.equal((await say(ola, 'Hallo?')).status, 403)
    assert.equal((await api('PUT', '/api/admin/festivals/nordlicht/modules', A, { festivalchat: true }, null)).status, 200)
    assert.equal((await api('GET', '/api/festivals/nordlicht', null, undefined, null)).data.festival.modules.festivalchat, true)
    const nameless = (await api('POST', '/api/guests', null, {})).data
    assert.equal((await say(nameless, 'anon')).status, 403, 'a name is required to write')
    assert.equal((await say(ola, 'x'.repeat(301))).status, 400)
    const hello = (await say(ola, 'Wer kommt mit zum Pier?')).data
    const spam = (await say(rex, 'Kauft Tickets bei mir!!!')).data
    assert.equal(hello.from, 'me')
    const t0 = (await read(pia)).serverTime
    assert.deepEqual((await read(pia)).messages.map((m) => [m.name, m.text]), [['Ola', 'Wer kommt mit zum Pier?'], ['Rex', 'Kauft Tickets bei mir!!!']])
    // two flags are not enough in public, the third hides it from everyone but the author
    assert.equal((await api('POST', `/api/festival-chat/${spam.id}/flag`, ola.token, { category: 'spam', detail: 'Unverlangte Werbung' }, N)).data.hidden, false)
    assert.equal((await api('POST', `/api/festival-chat/${spam.id}/flag`, pia.token, { category: 'spam', detail: 'Unverlangte Werbung' }, N)).data.hidden, false)
    assert.equal((await api('POST', `/api/festival-chat/${spam.id}/flag`, quinn.token, { category: 'spam', detail: 'Unverlangte Werbung' }, N)).data.hidden, true)
    assert.equal((await api('POST', `/api/festival-chat/${spam.id}/flag`, rex.token, { category: 'spam', detail: 'Unverlangte Werbung' }, N)).status, 400, 'no flagging of own messages')
    const changed = (await read(pia, t0)).messages
    assert.deepEqual(changed.map((m) => [m.id, m.text, m.hidden]), [[spam.id, null, true]], 'incremental poll delivers the hide')
    assert.equal((await read(rex)).messages.find((m) => m.id === spam.id).text, 'Kauft Tickets bei mir!!!', 'the author still sees it')
    // organizer: hidden messages first; restore keeps it visible, delete removes the text for all
    const mod = (await api('GET', '/api/admin/festivals/nordlicht/chat', A, undefined, null)).data
    assert.deepEqual([mod[0].id, mod[0].flags, mod[0].hidden], [spam.id, 3, true])
    assert.equal((await api('POST', `/api/admin/festivals/nordlicht/chat/${spam.id}/restore`, A, { reason: 'Nach Prüfung: unerwünschte Werbung' }, null)).status, 204)
    assert.equal((await read(pia)).messages.find((m) => m.id === spam.id).text, 'Kauft Tickets bei mir!!!')
    assert.equal((await api('DELETE', `/api/admin/festivals/nordlicht/chat/${spam.id}`, A, { reason: 'Nach Prüfung: unerwünschte Werbung' }, null)).status, 204)
    const gone = (await read(rex)).messages.find((m) => m.id === spam.id)
    assert.deepEqual([gone.text, gone.deleted], [null, true])
    // authors delete their own, not others'
    assert.equal((await api('DELETE', `/api/festival-chat/${hello.id}`, pia.token, undefined, N)).status, 403)
    assert.equal((await api('DELETE', `/api/festival-chat/${hello.id}`, ola.token, undefined, N)).status, 204)
    // another festival never sees it
    assert.equal((await api('GET', '/api/festival-chat', ola.token, undefined, 'realm-open-air')).status, 403)
    await api('PUT', '/api/admin/festivals/nordlicht/modules', A, {}, null)
    assert.equal((await say(ola, 'noch da?')).status, 403, 'switching it off again closes the chat')
  })

  await test('moderation (Welle 7b): categories, private crew scope, mandatory reasons, audit and author decisions', async () => {
    const A = 'test-admin-token', N = 'nordlicht'
    const [author, reporter, outsider] = [await newGuest('Autor'), await newGuest('Meldend'), await newGuest('Außen')]
    const c = (await api('POST', '/api/crews', author.token, { name: 'Privat' }, N)).data
    await joinApproved(author, reporter, c, N)
    const privateMsg = (await api('POST', `/api/crews/${c.id}/messages`, author.token, { text: 'Nicht gemeldet und privat' }, N)).data
    const msg = (await api('POST', `/api/crews/${c.id}/messages`, author.token, { text: 'Zu prüfender Inhalt' }, N)).data
    const flag = `/api/crews/${c.id}/messages/${msg.id}/flag`
    assert.equal((await api('POST', flag, outsider.token, { category: 'spam' }, N)).status, 404, 'unrelated guests cannot discover crew content')
    assert.equal((await api('POST', flag, reporter.token, {}, N)).status, 400)
    assert.equal((await api('POST', flag, reporter.token, { category: 'invented' }, N)).status, 400)
    assert.equal((await api('POST', flag, reporter.token, { category: 'harassment', detail: 'Konkrete Drohung' }, N)).status, 200)
    const list = (await api('GET', `/api/admin/festivals/${N}/chat?kind=crew`, A, undefined, null)).data
    assert.ok(!list.some((r) => r.id === privateMsg.id), 'unreported private messages must never be listed')
    assert.deepEqual(list.find((r) => r.id === msg.id).reasons.map((r) => [r.category, r.detail]), [['harassment', 'Konkrete Drohung']])
    const remove = `/api/admin/festivals/${N}/chat/${msg.id}?kind=crew`
    assert.equal((await api('DELETE', remove, A, {}, null)).status, 400)
    assert.equal((await api('DELETE', remove, A, { reason: '   ' }, null)).status, 400)
    assert.equal((await api('DELETE', remove, reporter.token, { reason: 'Keine Berechtigung' }, null)).status, 401)
    assert.equal((await api('DELETE', `/api/admin/festivals/realm-open-air/chat/${msg.id}?kind=crew`, A, { reason: 'Falsches Festival' }, null)).status, 404)
    assert.equal((await api('DELETE', `/api/admin/festivals/${N}/chat/${privateMsg.id}?kind=crew`, A, { reason: 'Nicht gemeldet' }, null)).status, 404)
    const keep = `/api/admin/festivals/${N}/chat/${msg.id}/restore?kind=crew`
    assert.equal((await api('POST', keep, A, { reason: 'Nach Prüfung zunächst beibehalten' }, null)).status, 204)
    const reason = 'Drohung nach Prüfung entfernt; Verstoß gegen die Community-Regeln.'
    assert.equal((await api('DELETE', remove, A, { reason }, null)).status, 204)
    const own = (await api('GET', `/api/crews/${c.id}`, author.token, undefined, N)).data.messages.find((r) => r.id === msg.id)
    assert.deepEqual([own.deleted, own.text, own.moderationReason], [true, null, reason])
    const other = (await api('GET', `/api/crews/${c.id}`, reporter.token, undefined, N)).data.messages.find((r) => r.id === msg.id)
    assert.equal(other.moderationReason, undefined, 'author reason is not exposed to other crew members')
    const log = (await api('GET', `/api/admin/audit?festival=${N}`, A, undefined, null)).data
    assert.ok(log.some((r) => r.action === `remove crew/${msg.id}` && r.reason === reason))
    await api('POST', `/api/crews/${c.id}/leave`, author.token, undefined, N)
    const decisions = (await api('GET', '/api/me/moderation', author.token, undefined, N)).data
    assert.ok(decisions.some((r) => r.targetId === msg.id && r.reason === reason), 'decision survives leaving the crew')
    assert.ok(!(await api('GET', '/api/me/moderation', reporter.token, undefined, N)).data.some((r) => r.targetId === msg.id))
    assert.ok(!(await api('GET', '/api/me/moderation', author.token)).data.some((r) => r.targetId === msg.id), 'decisions are festival-scoped')

    const report = (await api('POST', '/api/reports', author.token, { title: 'Unzutreffende Meldung' }, N)).data
    assert.equal((await api('POST', `/api/reports/${report.id}/flag`, reporter.token, {}, N)).status, 400)
    assert.equal((await api('POST', `/api/reports/${report.id}/flag`, reporter.token, { category: 'other', detail: 'Bitte prüfen' }, N)).status, 204)
    assert.equal((await api('POST', `/api/reports/${report.id}/flag`, reporter.token, { category: 'other' })).status, 404, 'foreign festival report is not reachable')
    const reports = (await api('GET', `/api/admin/festivals/${N}/reports`, A, undefined, null)).data
    assert.equal(reports.find((r) => r.id === report.id).reasons[0].detail, 'Bitte prüfen')
    assert.equal((await api('DELETE', `/api/admin/festivals/${N}/reports/${report.id}`, A, {}, null)).status, 400)
    assert.equal((await api('POST', `/api/admin/festivals/${N}/reports/${report.id}/review`, A, { reason: 'Prüfung ohne Beanstandung' }, null)).status, 204)
    const reviewed = async () => (await api('GET', `/api/admin/festivals/${N}/reports`, A, undefined, null)).data.find((r) => r.id === report.id).reviewed
    assert.equal(await reviewed(), true)
    await api('POST', `/api/reports/${report.id}/flag`, reporter.token, { category: 'other' }, N)
    assert.equal(await reviewed(), true, 'duplicate report does not reopen a completed review')
    await api('POST', `/api/reports/${report.id}/flag`, outsider.token, { category: 'illegal', detail: 'Neue konkrete Hinweise' }, N)
    assert.equal(await reviewed(), false, 'a new reporter reopens the review')
    assert.equal((await api('DELETE', `/api/admin/festivals/${N}/reports/${report.id}`, A, { reason: 'Nach erneuter Prüfung sachlich falsch' }, null)).status, 204)
    assert.equal((await api('PUT', `/api/reports/${report.id}/vote`, reporter.token, { kind: 'still' }, N)).status, 404, 'removed report cannot be revived')
    assert.ok(!(await api('GET', '/api/reports', reporter.token, undefined, N)).data.some((r) => r.id === report.id))
    assert.ok((await api('GET', '/api/me/moderation', author.token, undefined, N)).data.some((r) => r.targetId === report.id && r.action === 'remove'))

    assert.equal((await api('PUT', '/api/admin/festivals/nordlicht/modules', A, { festivalchat: true }, null)).status, 200)
    const publicMsg = (await api('POST', '/api/festival-chat', author.token, { text: 'Öffentlich zu prüfen' }, N)).data
    assert.equal((await api('POST', `/api/festival-chat/${publicMsg.id}/flag`, reporter.token, {}, N)).status, 400)
    assert.equal((await api('POST', `/api/festival-chat/${publicMsg.id}/flag`, reporter.token, { category: 'illegal', detail: 'Begründeter Verdacht' }, N)).status, 200)
    const publicRemove = `/api/admin/festivals/${N}/chat/${publicMsg.id}`
    assert.equal((await api('DELETE', publicRemove, A, {}, null)).status, 400)
    assert.equal((await api('DELETE', publicRemove, A, { reason: 'Nach Prüfung entfernt' }, null)).status, 204)
    const gone = (await api('GET', '/api/festival-chat', author.token, undefined, N)).data.messages.find((r) => r.id === publicMsg.id)
    assert.deepEqual([gone.text, gone.moderationReason], [null, 'Nach Prüfung entfernt'])
    assert.ok((await api('GET', '/api/me/moderation', author.token, undefined, N)).data.some((r) => r.targetId === publicMsg.id))
    await api('PUT', '/api/admin/festivals/nordlicht/modules', A, { festivalchat: false }, null)
    assert.ok((await api('GET', '/api/me/moderation', author.token, undefined, N)).data.some((r) => r.targetId === publicMsg.id), 'decisions remain accessible when the content module is disabled')
  })

  await test('English content: FAQ and announcements carry an optional English version', async () => {
    const A = 'test-admin-token'
    const put = (id, b) => api('PUT', `/api/admin/festivals/nordlicht/faq/${id}`, A, b, null)
    const de = { question: 'Gibt es Duschen?', answer: 'Ja, am Camping Nord, 2 € pro Dusche.', status: 'published' }
    assert.equal((await put('duschen', { ...de, en: { question: 'Are there showers?' } })).status, 400, 'question without answer')
    const ok = await put('duschen', { ...de, en: { question: 'Are there showers?', answer: 'Yes, at camping north, €2 per shower.', keywords: 'shower wash' } })
    assert.equal(ok.status, 200)
    assert.deepEqual(ok.data.en, { question: 'Are there showers?', answer: 'Yes, at camping north, €2 per shower.', keywords: 'shower wash' })
    const doc = (await api('GET', '/api/festivals/nordlicht', null, undefined, null)).data
    assert.equal(doc.faq.find((f) => f.id === 'duschen').en.question, 'Are there showers?')
    // German-only entries stay without `en`; clearing the English version removes it
    await put('duschen', de)
    assert.equal((await api('GET', '/api/festivals/nordlicht', null, undefined, null)).data.faq.find((f) => f.id === 'duschen').en, undefined)
    await api('DELETE', '/api/admin/festivals/nordlicht/faq/duschen', A, undefined, null)
    // announcements
    const a = (await api('POST', '/api/admin/announcements', A, { title: 'Einlass verschoben', titleEn: 'Entry delayed', bodyEn: 'Gates open at 13:00.' }, 'nordlicht')).data
    assert.deepEqual(a.en, { title: 'Entry delayed', body: 'Gates open at 13:00.' })
    const pub = (await api('GET', '/api/announcements', null, undefined, 'nordlicht')).data.find((x) => x.id === a.id)
    assert.deepEqual([pub.title, pub.en.title], ['Einlass verschoben', 'Entry delayed'])
    const patched = (await api('PATCH', `/api/admin/announcements/${a.id}`, A, { titleEn: null }, 'nordlicht')).data
    assert.equal(patched.en, undefined)
    await api('DELETE', `/api/admin/announcements/${a.id}`, A, undefined, 'nordlicht')
  })

  await test('privacy (audit F03): revoking and deleting always works – module off or festival archived; old consent never revives', async () => {
    const A = 'test-admin-token'
    const N = 'nordlicht'
    const mods = (m) => api('PUT', '/api/admin/festivals/nordlicht/modules', A, m, null)
    const owner = (await api('POST', '/api/guests', null, { nickname: 'Owner' })).data
    const mate = (await api('POST', '/api/guests', null, { nickname: 'Mate' })).data
    const c = (await api('POST', '/api/crews', owner.token, { name: 'Privat' }, N)).data
    await joinApproved(owner, mate, c, N)
    const share = (g, on) => api('PUT', `/api/crews/${c.id}/location`, g.token, { share: on, location: on ? 'pier' : null }, N)
    const sharing = async () => (await api('GET', `/api/crews/${c.id}`, owner.token, undefined, N)).data.members.find((m) => m.nickname === 'Mate').sharing
    assert.equal((await share(mate, true)).status, 200)
    assert.equal(await sharing(), true)
    assert.equal((await api('PUT', '/api/me/steps', mate.token, { day: 0, total: 9000 }, N)).status, 200)

    // module off: revoking and deleting still work, sharing anew does not
    assert.equal((await mods({ location: false, steps: false })).status, 200)
    assert.equal((await share(mate, false)).status, 200, 'share:false must work with the module off')
    assert.equal((await share(mate, true)).status, 403)
    assert.equal((await api('DELETE', '/api/me/steps', mate.token, undefined, N)).status, 204, 'deleting steps must work with the module off')
    // switching a module off ends existing consent: share again, switch off, switch on → not sharing
    await mods({})
    await share(mate, true)
    await api('PUT', '/api/me/steps', mate.token, { day: 0, total: 1234 }, N)
    await mods({ location: false, steps: false })
    await mods({})
    assert.equal(await sharing(), false, 'reactivating the module must not revive the old consent')
    const steps = (await api('GET', `/api/crews/${c.id}`, owner.token, undefined, N)).data.members.find((m) => m.nickname === 'Mate').steps
    assert.deepEqual(steps, [], 'step totals are deleted when the module is switched off')

    // archived festival: revoke and leave still work, sharing does not
    await share(mate, true)
    assert.equal((await api('PATCH', '/api/admin/festivals/nordlicht', A, { status: 'archived' }, null)).status, 200)
    assert.equal((await share(mate, true)).status, 403)
    assert.equal((await share(mate, false)).status, 200, 'share:false must work in an archived festival')
    assert.equal((await api('DELETE', '/api/me/steps', mate.token, undefined, N)).status, 204)
    assert.equal((await api('POST', `/api/crews/${c.id}/leave`, mate.token, undefined, N)).status, 204, 'leaving must work in an archived festival')
    // going live again needs the checklist (audit D10): earlier tests replaced Nordlicht's map, so restore its essentials
    await api('PUT', '/api/admin/festivals/nordlicht/map', A, { baseRevision: await mapVersion('nordlicht'), pois: [{ id: 'en1', cat: 'entrance', name: 'Eingang Hafenspitze', x: 120, y: 120 }, { id: 'md1', cat: 'medical', name: 'Sanität am Hafentor', x: 160, y: 200 }] }, null)
    await api('PUT', '/api/admin/festivals/nordlicht/faq/sanitaet', A, { question: 'Wo ist die Sanität?', answer: 'Am Hafentor, rund um die Uhr besetzt.', category: 'Sicherheit', status: 'published' }, null)
    assert.equal((await publish('nordlicht')).status, 200)
    await api('DELETE', '/api/admin/festivals/nordlicht/faq/sanitaet', A, undefined, null)
  })

  await test('crew safety (audit F05): a removed person cannot get back in with a fresh profile and the old code', async () => {
    const N = 'nordlicht'
    const guest = newGuest
    const [owner, mate, troll] = [await guest('Ole'), await guest('Mia'), await guest('Tom')]
    const c = (await api('POST', '/api/crews', owner.token, { name: 'Sicher' }, N)).data
    await joinApproved(owner, mate, c, N)
    await joinApproved(owner, troll, c, N)
    const removed = await api('DELETE', `/api/crews/${c.id}/members/${troll.id}`, owner.token, undefined, N)
    assert.equal(removed.status, 200)
    assert.notEqual(removed.data.code, c.code, 'removing someone renews the invite code')
    // the same person with a brand-new profile and the old link: not found
    const again = await guest('Tom2')
    assert.equal((await api('POST', '/api/crews/join', again.token, { code: c.code }, N)).status, 404)
    // with approval switched off and the code leaked anyway, the owner can still renew it by hand
    assert.equal((await api('PATCH', `/api/crews/${c.id}`, mate.token, { approveJoins: false }, N)).status, 403)
    assert.equal((await api('PATCH', `/api/crews/${c.id}`, owner.token, { approveJoins: false }, N)).status, 200)
    const direct = await api('POST', '/api/crews/join', again.token, { code: removed.data.code }, N)
    assert.equal(direct.data.pending, false)
    const fresh = (await api('POST', `/api/crews/${c.id}/code`, owner.token, undefined, N)).data.code
    assert.equal((await api('POST', '/api/crews/join', troll.token, { code: removed.data.code }, N)).status, 404)
    // join requests: only the owner sees them, without plan or location; declining bans and renews
    await api('PATCH', `/api/crews/${c.id}`, owner.token, { approveJoins: true }, N)
    const stranger = await guest('Fremd')
    assert.equal((await api('POST', '/api/crews/join', stranger.token, { code: fresh }, N)).data.pending, true)
    const seenBy = async (g) => (await api('GET', `/api/crews/${c.id}`, g.token, undefined, N)).data.members.find((m) => m.id === stranger.id)
    assert.equal(await seenBy(mate), undefined)
    assert.deepEqual(await seenBy(owner), { id: stranger.id, nickname: 'Fremd', color: stranger.color, pending: true, sharing: false, location: null, locationAt: null, plan: [], steps: [] })
    assert.equal((await api('DELETE', `/api/crews/${c.id}/members/${stranger.id}`, owner.token, undefined, N)).status, 200)
    assert.equal((await api('POST', '/api/crews/join', stranger.token, { code: fresh }, N)).status, 404)
  })

  await test('crew safety (audit F09): when the owner leaves or deletes the profile, the longest member takes over', async () => {
    const N = 'nordlicht'
    const guest = newGuest
    const [a, b, d, p] = [await guest('Ann'), await guest('Bo'), await guest('Dan'), await guest('Pia')]
    const c = (await api('POST', '/api/crews', a.token, { name: 'Erbe' }, N)).data
    await joinApproved(a, b, c, N)
    await joinApproved(a, d, c, N)
    await api('POST', '/api/crews/join', p.token, { code: c.code }, N) // still pending: never becomes owner
    assert.equal((await api('POST', `/api/crews/${c.id}/leave`, a.token, undefined, N)).status, 204)
    const s = (await api('GET', `/api/crews/${c.id}`, b.token, undefined, N)).data
    assert.equal(s.owner, b.id)
    // the new owner can moderate; deleting the profile hands over again
    assert.equal((await api('POST', `/api/crews/${c.id}/members/${p.id}/approve`, b.token, undefined, N)).status, 204)
    assert.equal((await api('DELETE', '/api/me', b.token, undefined, N)).status, 204)
    assert.equal((await api('GET', `/api/crews/${c.id}`, d.token, undefined, N)).data.owner, d.id)
    // a pending request alone does not keep a crew alive
    const solo = (await api('POST', '/api/crews', d.token, { name: 'Allein' }, N)).data
    const q = await guest('Quinn')
    await api('POST', '/api/crews/join', q.token, { code: solo.code }, N)
    await api('POST', `/api/crews/${solo.id}/leave`, d.token, undefined, N)
    assert.equal((await api('GET', `/api/crews/${solo.id}`, q.token, undefined, N)).status, 404)
  })

  await test('community reports (audit F06): own votes do not count, others cannot retire a report, only the organizer verifies', async () => {
    const A = 'test-admin-token'
    const N = 'nordlicht'
    const guest = newGuest
    const [rep, x, y] = [await guest('Rita'), await guest('Xa'), await guest('Yo')]
    const r = (await api('POST', '/api/reports', rep.token, { title: 'Sanität überlastet' }, N)).data
    const get = async () => (await api('GET', '/api/reports', x.token, undefined, N)).data.find((z) => z.id === r.id)
    // the old trick: reporter + own vote + one more profile looked "confirmed"
    await api('PUT', `/api/reports/${r.id}/vote`, rep.token, { kind: 'still' }, N)
    await api('PUT', `/api/reports/${r.id}/vote`, x.token, { kind: 'still' }, N)
    assert.deepEqual([(await get()).confirms, (await get()).source], [2, 'unconfirmed'])
    // two other profiles saying "fixed" no longer end someone else's report
    await api('PUT', `/api/reports/${r.id}/vote`, x.token, { kind: 'fixed' }, N)
    await api('PUT', `/api/reports/${r.id}/vote`, y.token, { kind: 'fixed' }, N)
    assert.equal((await get()).fixedVotes, 2)
    // the organizer verifies (→ official) or ends it
    assert.equal((await api('PUT', `/api/admin/festivals/nordlicht/reports/${r.id}`, x.token, { verified: true }, null)).status, 401)
    assert.equal((await api('PUT', `/api/admin/festivals/nordlicht/reports/${r.id}`, A, { verified: true }, null)).status, 200)
    assert.equal((await get()).source, 'official')
    const list = (await api('GET', '/api/admin/festivals/nordlicht/reports', A, undefined, null)).data
    assert.deepEqual(list.find((z) => z.id === r.id).verified, true)
    assert.equal((await api('DELETE', `/api/admin/festivals/nordlicht/reports/${r.id}`, A, { reason: 'Nach Prüfung: unerwünschte Werbung' }, null)).status, 204)
    assert.equal(await get(), undefined)
  })

  await test('festival WLAN (audit F08): 300 visitors behind one IP all get a profile; an abuser without proof of work is stopped', async () => {
    const signup = (ip, body) => fetch(BASE + '/api/guests', { method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify(body) }).then(async (r) => ({ status: r.status, data: await r.json() }))
    const zero = (buf) => { let n = 0; for (const b of buf) { if (b === 0) { n += 8; continue } return n + Math.clz32(b) - 24 } return n }
    const solve = ({ id, bits }) => { for (let nonce = 0; ; nonce++) if (zero(createHash('sha256').update(`${id}:${nonce}`).digest()) >= bits) return nonce }
    // like the app: sign up, and if the network is busy, solve the challenge and send again
    const visitor = async (ip, n) => {
      let r = await signup(ip, { nickname: 'V' + n })
      if (r.status === 429 && r.data.challenge) r = await signup(ip, { nickname: 'V' + n, challenge: { id: r.data.challenge.id, nonce: solve(r.data.challenge) } })
      return r
    }
    const results = []
    for (let i = 0; i < 300; i += 25) results.push(...(await Promise.all(Array.from({ length: 25 }, (_, k) => visitor('203.0.113.7', i + k)))))
    assert.deepEqual(results.filter((r) => r.status !== 201).map((r) => r.status), [], 'every visitor behind the shared IP gets a profile')
    // the old limit locked out visitor 21; now the first 60 need nothing at all
    // abuser on another address, scripting sign-ups without solving anything: stopped after the free quota
    // the quota counts per fixed 10-minute window: start the abuse run well inside one, so a window change cannot reset it
    const left = 10 * 60_000 - (Date.now() % (10 * 60_000))
    if (left < 60_000) await new Promise((r) => setTimeout(r, left + 500))
    const abuse = []
    for (let i = 0; i < 70; i++) abuse.push((await signup('198.51.100.9', { nickname: 'Bot' })).status)
    assert.equal(abuse.filter((s) => s === 201).length, 60)
    assert.ok(abuse.slice(60).every((s) => s === 429))
    // a wrong answer or a reused challenge does not count
    const ch = (await signup('198.51.100.9', {})).data.challenge
    assert.ok(ch.bits >= 12)
    assert.equal((await signup('198.51.100.9', { challenge: { id: ch.id, nonce: -1 } })).status, 429)
    assert.equal((await signup('198.51.100.9', { challenge: { id: ch.id, nonce: solve(ch) } })).status, 429, 'a challenge is single-use')
    // the visitors behind the WLAN were not affected by the abuser
    assert.equal((await visitor('203.0.113.7', 999)).status, 201)
  })

  await test('organizer accounts (audit F01): an admin of festival A reaches nothing of festival B; 2FA, sessions, change log', async () => {
    const A = 'test-admin-token'
    const R = 'realm-open-air'
    const unb32 = (s) => { let bits = 0, val = 0; const out = []; for (const ch of s) { val = (val << 5) | 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(ch); bits += 5; if (bits >= 8) { out.push((val >>> (bits - 8)) & 255); bits -= 8 } } return Buffer.from(out) }
    const code = (secret, step = Math.floor(Date.now() / 30000)) => {
      const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(step))
      const h = createHmac('sha1', unb32(secret)).update(msg).digest(); const o = h[h.length - 1] & 15
      return String((((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3]) % 1e6).padStart(6, '0')
    }
    // the platform key invites an organizer for one festival only
    assert.equal((await api('POST', '/api/admin/invites', A, { email: 'ohne@festival.de' }, null)).status, 400)
    const inv = (await api('POST', '/api/admin/invites', A, { email: 'Ola@Realm.de', festival: R }, null)).data
    assert.equal((await api('POST', '/api/auth/accept', null, { token: inv.token, name: 'Ola', password: 'zu-kurz' }, null)).status, 400)
    const acc = await api('POST', '/api/auth/accept', null, { token: inv.token, name: 'Ola', password: 'ein-sehr-langes-passwort' }, null)
    assert.equal(acc.status, 201)
    assert.equal((await api('POST', '/api/auth/accept', null, { token: inv.token, name: 'Ola', password: 'ein-sehr-langes-passwort' }, null)).status, 404, 'invites are single-use')
    let ola = acc.data.token
    // nothing works until the authenticator app is set up
    const blocked = await api('GET', '/api/admin/festivals', ola, undefined, null)
    assert.deepEqual([blocked.status, blocked.data.mfa], [403, 'setup'])
    const { secret, uri } = (await api('POST', '/api/admin/totp/setup', ola, undefined, null)).data
    assert.match(uri, /^otpauth:\/\/totp\/Realm:ola%40realm\.de\?secret=/)
    assert.equal((await api('POST', '/api/admin/totp/enable', ola, { code: '000000' }, null)).status, 400)
    const s0 = Math.floor(Date.now() / 30000) // the step used for the setup (fixed, so a step change mid-test cannot flake)
    assert.equal((await api('POST', '/api/admin/totp/enable', ola, { code: code(secret, s0) }, null)).status, 200)
    // festival A only: the list, writes, drafts and festival-scoped routes of B do not exist for Ola
    assert.deepEqual((await api('GET', '/api/admin/festivals', ola, undefined, null)).data.map((f) => f.slug), [R])
    const draftUrl = `/api/admin/festivals/${R}/map-draft`
    const baseRevision = await mapVersion(R, ola)
    const draft = { revision: null, baseRevision, content: { version: 1, data: { drawing: [{ x: 10, y: 20 }] } } }
    const first = await api('PUT', draftUrl, ola, draft, null)
    assert.equal(first.status, 200)
    assert.equal((await api('PUT', draftUrl, ola, draft, null)).status, 409)
    assert.equal((await api('GET', draftUrl, A, undefined, null)).data.draft, null)
    assert.equal((await api('PUT', draftUrl, A, draft, null)).status, 403)
    assert.equal((await api('GET', '/api/admin/festivals/nordlicht/map-draft', ola, undefined, null)).status, 404)
    const next = await api('PUT', draftUrl, ola, { ...draft, revision: first.data.revision }, null)
    assert.equal(next.status, 200)
    assert.equal((await api('DELETE', draftUrl, ola, first.data, null)).status, 409)
    const privateCopy = await api('GET', draftUrl, ola, undefined, null)
    assert.match(privateCopy.headers.get('cache-control'), /no-store/)
    assert.deepEqual(privateCopy.data.draft.content, draft.content)
    assert.equal(await mapVersion(R, ola), baseRevision)
    assert.equal((await api('DELETE', draftUrl, ola, next.data, null)).status, 204)
    assert.equal((await api('GET', draftUrl, ola, undefined, null)).data.draft, null)
    assert.equal((await api('PUT', draftUrl, ola, { ...draft, revision: next.data.revision }, null)).status, 409)
    const restored = await api('PUT', draftUrl, ola, draft, null)
    const mapUrl = `/api/admin/festivals/${R}/map`
    const snapshot = (await api('GET', `/api/festivals/${R}`, ola, undefined, null)).data
    const change = { baseRevision, draftRevision: restored.data.revision, siteMap: snapshot.festival.siteMap }
    assert.equal((await api('PUT', mapUrl, ola, { ...change, baseRevision: baseRevision + 1 }, null)).status, 409)
    assert.equal((await api('GET', draftUrl, ola, undefined, null)).data.draft.revision, restored.data.revision)
    assert.equal((await api('PUT', mapUrl, ola, change, null)).status, 200)
    assert.equal((await api('GET', draftUrl, ola, undefined, null)).data.draft, null)
    const expired = await api('PUT', draftUrl, ola, { ...draft, baseRevision: baseRevision + 1 }, null)
    assert.equal(expired.status, 200)
    await run(['d1', 'execute', 'realm', '--local', '--persist-to', persist, '--command', 'UPDATE map_drafts SET updated_at = 0'])
    assert.equal((await api('GET', draftUrl, ola, undefined, null)).data.draft, null)
    assert.equal((await api('PUT', draftUrl, ola, { ...draft, baseRevision: baseRevision + 1 }, null)).status, 200)
    assert.equal((await api('PUT', `/api/admin/festivals/${R}/faq/ola-test`, ola, { question: 'Gibt es Pfand?', answer: 'Ja, 2 Euro.', category: 'Allgemein', status: 'draft' }, null)).status, 200)
    for (const [m, path, b, f] of [
      ['GET', '/api/admin/festivals/nordlicht/chat?kind=crew', undefined, null],
      ['DELETE', '/api/admin/festivals/nordlicht/chat/example?kind=crew', { reason: 'Nicht zuständig' }, null],
      ['GET', '/api/admin/festivals/nordlicht/reports', undefined, null],
      ['GET', '/api/admin/festivals/nordlicht/faq', undefined, null],
      ['PUT', '/api/admin/festivals/nordlicht/faq/x', { question: 'Gekapert?', answer: 'Nein.', category: 'Allgemein' }, null],
      ['PATCH', '/api/admin/festivals/nordlicht', { status: 'archived' }, null],
      ['POST', '/api/admin/announcements', { title: 'Fremd' }, 'nordlicht'],
      ['GET', '/api/festivals/geheim', undefined, null],
      ['GET', '/api/admin/audit?festival=nordlicht', undefined, null],
      ['POST', '/api/admin/invites', { email: 'x@y.de', festival: 'nordlicht' }, null],
    ]) assert.equal((await api(m, path, ola, b, f)).status, 404, `${m} ${path} must not exist for Ola`)
    assert.equal((await api('POST', '/api/admin/invites', ola, { email: 'boss@y.de', role: 'platform' }, null)).status, 403)
    assert.equal((await api('PUT', '/api/admin/platform/legal', ola, { imprint: 'Gekapert' }, null)).status, 403)
    // the change log names who did what
    const log = (await api('GET', `/api/admin/audit?festival=${R}`, ola, undefined, null)).data
    assert.deepEqual([log[0].by, log[0].action], ['Ola', `PUT /api/admin/festivals/${R}/faq/ola-test`])
    // a second login needs password + a fresh code; a code cannot be used twice
    assert.equal((await api('POST', '/api/auth/login', null, { email: 'ola@realm.de', password: 'falsch-falsch-falsch' }, null)).status, 401)
    const login = (await api('POST', '/api/auth/login', null, { email: 'ola@realm.de', password: 'ein-sehr-langes-passwort' }, null)).data
    assert.equal(login.mfa, 'verify')
    assert.equal((await api('GET', '/api/admin/festivals', login.token, undefined, null)).status, 403)
    assert.equal((await api('POST', '/api/auth/totp', login.token, { code: code(secret, s0) }, null)).status, 401, 'the code used for the setup is spent')
    assert.equal((await api('POST', '/api/auth/totp', login.token, { code: code(secret, s0 + 1) }, null)).status, 200)
    assert.equal((await api('GET', '/api/admin/festivals', login.token, undefined, null)).status, 200)
    // sessions: listed, and revoking one ends it at once
    const sessions = (await api('GET', '/api/admin/sessions', login.token, undefined, null)).data
    assert.equal(sessions.length, 2)
    const other = sessions.find((x) => !x.current)
    assert.equal((await api('DELETE', `/api/admin/sessions/${other.id}`, login.token, undefined, null)).status, 204)
    assert.equal((await api('GET', '/api/admin/festivals', ola, undefined, null)).status, 401)
    ola = login.token
    // access taken away or account disabled: effective with the next request
    const olaId = (await api('GET', '/api/admin/me', ola, undefined, null)).data.id
    assert.equal((await api('DELETE', `/api/admin/accounts/${olaId}/festivals/${R}`, A, undefined, null)).status, 204)
    assert.equal((await api('GET', `/api/admin/festivals/${R}/faq`, ola, undefined, null)).status, 404)
    assert.equal((await api('DELETE', `/api/admin/accounts/${olaId}`, ola, undefined, null)).status, 403)
    assert.equal((await api('DELETE', `/api/admin/accounts/${olaId}`, A, undefined, null)).status, 204)
    assert.equal((await api('GET', '/api/admin/me', ola, undefined, null)).status, 401)
    assert.equal((await api('POST', '/api/auth/login', null, { email: 'ola@realm.de', password: 'ein-sehr-langes-passwort' }, null)).status, 401)
  })

  await test('data lifecycle (audit F12): retention periods are enforced by the hourly job; activity keeps a profile', async () => {
    const N = 'nordlicht'
    const sql = (q) => run(['d1', 'execute', 'realm', '--local', '--persist-to', persist, '--command', q])
    const [old, active, mate] = [await newGuest('Alt'), await newGuest('Aktiv'), await newGuest('Mate')]
    const c = (await api('POST', '/api/crews', active.token, { name: 'Fristen' }, N)).data
    await joinApproved(active, mate, c, N)
    const solo = (await api('POST', '/api/crews', old.token, { name: 'Verlassen' }, N)).data
    const oldMsg = (await api('POST', `/api/crews/${c.id}/messages`, mate.token, { text: 'vor langer Zeit' }, N)).data
    const newMsg = (await api('POST', `/api/crews/${c.id}/messages`, mate.token, { text: 'gerade eben' }, N)).data
    await api('POST', `/api/crews/${c.id}/meetups`, active.token, { place: 'Kai', day: 0, min: 1200, note: 'alt' }, N)
    await api('PUT', '/api/me/steps', mate.token, { day: 0, total: 5000 }, N)
    const day = 86_400_000
    const now = Date.now()
    // 181 days without activity for "Alt" and – so far – for "Aktiv"; 61-day-old message, meetup and steps
    await sql(`UPDATE guests SET last_seen = ${now - 181 * day} WHERE id IN ('${old.id}', '${active.id}')`)
    await sql(`UPDATE messages SET created_at = ${now - 61 * day} WHERE id = '${oldMsg.id}'`)
    await sql(`UPDATE meetups SET created_at = ${now - 61 * day} WHERE crew_id = '${c.id}'`)
    await sql(`UPDATE steps SET synced_at = ${now - 61 * day} WHERE guest_id = '${mate.id}'`)
    // "Aktiv" opens the app once: that counts as activity and keeps the profile
    assert.equal((await api('GET', '/api/me', active.token, undefined, N)).status, 200)
    assert.equal((await fetch(`${BASE}/__scheduled?cron=17+*+*+*+*`)).status, 200)
    assert.equal((await api('GET', '/api/me', old.token, undefined, N)).status, 401, 'inactive profile deleted')
    assert.equal((await api('GET', '/api/me', active.token, undefined, N)).status, 200, 'active profile kept')
    const st = (await api('GET', `/api/crews/${c.id}`, active.token, undefined, N)).data
    assert.deepEqual(st.messages.map((m) => m.id), [newMsg.id], 'only the old message is gone')
    assert.deepEqual(st.meetups, [])
    assert.deepEqual(st.members.find((m) => m.id === mate.id).steps, [])
    // the crew that only "Alt" belonged to went with the profile
    const rows = await fetch(`${BASE}/api/crews/join`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Festival': N, Authorization: 'Bearer ' + mate.token }, body: JSON.stringify({ code: solo.code }) })
    assert.equal(rows.status, 404)
  })

  await test('time model (audit F15): festival time zone; the same night limits for import and live changes', async () => {
    const A = 'test-admin-token'
    assert.equal((await api('GET', '/api/festivals/nordlicht', null, undefined, null)).data.festival.timezone, 'Europe/Berlin')
    assert.equal((await api('PATCH', '/api/admin/festivals/nordlicht', A, { timezone: 'Mars/Olympus' }, null)).status, 400)
    assert.equal((await api('PATCH', '/api/admin/festivals/nordlicht', A, { timezone: 'Europe/Lisbon' }, null)).status, 200)
    assert.equal((await api('GET', '/api/festivals/nordlicht', null, undefined, null)).data.festival.timezone, 'Europe/Lisbon')
    await api('PATCH', '/api/admin/festivals/nordlicht', A, { timezone: 'Europe/Berlin' }, null)
    // live changes: start before 06:00 next morning (< 30:00), end by 12:00 (36:00) – as in the import
    const change = (b) => api('PUT', '/api/admin/timetable/1-maduk', A, b, 'nordlicht')
    assert.equal((await change({ start: 29 * 60, end: 31 * 60 })).status, 200, 'a set from 05:00 to 07:00 is allowed')
    assert.equal((await change({ start: 30 * 60, end: 31 * 60 })).status, 400, '06:00 belongs to the next festival day')
    assert.equal((await change({ start: 30 * 60 - 60, end: 36 * 60 + 1 })).status, 400)
    await api('DELETE', '/api/admin/timetable/1-maduk', A, undefined, 'nordlicht')
  })

  await test('privacy: a location share expires on the server 2 h after it was last confirmed', async () => {
    const N = 'nordlicht'
    const a = (await api('POST', '/api/guests', null, { nickname: 'Tia' })).data
    const b = (await api('POST', '/api/guests', null, { nickname: 'Udo' })).data
    const c = (await api('POST', '/api/crews', a.token, { name: 'Ablauf' }, N)).data
    await joinApproved(a, b, c, N)
    await api('PUT', `/api/crews/${c.id}/location`, b.token, { share: true, location: 'werft' }, N)
    const udo = async () => (await api('GET', `/api/crews/${c.id}`, a.token, undefined, N)).data.members.find((m) => m.nickname === 'Udo')
    assert.deepEqual([(await udo()).sharing, (await udo()).location], [true, 'werft'])
    // age the share beyond 2 h directly in the local database
    await run(['d1', 'execute', 'realm', '--local', '--persist-to', persist, '--command', `UPDATE crew_members SET location_at = ${Date.now() - 121 * 60_000} WHERE crew_id = '${c.id}'`])
    assert.deepEqual([(await udo()).sharing, (await udo()).location], [false, null])
  })

  await test('modules: switched-off features are refused by the API, dependencies enforced', async () => {
    const A = 'test-admin-token'
    const N = 'nordlicht'
    const put = (body) => api('PUT', '/api/admin/festivals/nordlicht/modules', A, body, null)
    const nils = (await api('POST', '/api/guests', null, { nickname: 'Nils' })).data
    const nc = (await api('POST', '/api/crews', nils.token, { name: 'Kai' }, N)).data
    await api('POST', `/api/crews/${nc.id}/messages`, nils.token, { text: 'vorher' }, N)
    assert.equal((await put({ teleport: false })).status, 400)
    const conflict = await put({ crew: false, chat: true })
    assert.equal(conflict.status, 400)
    assert.match(conflict.data.error, /braucht „Crew & Freunde“/)
    // chat off: posting is refused and the snapshot carries no messages
    assert.deepEqual((await put({ chat: false })).data, { chat: false })
    assert.equal((await api('POST', `/api/crews/${nc.id}/messages`, nils.token, { text: 'nachher' }, N)).status, 403)
    assert.deepEqual((await api('GET', `/api/crews/${nc.id}`, nils.token, undefined, N)).data.messages, [])
    assert.equal((await api('GET', '/api/festivals/nordlicht', null, undefined, null)).data.festival.modules.chat, false)
    // crew off: everything crew-related is refused (chat/location/steps follow)
    await put({ crew: false, chat: false, location: false, steps: false, reports: false })
    assert.equal((await api('POST', '/api/crews', nils.token, { name: 'Neu' }, N)).status, 403)
    assert.equal((await api('PUT', '/api/me/steps', nils.token, { day: 0, total: 5 }, N)).status, 403)
    assert.equal((await api('GET', '/api/reports', nils.token, undefined, N)).status, 403)
    // the other festival is unaffected
    assert.equal((await api('GET', '/api/reports', nils.token)).status, 200)
    // back on: the old message is still there
    await put({})
    assert.equal((await api('GET', `/api/crews/${nc.id}`, nils.token, undefined, N)).data.messages[0].text, 'vorher')
  })

  await test('FAQ: drafts stay private, published entries travel with the festival, module switch', async () => {
    const A = 'test-admin-token'
    const base = '/api/admin/festivals/nordlicht/faq'
    assert.equal((await api('PUT', `${base}/einlass`, lea.token, { question: 'Wann ist Einlass?', answer: 'Ab 12 Uhr.' }, null)).status, 401)
    assert.equal((await api('PUT', `${base}/Einlass Nord`, A, { question: 'Wann?', answer: 'Ab 12 Uhr.' }, null)).status, 400)
    assert.equal((await api('PUT', `${base}/einlass`, A, { question: 'Wann ist Einlass?' }, null)).status, 400)
    const d = await api('PUT', `${base}/einlass`, A, { question: 'Wann ist Einlass?', answer: 'Ab 12 Uhr am Hafentor.', category: 'Einlass', source: 'Infoseite', status: 'draft' }, null)
    assert.equal(d.status, 200)
    let pub = (await api('GET', '/api/festivals/nordlicht', null, undefined, null)).data.faq
    assert.deepEqual(pub, [])
    await api('PUT', `${base}/einlass`, A, { question: 'Wann ist Einlass?', answer: 'Ab 12 Uhr am Hafentor.', category: 'Einlass', source: 'Infoseite', status: 'published' }, null)
    pub = (await api('GET', '/api/festivals/nordlicht', null, undefined, null)).data.faq
    assert.equal(pub.length, 1)
    assert.equal(pub[0].source, 'Infoseite')
    assert.ok(pub[0].updatedAt > 0)
    // the other festival keeps its own FAQ
    assert.ok(!(await api('GET', '/api/festivals/realm-open-air', null, undefined, null)).data.faq.some((f) => f.answer.includes('Hafentor')))
    // module off → no FAQ delivered
    await api('PUT', '/api/admin/festivals/nordlicht/modules', A, { faq: false, faqbot: false }, null)
    assert.deepEqual((await api('GET', '/api/festivals/nordlicht', null, undefined, null)).data.faq, [])
    await api('PUT', '/api/admin/festivals/nordlicht/modules', A, {}, null)
    assert.equal((await api('DELETE', `${base}/einlass`, A, undefined, null)).status, 204)
    assert.equal((await api('GET', `${base}`, A, undefined, null)).data.length, 0)
  })

  await test('CORS allows the web and Capacitor origins for preflight, success and errors only', async () => {
    const native = 'capacitor://localhost'
    const preflight = await fetch(BASE + '/api/me', {
      method: 'OPTIONS',
      headers: {
        Origin: native,
        'Access-Control-Request-Method': 'GET',
        'Access-Control-Request-Headers': 'authorization,content-type,x-festival',
      },
    })
    assert.equal(preflight.headers.get('access-control-allow-origin'), native)
    assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /authorization/i)
    assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /content-type/i)
    assert.match(preflight.headers.get('access-control-allow-headers') ?? '', /x-festival/i)

    const web = await api('GET', '/api/festivals/nordlicht', null, undefined, null, 'https://realm.app')
    assert.equal(web.status, 200)
    assert.equal(web.headers.get('access-control-allow-origin'), 'https://realm.app')

    const festival = await api('GET', '/api/festivals/nordlicht', null, undefined, null, native)
    assert.equal(festival.status, 200)
    assert.equal(festival.headers.get('access-control-allow-origin'), native)

    const unauthorized = await api('GET', '/api/me', null, undefined, null, native)
    assert.equal(unauthorized.status, 401)
    assert.equal(unauthorized.headers.get('access-control-allow-origin'), native)

    const untrusted = await api('GET', '/api/festivals/nordlicht', null, undefined, null, 'https://untrusted.example')
    assert.equal(untrusted.status, 200)
    assert.equal(untrusted.headers.get('access-control-allow-origin'), null)
  })

  console.log(`\n${passed} API tests passed`)
} catch (e) {
  console.error(e)
  process.exitCode = 1
} finally {
  try {
    process.kill(-server.pid)
  } catch {}
}
