import assert from 'node:assert/strict'
import { calendarFilename, exportCalendarFile, type CalendarExporter } from '../src/calendar/export.ts'

const file = { content: 'BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n', filename: 'plan.ics' }
let downloads = 0
const download = (value: typeof file) => { assert.equal(value, file); downloads++ }
assert.equal(await exportCalendarFile(file, null, download), 'download-started')
assert.equal(downloads, 1)
assert.equal(await exportCalendarFile(file, null, () => { throw new Error('unavailable') }), 'failed')
let calls = 0
for (const status of ['shared', 'cancelled'] as const) {
  const native: CalendarExporter = { exportFile: async value => { assert.equal(value, file); calls++; return { status } } }
  assert.equal(await exportCalendarFile(file, native, download), status)
}
assert.equal(calls, 2)
assert.equal(await exportCalendarFile(file, { exportFile: async () => { throw new Error('native failed') } }, download), 'failed')
assert.equal(await exportCalendarFile(file, { exportFile: async () => ({ status: 'unexpected' }) } as unknown as CalendarExporter, download), 'failed')
assert.equal(downloads, 1, 'native cancellation/failure must not trigger a fallback download')
let release!: (value: { status: 'shared' }) => void
let settled = false
const pending = exportCalendarFile(file, { exportFile: () => new Promise(resolve => { release = resolve }) }, download).then(result => { settled = true; return result })
await Promise.resolve()
assert.equal(settled, false, 'export stays pending while native chooser is open')
release({ status: 'shared' })
assert.equal(await pending, 'shared')
assert.equal(calendarFilename('../../My; Plan\r\n'), 'My-Plan.ics')
assert.equal(calendarFilename('🎵'), 'plan.ics')
assert.equal(calendarFilename('Ä'.repeat(100)), 'Ä'.repeat(80) + '.ics')
console.log('✓ Kalendertransport: Download, native Übergabe, Abbruch, Fehler, Wartezustand und Dateiname geprüft')
