import assert from 'node:assert/strict'

const [origin, appId] = process.argv.slice(2)
if (!origin || !appId) throw new Error('Usage: node scripts/check-app-links.mjs <https-origin> <application-identifier>')
const base = new URL(origin)
assert.equal(base.protocol, 'https:')
assert.ok(!base.username && !base.password && base.pathname === '/' && !base.search && !base.hash)
const url = new URL('/.well-known/apple-app-site-association', base)
const get = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(20_000) })
assert.equal(get.status, 200, 'AASA must be public and must not redirect')
assert.match(get.headers.get('content-type') ?? '', /^application\/json(?:;|$)/i)
assert.equal(get.headers.get('location'), null)
const body = await get.text()
assert.ok(Buffer.byteLength(body) < 128 * 1024, 'AASA exceeds the supported size limit')
assert.deepEqual(JSON.parse(body), {
  applinks: { details: [{ appIDs: [appId], components: [
    { '#': '?*', exclude: true },
    { '/': '/', '?': { f: '??*', join: '????-????' } },
  ] }] },
})
const head = await fetch(url, { method: 'HEAD', redirect: 'manual', signal: AbortSignal.timeout(20_000) })
assert.equal(head.status, 200)
assert.match(head.headers.get('content-type') ?? '', /^application\/json(?:;|$)/i)
assert.equal(await head.text(), '')
console.log(`✓ Public AASA GET/HEAD, JSON, application identifier and invitation scope: ${base.origin}`)
