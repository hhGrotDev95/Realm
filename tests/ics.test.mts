import assert from 'node:assert/strict'
import { buildIcs, icsTime } from '../src/calendar/ics.ts'

assert.equal(icsTime('2027-07-16', 20 * 60 + 15), '20270716T201500')
assert.equal(icsTime('2027-07-16', 24 * 60 + 90), '20270717T013000', 'sets after midnight land on the next date')
assert.equal(icsTime('2027-07-31', 25 * 60), '20270801T010000', 'month rollover')

const fixedStamp = new Date(Date.UTC(2027, 0, 1))
const exportFor = (args: Partial<Parameters<typeof buildIcs>[0]> = {}) => buildIcs({
  festival: 'Realm Open Air',
  slug: 'realm-open-air',
  timezone: 'Europe/Prague',
  days: [{ idx: 1, date: '2027-07-16' }],
  acts: [{ id: '1-maduk', artist: 'Maduk', stage: 'Generator', day: 1, start: 20 * 60 + 20, end: 21 * 60 + 50, genre: 'Liquid DnB' }],
  stamp: fixedStamp,
  ...args,
})

const ics = buildIcs({
  festival: 'Realm Open Air',
  slug: 'realm-open-air',
  timezone: 'Europe/Prague',
  location: 'Lüneburger Heide',
  days: [{ idx: 1, date: '2027-07-16' }],
  acts: [
    { id: '1-maduk', artist: 'Maduk', stage: 'Generator', day: 1, start: 20 * 60 + 20, end: 21 * 60 + 50, genre: 'Liquid DnB' },
    { id: '1-x', artist: 'Semi;colon, Comma', stage: 'Archive', day: 1, start: 1410, end: 1530 },
  ],
  stamp: fixedStamp,
})
assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'))
assert.equal(ics.split('BEGIN:VEVENT').length - 1, 2)
assert.match(ics, /UID:1-maduk@realm-open-air\.realm\r\n/)
assert.match(ics, /DTSTART:20270716T182000Z\r\nDTEND:20270716T195000Z/)
assert.match(ics, /DTSTART:20270716T213000Z\r\nDTEND:20270716T233000Z/, 'summer events use Prague daylight time')
assert.match(ics, /SUMMARY:Semi\\;colon\\, Comma/)
assert.match(ics, /LOCATION:Generator · Lüneburger Heide/)
assert.match(ics, /TRIGGER:-PT15M/)
assert.match(ics, /DTSTAMP:20270101T000000Z/)

const winter = buildIcs({
  festival: 'Winter', slug: 'winter', timezone: 'Europe/Prague',
  days: [{ idx: 0, date: '2027-01-23' }],
  acts: [{ id: 'night', artist: 'Night', stage: 'Main', day: 0, start: 1530, end: 1590 }], stamp: fixedStamp,
})
assert.match(winter, /DTSTART:20270124T003000Z\r\nDTEND:20270124T013000Z/, '01:30 after midnight on Jan 24 stays on Jan 24 in Prague and UTC')

const escaped = buildIcs({
  festival: 'Line\r\nInjected: value; \\ ok', slug: 'safe', timezone: 'UTC',
  days: [{ idx: 0, date: '2027-01-01' }],
  acts: [{ id: 'a\r\nX-EVIL: yes', artist: 'Artist\r\nInjected: yes; back\\slash', stage: 'S', day: 0, start: 0, end: 60 }], stamp: fixedStamp,
})
assert.match(escaped, /X-WR-CALNAME:Line\\nInjected: value\\; \\\\ ok/)
assert.match(escaped, /UID:a%0D%0AX-EVIL%3A%20yes@safe\.realm\r\n/)
assert.match(escaped, /SUMMARY:Artist\\nInjected: yes\\; back\\\\slash/)
assert.doesNotMatch(escaped, /\r\nInjected:/, 'CRLF in values cannot add content lines')

const stable = exportFor({ stamp: new Date(Date.UTC(2028, 4, 6)) })
assert.match(stable, /UID:1-maduk@realm-open-air\.realm/)
assert.equal(ics.match(/UID:1-maduk@realm-open-air\.realm/)?.[0], stable.match(/UID:1-maduk@realm-open-air\.realm/)?.[0])

for (const line of [...ics, ...winter, ...escaped].join('').split('\r\n')) {
  assert.ok(new TextEncoder().encode(line).length <= 75, 'line too long: ' + line)
}
const long = buildIcs({
  festival: 'F', slug: 's', timezone: 'UTC', days: [{ idx: 0, date: '2027-01-01' }],
  acts: [{ id: 'a', artist: 'Ä'.repeat(80), stage: 'S', day: 0, start: 0, end: 1 }],
})
assert.ok(long.includes('\r\n '), 'long lines are folded')
assert.ok(long.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75))

assert.throws(() => exportFor({ timezone: 'Mars/Olympus' }), /Invalid festival timezone/)
assert.throws(() => exportFor({ days: [{ idx: 1, date: '2027-02-29' }] }), /Invalid festival date/)
assert.throws(() => exportFor({ days: [{ idx: 1, date: '2027-01-01' }], acts: [{ id: 'bad', artist: 'Bad', stage: 'S', day: 2, start: 0, end: 60 }] }), /Unknown festival day/)
assert.throws(() => exportFor({ acts: [] }), /empty calendar/)
assert.throws(() => exportFor({ acts: [{ id: 'bad', artist: 'Bad', stage: 'S', day: 1, start: -1, end: 60 }] }), /Invalid start minutes/)
assert.throws(() => exportFor({ acts: [{ id: 'bad', artist: 'Bad', stage: 'S', day: 1, start: 60, end: 60 }] }), /Invalid end minutes/)
assert.throws(() => exportFor({ days: [{ idx: 1, date: '2027-03-28' }], acts: [{ id: 'dst', artist: 'DST', stage: 'S', day: 1, start: 150, end: 210 }] }), /Nonexistent festival wall time/)
assert.throws(() => exportFor({ days: [{ idx: 1, date: '2027-10-31' }], acts: [{ id: 'dst', artist: 'DST', stage: 'S', day: 1, start: 150, end: 210 }] }), /Ambiguous festival wall time/)

console.log('✓ Calendar export checks passed')
