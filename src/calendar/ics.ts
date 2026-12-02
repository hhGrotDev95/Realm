// iCalendar export of planned sets. Pure functions (no DOM) so they are unit-tested in Node.
import { instant, MAX_END, MAX_START, validTimeZone, wall } from '../festivalTime.ts'

export interface IcsAct {
  id: string
  artist: string
  stage: string
  /** festival day index (0 = first day) */
  day: number
  /** minutes from midnight of the festival day; may exceed 1440 for sets after midnight */
  start: number
  end: number
  genre?: string
}

const pad = (n: number) => String(n).padStart(2, '0')

function parseDate(date: string): { y: number; m: number; d: number } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date)
  if (!match) throw new RangeError(`Invalid festival date: ${date}`)
  const [, year, month, day] = match
  const y = Number(year), m = Number(month), d = Number(day)
  // festivalTime.instant uses Date.UTC, whose special treatment of years 0–99 is unsuitable here.
  const check = new Date(0)
  check.setUTCFullYear(y, m - 1, d)
  check.setUTCHours(0, 0, 0, 0)
  if (y < 100 || check.getUTCFullYear() !== y || check.getUTCMonth() !== m - 1 || check.getUTCDate() !== d) {
    throw new RangeError(`Invalid festival date: ${date}`)
  }
  return { y, m, d }
}

function expectedWall(date: string, minutes: number) {
  const { y, m, d } = parseDate(date)
  const value = new Date(0)
  value.setUTCFullYear(y, m - 1, d)
  value.setUTCHours(0, minutes, 0, 0)
  return { y: value.getUTCFullYear(), m: value.getUTCMonth() + 1, d: value.getUTCDate(), h: value.getUTCHours(), min: value.getUTCMinutes() }
}

/** Resolve a festival wall time to the same unambiguous UTC instant used by exports. */
export function festivalEpoch(date: string, minutes: number, timezone: string): number {
  const expected = expectedWall(date, minutes)
  const epoch = instant(date, minutes, timezone)
  const actual = wall(new Date(epoch), timezone)
  if (actual.y !== expected.y || actual.m !== expected.m || actual.d !== expected.d || actual.h !== expected.h || actual.min !== expected.min) {
    throw new RangeError(`Nonexistent festival wall time: ${date} + ${minutes} minutes in ${timezone}`)
  }
  // Reject fall-back overlaps: festival wall time alone cannot identify which repeated instant was intended.
  const target = Date.UTC(expected.y, expected.m - 1, expected.d, expected.h, expected.min)
  const offsets = new Set<number>()
  for (const hours of [-36, -12, 0, 12, 36]) {
    const sampleEpoch = epoch + hours * 3_600_000
    const sample = wall(new Date(sampleEpoch), timezone)
    offsets.add(Date.UTC(sample.y, sample.m - 1, sample.d, sample.h, sample.min) - sampleEpoch)
  }
  const matches = [...offsets].filter((offset) => {
    const candidate = target - offset
    const candidateWall = wall(new Date(candidate), timezone)
    return candidateWall.y === expected.y && candidateWall.m === expected.m && candidateWall.d === expected.d && candidateWall.h === expected.h && candidateWall.min === expected.min
  })
  if (matches.length > 1) throw new RangeError(`Ambiguous festival wall time: ${date} + ${minutes} minutes in ${timezone}`)
  return epoch
}

function utcTime(date: string, minutes: number, timezone: string): string {
  const value = new Date(festivalEpoch(date, minutes, timezone))
  return `${value.getUTCFullYear()}${pad(value.getUTCMonth() + 1)}${pad(value.getUTCDate())}T${pad(value.getUTCHours())}${pad(value.getUTCMinutes())}${pad(value.getUTCSeconds())}Z`
}

