import assert from 'node:assert/strict'
import { addCalendarEvent, buildCalendarEvent, calendarEditorCanAdd, type CalendarEditor } from '../src/calendar/editor.ts'
import { buildIcs, type IcsAct } from '../src/calendar/ics.ts'

const act: IcsAct = { id: 'night', artist: 'Night Artist', stage: 'Main', day: 0, start: 1530, end: 1590, genre: 'Drum & Bass' }
const build = (overrides: Partial<Parameters<typeof buildCalendarEvent>[0]> = {}) => buildCalendarEvent({
  festival: 'Winter Realm',
  timezone: 'Europe/Prague',
  location: 'Festival Grounds',
  days: [{ idx: 0, date: '2027-01-23' }],
  act,
  ...overrides,
})

const winterPrague = build()
assert.deepEqual(winterPrague, {
  title: 'Night Artist',
  location: 'Main · Festival Grounds',
  notes: 'Drum & Bass · Winter Realm',
  startMs: Date.UTC(2027, 0, 24, 0, 30),
  endMs: Date.UTC(2027, 0, 24, 1, 30),
  timeZone: 'Europe/Prague',
})
const exportIcs = buildIcs({
  festival: 'Winter Realm', slug: 'winter-realm', timezone: 'Europe/Prague', location: 'Festival Grounds',
  days: [{ idx: 0, date: '2027-01-23' }], acts: [act], stamp: new Date(Date.UTC(2027, 0, 1)),
})
assert.match(exportIcs, new RegExp(`DTSTART:${new Date(winterPrague.startMs).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')}`))
assert.match(exportIcs, new RegExp(`DTEND:${new Date(winterPrague.endMs).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z')}`))

const summerPrague = build({
  days: [{ idx: 0, date: '2027-07-16' }],
  act: { ...act, start: 20 * 60 + 20, end: 21 * 60 + 50 },
})
assert.equal(summerPrague.startMs, Date.UTC(2027, 6, 16, 18, 20), 'Prague summer time resolves to UTC+2')
const summerNewYork = build({
  timezone: 'America/New_York',
  days: [{ idx: 0, date: '2027-07-16' }],
  act: { ...act, start: 20 * 60 + 20, end: 21 * 60 + 50 },
})
assert.equal(summerNewYork.startMs, Date.UTC(2027, 6, 17, 0, 20), 'New York summer time resolves to UTC-4')

assert.throws(() => build({ timezone: 'Mars/Olympus' }), /Invalid festival timezone/)
assert.throws(() => build({ days: [{ idx: 0, date: '2027-03-28' }], act: { ...act, start: 150, end: 210 } }), /Nonexistent festival wall time/)
assert.throws(() => build({ days: [{ idx: 0, date: '2027-10-31' }], act: { ...act, start: 150, end: 210 } }), /Ambiguous festival wall time/)
assert.throws(() => build({ act: { ...act, artist: '' } }), /Invalid calendar event title/)
assert.throws(() => build({ act: { ...act, artist: 'x'.repeat(301) } }), /Invalid calendar event title/)
assert.throws(() => build({ location: 'x'.repeat(501) }), /Invalid calendar event location/)
assert.throws(() => build({ festival: 'x'.repeat(2000), act }), /Invalid calendar event notes/)
assert.throws(() => build({ act: { ...act, end: act.start } }), /Invalid end minutes/)

const draft = build()
const editor: CalendarEditor = {
  async getCapabilities() { return { canAddEvent: true } },
  async addEvent() { return { status: 'saved' } },
}
assert.equal(await calendarEditorCanAdd(editor), true)
assert.equal(await calendarEditorCanAdd(null), false)
assert.equal(await calendarEditorCanAdd({ ...editor, async getCapabilities() { throw new Error('unavailable') } }), false)
assert.equal(await calendarEditorCanAdd({ ...editor, async getCapabilities() { return { canAddEvent: 'true' } as unknown as { canAddEvent: boolean } } }), false)
assert.equal(await addCalendarEvent(draft, editor), 'saved')
assert.equal(await addCalendarEvent(draft, { ...editor, async addEvent() { return { status: 'cancelled' } } }), 'cancelled')
assert.equal(await addCalendarEvent(draft, null), 'failed')
assert.equal(await addCalendarEvent(draft, { ...editor, async addEvent() { throw new Error('native failure') } }), 'failed')
assert.equal(await addCalendarEvent(draft, { ...editor, async addEvent() { return {} as { status: 'saved' | 'cancelled' } } }), 'failed')
assert.equal(await addCalendarEvent(draft, { ...editor, async addEvent() { return { status: 'other' } as unknown as { status: 'saved' | 'cancelled' } } }), 'failed')

console.log('✓ Calendar editor payload and transport checks passed')
