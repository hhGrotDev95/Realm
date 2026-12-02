import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { invitationCodeFromSearch, invitationInbox, invitationPath, parseInvitationUrl } from '../src/invitations.ts'
import { assertNativeLinkConfig } from '../scripts/ios-config.mjs'

const origin = 'https://realm-staging.heidlhannes95.workers.dev'
const first = { festival: 'winter-2027', code: 'ABCD-EFGH' }
const second = { festival: 'summer-2027', code: 'JKLM-NPQR' }
assert.deepEqual(parseInvitationUrl(origin + invitationPath(first), origin), first)
assert.deepEqual(parseInvitationUrl(origin + '/?join=ABCD-EFGH&f=winter-2027', origin), first)
for (const value of [
  null, {}, '', '/?f=winter-2027&join=ABCD-EFGH',
  origin.replace('https:', 'http:') + invitationPath(first),
  'https://other.test' + invitationPath(first),
  origin.replace('.workers.dev', '.workers.dev.evil.test') + invitationPath(first),
  origin.replace('https://', 'https://person@') + invitationPath(first),
  origin.replace('https://', 'https://@') + invitationPath(first),
  origin + '/admin?f=winter-2027&join=ABCD-EFGH',
  origin + invitationPath(first) + '#', origin + invitationPath(first) + '#admin',
  origin + '/?join=ABCD-EFGH', origin + '/?f=winter-2027',
  origin + invitationPath(first) + '&preview=1', origin + invitationPath(first) + '&f=summer-2027',
  origin + invitationPath(first) + '&join=JKLM-NPQR',
  origin + '/?f=x&join=ABCD-EFGH', origin + '/?f=UPPER&join=ABCD-EFGH',
  origin + '/?f=winter-2027&join=abcd-efgh', origin + '/?f=winter-2027&join=ABCD-0000',
  origin + '/?f=winter-2027&join=ABCD-EFGH%0A', origin + '/?f=winter-2027%0A&join=ABCD-EFGH',
  origin + invitationPath(first) + ' ', origin + '/?' + 'x'.repeat(2100),
]) assert.equal(parseInvitationUrl(value, origin), null, String(value))
assert.equal(invitationCodeFromSearch('?f=winter-2027&join=ABCD-EFGH', first.festival), first.code)
assert.equal(invitationCodeFromSearch('?join=ABCD-EFGH', first.festival), first.code)
for (const search of ['?f=summer-2027&join=ABCD-EFGH', '?f=winter-2027&f=summer-2027&join=ABCD-EFGH', '?join=ABCD-EFGH&join=JKLM-NPQR', '?join=ABCD-EFGH&preview=1']) {
  assert.equal(invitationCodeFromSearch(search, first.festival), null)
}

const inbox = invitationInbox()
inbox.push(first)
inbox.push(second)
assert.deepEqual(inbox.take(), second, 'newest cold-start invitation wins')
assert.equal(inbox.take(), null, 'consumed link does not replay after reload')
inbox.push(first)
const received: unknown[] = []
const stop = inbox.subscribe(value => received.push(value))
assert.deepEqual(received, [first], 'link arriving between bootstrap and mount is delivered')
inbox.push(second)
assert.deepEqual(received, [first, second])
stop()
inbox.push(first)
const stopOld = inbox.subscribe(value => received.push(value))
const stopNew = inbox.subscribe(value => received.push(value))
stopOld()
inbox.push(second)
assert.deepEqual(received, [first, second, first, second], 'stale cleanup cannot unsubscribe a newer handler')
stopNew()

const info = readFileSync('ios/App/App/Info.plist', 'utf8')
const entitlements = readFileSync('ios/App/App/App.entitlements', 'utf8')
assertNativeLinkConfig(origin, info, entitlements)
assert.throws(() => assertNativeLinkConfig('https://other.test', info, entitlements))
assert.throws(() => assertNativeLinkConfig(origin, info, entitlements.replace('applinks:', 'webcredentials:')))
console.log('✓ Invitation origin/query boundaries, bootstrap inbox and native domain configuration')
