import { MAX_END, MAX_START, validTimeZone } from '../festivalTime.ts'
import { festivalEpoch, type IcsAct } from './ics.ts'

export interface CalendarEventDraft {
  title: string
  location: string
  notes: string
  startMs: number
  endMs: number
  timeZone: string
}

export interface CalendarEditor {
  getCapabilities(): Promise<{ canAddEvent: boolean }>
  addEvent(draft: CalendarEventDraft): Promise<{ status: 'saved' | 'cancelled' }>
}

const MAX_TITLE_LENGTH = 300
const MAX_LOCATION_LENGTH = 500
const MAX_NOTES_LENGTH = 2000

function boundedText(value: unknown, label: string, maximum: number, required = false): string {
  if (typeof value !== 'string' || value.length > maximum || (required && !value.trim())) {
    throw new RangeError(`Invalid calendar event ${label}`)
  }
  return value
}

/** Build the native single-event payload using the same wall-time resolver as the ICS export. */
export function buildCalendarEvent(opts: {
  festival: string
  timezone: string
  location?: string | null
  days: { idx: number; date: string }[]
  act: IcsAct
}): CalendarEventDraft {
  if (!opts.timezone || !validTimeZone(opts.timezone)) throw new RangeError(`Invalid festival timezone: ${opts.timezone}`)
  if (!Array.isArray(opts.days)) throw new RangeError('Invalid festival days')
  const dateByIndex = new Map<number, string>()
  for (const day of opts.days) {
    if (!Number.isInteger(day.idx) || dateByIndex.has(day.idx)) throw new RangeError(`Invalid or duplicate festival day index: ${day.idx}`)
    dateByIndex.set(day.idx, day.date)
  }

  const { act } = opts
  const date = dateByIndex.get(act.day)
  if (!Number.isInteger(act.day) || date === undefined) throw new RangeError(`Unknown festival day for act ${act.id}: ${act.day}`)
  if (!Number.isInteger(act.start) || act.start < 0 || act.start > MAX_START) throw new RangeError(`Invalid start minutes for act ${act.id}: ${act.start}`)
  if (!Number.isInteger(act.end) || act.end < 0 || act.end > MAX_END || act.end <= act.start) throw new RangeError(`Invalid end minutes for act ${act.id}: ${act.end}`)

  const title = boundedText(act.artist, 'title', MAX_TITLE_LENGTH, true)
  const stage = boundedText(act.stage, 'stage', MAX_LOCATION_LENGTH)
  const venue = boundedText(opts.location ?? '', 'location', MAX_LOCATION_LENGTH)
  const location = boundedText([stage, venue].filter(Boolean).join(' · '), 'location', MAX_LOCATION_LENGTH)
  const notes = boundedText(act.genre ? `${act.genre} · ${opts.festival}` : '', 'notes', MAX_NOTES_LENGTH)
  const startMs = festivalEpoch(date, act.start, opts.timezone)
  const endMs = festivalEpoch(date, act.end, opts.timezone)
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs) throw new RangeError('Invalid calendar event time range')

  return { title, location, notes, startMs, endMs, timeZone: opts.timezone }
}

/** Native capability failures must leave the calendar action unavailable. */
export async function calendarEditorCanAdd(editor: CalendarEditor | null): Promise<boolean> {
  if (!editor) return false
  try {
    const result: unknown = await editor.getCapabilities()
    return typeof result === 'object' && result !== null && 'canAddEvent' in result && result.canAddEvent === true
  } catch {
    return false
  }
}

/** Send only to the native editor; never fall back to a web download. */
export async function addCalendarEvent(
  draft: CalendarEventDraft,
  editor: CalendarEditor | null,
): Promise<'saved' | 'cancelled' | 'failed'> {
  if (!editor) return 'failed'
  try {
    const result: unknown = await editor.addEvent(draft)
    if (typeof result !== 'object' || result === null || !('status' in result)) return 'failed'
    return result.status === 'saved' || result.status === 'cancelled' ? result.status : 'failed'
  } catch {
    return 'failed'
  }
}
