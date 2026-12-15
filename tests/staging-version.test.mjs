import assert from 'node:assert/strict'
import { test } from 'node:test'
import { verifyStagingVersion } from '../scripts/check-staging.mjs'

const origin = 'https://staging.example.test'
const current = 'a'.repeat(40)
const previous = 'b'.repeat(40)
const build = { environment: 'staging', commit: current, dirty: false, builtAt: '2026-12-15T10:00:00Z' }
const page = (commit = current, label = commit) =>
  `<title>Entwicklungsvorschau · realm-festival</title><a href="https://github.com/hhGrotDev95/Realm/commit/${commit}">${label}</a>`
const html = body => new Response(body, { headers: { 'Content-Type': 'text/html' } })

// Each attempt reads a new pair of responses. Only the version endpoints may be retried.
function probe(t, info, status, expected = current) {
  const reads = { info: 0, status: 0 }
  const waits = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    assert.equal(url.origin, origin)
    assert.equal(options.method, 'GET')
    assert.equal(options.redirect, 'error')
    if (url.pathname === '/build-info.json') return info(++reads.info)
    assert.equal(url.pathname, '/development')
    return status(++reads.status)
  })
  const result = verifyStagingVersion(origin, expected ?? undefined, {
    wait: async ms => waits.push(ms),
    log: () => {},
  })
  return { reads, waits, result }
}

test('accepts a matching clean build immediately', async t => {
  const { reads, waits, result } = probe(t, () => Response.json(build), () => html(page()))
  assert.deepEqual(await result, build)
  assert.deepEqual(reads, { info: 1, status: 1 })
  assert.deepEqual(waits, [])
})

for (const stale of ['metadata', 'page', 'both']) {
  test(`rereads both endpoints when ${stale} lag behind the deployment`, async t => {
    const { reads, waits, result } = probe(t,
      n => Response.json({ ...build, commit: n === 1 && stale !== 'page' ? previous : current }),
      n => html(page(n === 1 && stale !== 'metadata' ? previous : current)))
    assert.equal((await result).commit, current)
    assert.deepEqual(reads, { info: 2, status: 2 })
    assert.deepEqual(waits, [2000])
  })
}

test('rejects a persistent mismatch after five attempts', async t => {
  const { reads, waits, result } = probe(t,
    () => Response.json({ ...build, commit: previous }), () => html(page(previous)))
  await assert.rejects(result, /Build commit mismatch/)
  assert.deepEqual(reads, { info: 5, status: 5 })
  assert.deepEqual(waits, [2000, 4000, 8000, 16000])
})

test('without an expected commit, local dirty builds are allowed but mismatches fail immediately', async t => {
  const { waits, result } = probe(t, () => Response.json({ ...build, dirty: true }), () => html(page()), null)
  assert.equal((await result).dirty, true)
  assert.deepEqual(waits, [])
  const mismatch = probe(t, () => Response.json(build), () => html(page(previous)), null)
  await assert.rejects(mismatch.result, /does not match/)
  assert.deepEqual(mismatch.waits, [])
})

const failures = [
  ['wrong environment', () => Response.json({ ...build, environment: 'production' }), /environment/],
  ['dirty previous build', () => Response.json({ ...build, commit: previous, dirty: true }), /dirty/],
  ['invalid hash', () => Response.json({ ...build, commit: 'bad' }), /40-character/],
  ['malformed JSON', () => new Response('{', { headers: { 'Content-Type': 'application/json' } }), /invalid JSON/],
  ['HTTP error', () => new Response(null, { status: 503 }), /503/],
  ['network error', () => { throw new Error('connection reset') }, /connection reset/],
  ['unexpected title', null, /preview title/, () => html(page().replace('realm-festival', 'other'))],
  ['missing commit', null, /commit link/, () => html(page(current, ''))],
  ['inconsistent commit link', null, /commit link/, () => html(page(current, previous))],
]

for (const [label, info, error, status] of failures) {
  test(`stops immediately on ${label}`, async t => {
    const { waits, result } = probe(t, info ?? (() => Response.json(build)), status ?? (() => html(page())))
    await assert.rejects(result, error)
    assert.deepEqual(waits, [])
  })
}
