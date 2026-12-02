import { registerPlugin } from '@capacitor/core'
import type { CalendarEditor } from './editor'
import type { CalendarExporter } from './export'

export const nativeCalendar = registerPlugin<CalendarExporter & CalendarEditor>('RealmCalendarExport')
