import { registerPlugin } from '@capacitor/core'
import { DAYS, FESTIVAL, stageById, type Act } from '../data'
import { isNativeApp } from '../platform'
import { buildIcs } from './ics'
import { calendarFilename, exportCalendarFile, type CalendarExporter, type CalendarExportResult } from './export'

const nativeCalendar = registerPlugin<CalendarExporter>('RealmCalendarExport')

/** Creates an export snapshot. The user completes any import in their chosen calendar app. */
export async function downloadIcs(acts: Act[], name = FESTIVAL.name): Promise<CalendarExportResult> {
  try {
    const selected = [...new Map(acts.filter(a => !a.change?.cancelled).map(a => [a.id, a])).values()]
    const content = buildIcs({
      festival: FESTIVAL.name,
      slug: FESTIVAL.slug,
      location: FESTIVAL.location,
      timezone: FESTIVAL.timezone,
      days: DAYS,
      acts: selected.map((a) => ({ id: a.id, artist: a.artist, stage: stageById[a.stage]?.name ?? '', day: a.day, start: a.start, end: a.end, genre: a.genre })),
    })
    return await exportCalendarFile({ content, filename: calendarFilename(name) }, isNativeApp ? nativeCalendar : null)
  } catch {
    return 'failed'
  }
}
