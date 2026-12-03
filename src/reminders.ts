/**
 * Set reminders: by default 15 minutes before a set, on any festival day, in the festival's time zone.
 * Website timers require the app to stay open; native plans hand absolute dates to iOS.
 */
export const REMINDER_LEAD_MIN = 15
export type ReminderLeadMinutes = 15 | 30
export type RemindPreferences = { automatic: boolean; minutes: ReminderLeadMinutes }

const DEFAULT_REMIND_PREFERENCES: RemindPreferences = { automatic: false, minutes: REMINDER_LEAD_MIN }

/** Old and malformed saved values fall back to the existing manual 15-minute behavior. */
export function normalizeReminderPreferences(value: unknown): RemindPreferences {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { ...DEFAULT_REMIND_PREFERENCES }
  const preferences = value as Record<string, unknown>
  const keys = Reflect.ownKeys(preferences)
  if ((Object.getPrototypeOf(preferences) !== Object.prototype && Object.getPrototypeOf(preferences) !== null) ||
      keys.length !== 2 || !keys.includes('automatic') || !keys.includes('minutes') ||
      typeof preferences.automatic !== 'boolean' || (preferences.minutes !== 15 && preferences.minutes !== 30)) {
    return { ...DEFAULT_REMIND_PREFERENCES }
  }
  return { automatic: preferences.automatic, minutes: preferences.minutes }
}

/** Automatic mode follows the plan except explicit per-act opt-outs; manual mode follows saved choices. */
export function effectiveReminderSelection(plan: string[], manual: Record<string, boolean>, automatic: boolean): Record<string, boolean> {
  const ids = automatic
    ? [...new Set(plan)].filter(id => !Object.hasOwn(manual, id) || manual[id] !== false)
    : Object.entries(manual).filter(([, enabled]) => enabled === true).map(([id]) => id)
  return Object.fromEntries(ids.map(id => [id, true]))
}
/** browsers cap timers at ~24.8 days; later reminders are planned when the app opens again */
const MAX_TIMER_MS = 2 ** 31 - 1

export type ReminderAct = { id: string; artist: string; day: number; start: number; cancelled?: boolean }

export type ReminderAction = { festival: string; actId: string }

const festivalPattern = /^[a-z0-9-]{2,40}$/

/** Treat native and URL-delivered reminder actions as untrusted input. */
export function parseReminderAction(value: unknown): ReminderAction | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const action = value as Record<string, unknown>
  const keys = Reflect.ownKeys(action)
  if (keys.length !== 2 || !keys.includes('festival') || !keys.includes('actId')) return null
  if (Object.getPrototypeOf(action) !== Object.prototype && Object.getPrototypeOf(action) !== null) return null
  const { festival, actId } = action
  if (typeof festival !== 'string' || !festivalPattern.test(festival) || typeof actId !== 'string' ||
      actId.length === 0 || actId.trim() !== actId || /\p{Cc}/u.test(actId) || new TextEncoder().encode(actId).length > 256) return null
  return { festival, actId }
}

export function reminderPath(action: ReminderAction): string {
  return `/?${new URLSearchParams({ f: action.festival, reminder: action.actId })}`
}

/** Parse only a reminder route for the currently selected festival. */
export function reminderActionFromSearch(search: string, festival: string): ReminderAction | null {
  try {
    const params = new URLSearchParams(search)
    if (params.getAll('f').length !== 1 || params.getAll('reminder').length !== 1 || params.has('preview') || params.has('join')) return null
    const action = parseReminderAction({ festival: params.get('f'), actId: params.get('reminder') })
    return action?.festival === festival ? action : null
  } catch { return null }
}

/** One inbox across bootstrap and React mounting; latest unhandled reminder wins. */
export function reminderInbox() {
  let pending: ReminderAction | null = null
  let subscriber: ((action: ReminderAction) => void) | null = null
  return {
    push(action: ReminderAction) {
      if (subscriber) subscriber(action)
      else pending = action
    },
    take() { const value = pending; pending = null; return value },
    subscribe(handler: (action: ReminderAction) => void) {
      subscriber = handler
      if (pending) { const value = pending; pending = null; handler(value) }
      return () => { if (subscriber === handler) subscriber = null }
    },
  }
}

/** Which reminders to arm now, and when: past, cancelled and unknown sets are skipped. */
export function reminderPlan(ids: string[], acts: (id: string) => ReminderAct | undefined, at: (day: number, min: number) => number, now: number, leadMinutes: ReminderLeadMinutes = REMINDER_LEAD_MIN) {
  return ids.flatMap((id) => {
    const a = acts(id)
    if (!a || a.cancelled) return []
    const when = at(a.day, a.start - (leadMinutes === 30 ? 30 : REMINDER_LEAD_MIN))
    const delay = when - now
    return delay > 0 && delay <= MAX_TIMER_MS ? [{ id, artist: a.artist, start: a.start, when, delay }] : []
  })
}

/** Absolute reminder dates for native scheduling; iOS owns the long-lived notification. */
export function nativeReminderPlan(ids: string[], acts: (id: string) => ReminderAct | undefined, at: (day: number, min: number) => number, now: number, leadMinutes: ReminderLeadMinutes = REMINDER_LEAD_MIN) {
  const planned = new Map<string, { id: string; artist: string; start: number; when: number; delay: number }>()
  for (const id of ids) {
    const a = acts(id)
    if (!a || a.cancelled || planned.has(id)) continue
    const when = at(a.day, a.start - (leadMinutes === 30 ? 30 : REMINDER_LEAD_MIN))
    const delay = when - now
    if (Number.isFinite(when) && Number.isFinite(delay) && delay > 0) {
      planned.set(id, { id, artist: a.artist, start: a.start, when, delay })
    }
  }
  return [...planned.values()].sort((a, b) => a.when - b.when || a.id.localeCompare(b.id))
}
