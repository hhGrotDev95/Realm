import assert from 'node:assert/strict'
import { appLinksResponse, validAppLinksAppId } from '../src/appLinks.ts'

const appId = 'WWD3BX28GT.app.realm.festival'

assert.equal(validAppLinksAppId(appId), true)
for (const malformed of [undefined, '', 'app.realm.festival', 'WWD3BX28GT.com.example.app', 'WWD3BX28GT.app.realm.festival\n']) {
  assert.equal(validAppLinksAppId(malformed), false)
  const missing = appLinksResponse(malformed, 'GET')
  assert.equal(missing.status, 404)
  assert.match(missing.headers.get('content-type') ?? '', /^application\/json/)
  assert.deepEqual(await missing.json(), { error: 'App links are not configured' })
}

const response = appLinksResponse(appId, 'GET')
assert.equal(response.status, 200)
assert.match(response.headers.get('content-type') ?? '', /^application\/json/)
assert.match(response.headers.get('cache-control') ?? '', /public/)
assert.equal(response.headers.get('location'), null)
assert.deepEqual(await response.json(), {
  applinks: {
    details: [{
      appIDs: [appId],
      components: [
        { '#': '?*', exclude: true },
        { '/': '/', '?': { f: '??*', join: '????-????' } },
      ],
    }],
  },
})

const head = appLinksResponse(appId, 'HEAD')
assert.equal(head.status, 200)
assert.equal(await head.text(), '')
assert.equal(head.headers.get('content-length'), response.headers.get('content-length'))

console.log('✓ app links configuration and response')
