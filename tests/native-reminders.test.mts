import assert from 'node:assert/strict'
import { instant } from '../src/festivalTime.ts'
import { nativeReminderPlan, parseReminderAction, reminderActionFromSearch, reminderInbox, reminderPath } from '../src/reminders.ts'

const now = Date.UTC(2027, 2, 26, 12)
const at = (day: number, minute: number) => instant(new Date(Date.UTC(2027, 2, 26 + day)).toISOString().slice(0, 10), minute, 'Europe/Prague')
const acts = {
  long: { id: 'long', artist: 'Long range', day: 40, start: 20 * 60 },
  early: { id: 'early', artist: 'After midnight', day: 1, start: 25 * 60 + 10 },
  moved: { id: 'moved', artist: 'Moved', day: 2, start: 21 * 60 },
  cancelled: { id: 'cancelled', artist: 'Cancelled', day: 1, start: 22 * 60, cancelled: true },
  past: { id: 'past', artist: 'Past', day: 0, start: 12 * 60 },
  invalid: { id: 'invalid', artist: 'Invalid timestamp', day: 1, start: 21 * 60 },
}
const planned = nativeReminderPlan(
  ['long', 'early', 'moved', 'cancelled', 'past', 'missing', 'invalid', 'long'],
  (id) => acts[id as keyof typeof acts],
  (day, minute) => minute === 20 * 60 + 45 && day === 1 ? Number.NaN : at(day, minute),
  now,
)
assert.deepEqual(planned.map(({ id }) => id), ['early', 'moved', 'long'], 'sorts by firing time, drops duplicates and skips invalid, missing, cancelled, and past acts')
assert.ok(planned[2].delay > 2 ** 31 - 1, 'keeps native reminders beyond the browser timer horizon')
assert.equal(planned[0].when, instant('2027-03-27', 24 * 60 + 55, 'Europe/Prague'), 'festival-time conversion handles after-midnight sets across Prague DST')
assert.equal(planned[1].when, at(2, 20 * 60 + 45), 'uses the current moved set time')

const leadAct = { id: 'lead', artist: 'Lead', day: 2, start: 20 * 60 }
const leadAt = (_day: number, minute: number) => minute * 60_000
const fifteenMinutePlan = nativeReminderPlan(['lead'], () => leadAct, leadAt, 0)
const thirtyMinutePlan = nativeReminderPlan(['lead'], () => leadAct, leadAt, 0, 30)
assert.equal(fifteenMinutePlan[0].when, (20 * 60 - 15) * 60_000, 'native default remains 15 minutes before the act')
assert.equal(thirtyMinutePlan[0].when, (20 * 60 - 30) * 60_000, 'native plan supports a 30-minute lead')
const nearAct = { ...leadAct, start: 20 }
assert.equal(nativeReminderPlan(['lead'], () => nearAct, leadAt, 0, 15)[0].when, 5 * 60_000, '15-minute reminder remains in the future')
assert.deepEqual(nativeReminderPlan(['lead'], () => nearAct, leadAt, 0, 30), [], '30-minute reminder is skipped once its time has passed')

const action = { festival: 'realm-open-air', actId: 'act-ä-東京' }
assert.deepEqual(parseReminderAction(action), action)
for (const value of [
  null, [], {}, { ...action, extra: true }, { ...action, festival: 'Realm' },
  { ...action, actId: '' }, { ...action, actId: ' padded' }, { ...action, actId: 'bad\nvalue' },
  { ...action, actId: 'é'.repeat(129) }, { festival: 'x', actId: 'ok' },
]) assert.equal(parseReminderAction(value), null)

assert.equal(reminderPath(action), '/?f=realm-open-air&reminder=act-%C3%A4-%E6%9D%B1%E4%BA%AC')
assert.deepEqual(reminderActionFromSearch('?f=realm-open-air&reminder=act-%C3%A4-%E6%9D%B1%E4%BA%AC', action.festival), action)
for (const search of [
  '?f=realm-open-air&f=realm-open-air&reminder=abc', '?f=realm-open-air&reminder=a&reminder=b',
  '?f=other-festival&reminder=abc', '?f=realm-open-air&reminder=abc&preview=1',
  '?f=realm-open-air&reminder=abc&join=ABCD-EFGH', '?reminder=abc',
]) assert.equal(reminderActionFromSearch(search, action.festival), null)

const inbox = reminderInbox()
inbox.push(action)
inbox.push({ festival: 'realm-open-air', actId: 'newer' })
assert.deepEqual(inbox.take(), { festival: 'realm-open-air', actId: 'newer' }, 'latest cold-start action wins')
assert.equal(inbox.take(), null, 'consumed actions do not replay')
const received: unknown[] = []
inbox.push(action)
const stale = inbox.subscribe((value) => received.push(value))
assert.deepEqual(received, [action], 'pending action is delivered on subscription')
const current = inbox.subscribe((value) => received.push(value))
stale()
inbox.push({ festival: 'realm-open-air', actId: 'warm' })
assert.deepEqual(received, [action, { festival: 'realm-open-air', actId: 'warm' }], 'stale cleanup cannot unsubscribe the current listener')
current()

console.log('✓ Native reminder planning, action validation, routing, and inbox behavior')