/** Compatibility helper: local festival date/minute without resolving a timezone. */
export function icsTime(date: string, minutes: number): string {
  if (!Number.isInteger(minutes) || minutes < 0) throw new RangeError(`Invalid festival minutes: ${minutes}`)
  const { y, m, d } = parseDate(date)
  const t = new Date(0)
  t.setUTCFullYear(y, m - 1, d)
  t.setUTCHours(0, minutes, 0, 0)
  return `${t.getUTCFullYear()}${pad(t.getUTCMonth() + 1)}${pad(t.getUTCDate())}T${pad(t.getUTCHours())}${pad(t.getUTCMinutes())}00`
}

/** RFC 5545 text escaping. */
const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/\r\n|\r|\n/g, '\\n').replace(/;/g, '\\;').replace(/,/g, '\\,')

/** UID components are opaque identifiers; percent-encode characters that could inject content lines. */
const uidPart = (s: string) => encodeURIComponent(s)

const encoder = new TextEncoder()

/** Folds content lines longer than 75 octets (RFC 5545 §3.1). */
function fold(line: string): string {
  const bytes = encoder.encode(line)
  if (bytes.length <= 75) return line
  const out: string[] = []
  let cur = ''
  let len = 0
  for (const ch of line) {
    const n = encoder.encode(ch).length
    if (len + n > (out.length ? 74 : 75)) {
      out.push(cur)
      cur = ''
      len = 0
    }
    cur += ch
    len += n
  }
  out.push(cur)
  return out.join('\r\n ')
}

export function buildIcs(opts: { festival: string; slug: string; timezone: string; location?: string | null; days: { idx: number; date: string }[]; acts: IcsAct[]; stamp?: Date }): string {
  if (!opts.timezone || !validTimeZone(opts.timezone)) throw new RangeError(`Invalid festival timezone: ${opts.timezone}`)
  if (!Array.isArray(opts.acts) || opts.acts.length === 0) throw new RangeError('Cannot export an empty calendar')
  const stampDate = opts.stamp ?? new Date()
  if (!(stampDate instanceof Date) || !Number.isFinite(stampDate.getTime())) throw new RangeError('Invalid calendar timestamp')
  const stamp = stampDate.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '')
  const date = new Map<number, string>()
  for (const day of opts.days) {
    if (!Number.isInteger(day.idx) || date.has(day.idx)) throw new RangeError(`Invalid or duplicate festival day index: ${day.idx}`)
    parseDate(day.date)
    date.set(day.idx, day.date)
  }
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Realm//Festival Plan//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', `X-WR-CALNAME:${esc(opts.festival)}`]
  for (const a of opts.acts) {
    const day = date.get(a.day)
    if (!Number.isInteger(a.day) || day === undefined) throw new RangeError(`Unknown festival day for act ${a.id}: ${a.day}`)
    if (!Number.isInteger(a.start) || a.start < 0 || a.start > MAX_START) throw new RangeError(`Invalid start minutes for act ${a.id}: ${a.start}`)
    if (!Number.isInteger(a.end) || a.end < 0 || a.end > MAX_END || a.end <= a.start) throw new RangeError(`Invalid end minutes for act ${a.id}: ${a.end}`)
    const start = utcTime(day, a.start, opts.timezone)
    const end = utcTime(day, a.end, opts.timezone)
    lines.push(
      'BEGIN:VEVENT',
      // Stable per festival + act, which lets calendar apps reconcile repeated exports.
      `UID:${uidPart(a.id)}@${uidPart(opts.slug)}.realm`,
      `DTSTAMP:${stamp}`,
      `DTSTART:${start}`,
      `DTEND:${end}`,
      `SUMMARY:${esc(a.artist)}`,
      `LOCATION:${esc([a.stage, opts.location].filter(Boolean).join(' · '))}`,
      ...(a.genre ? [`DESCRIPTION:${esc(`${a.genre} · ${opts.festival}`)}`] : []),
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${esc(a.artist)}`,
      'TRIGGER:-PT15M',
      'END:VALARM',
      'END:VEVENT',
    )
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
