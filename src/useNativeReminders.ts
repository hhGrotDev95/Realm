import { useEffect, useRef, useState } from 'react'
import { nativeReminderAPI, subscribeReminderStatus, type NativeReminderEntry, type NativeReminderStatus } from './nativeReminders'
import { isNativeApp } from './platform'
import { t } from './i18n'
import type { RemindPreferences } from './reminders'

export function reminderError(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? error.code : null
  if (code === 'NOT_AUTHORIZED') return t('Mitteilungen sind ausgeschaltet. Du kannst sie in den iPhone-Einstellungen erlauben.')
  if (code === 'LIMIT') return t('Auf diesem Gerät sind höchstens 50 Realm-Erinnerungen gleichzeitig möglich.')
  return t('Erinnerungen konnten nicht aktualisiert werden. Bitte erneut versuchen.')
}

type Options = {
  festival: string
  entries: NativeReminderEntry[]
  enabled: boolean
  paused: boolean
  selected: Record<string, boolean>
  preferences: RemindPreferences
  persisted: () => boolean
  guard: () => () => boolean
  commit: (id: string, selected: boolean) => boolean
  changePreferences: (preferences: RemindPreferences) => boolean
  candidate: (id: string) => boolean
  toast: (message: string) => void
}

/** Local intent is persisted before iOS scheduling. Only returned pending requests count as scheduled. */
export function useNativeReminders(options: Options) {
  const latest = useRef(options)
  latest.current = options
  const [status, setStatus] = useState<NativeReminderStatus | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [syncBusy, setSyncBusy] = useState(false)
  const [permissionBusy, setPermissionBusy] = useState(false)
  const changing = useRef(false)
  const [revision, retry] = useState(0)
  const entries = JSON.stringify(options.entries)

  useEffect(() => {
    if (!isNativeApp) return
    const wake = () => { if (document.visibilityState !== 'hidden') retry(n => n + 1) }
    const unsubscribe = subscribeReminderStatus(wake)
    document.addEventListener('visibilitychange', wake)
    return () => { unsubscribe(); document.removeEventListener('visibilitychange', wake) }
  }, [])

  useEffect(() => {
    if (!isNativeApp || options.paused) return
    let active = true
    const current = latest.current
    setSyncBusy(true)
    setError(null)
    const sync = async () => {
      // Removing requests remains possible in demo mode and when device storage is full.
      if (!current.enabled || !current.persisted()) {
        const result = await nativeReminderAPI.cancel({ festival: current.festival })
        if (active) {
          setStatus(result)
          if (current.enabled) setError(t('Erinnerung nicht gespeichert: Speicher des Geräts voll oder gesperrt.'))
        }
        return
      }
      const result = await nativeReminderAPI.replace({ festival: current.festival, reminders: JSON.parse(entries) })
      if (active) setStatus(result)
    }
    void sync().catch(async e => {
      if (!active) return
      setError(reminderError(e))
      setStatus(null)
      try {
        const actual = await nativeReminderAPI.getStatus({ festival: current.festival })
        if (active) {
          setStatus(actual)
          if (e?.code === 'NOT_AUTHORIZED' && actual.authorization === 'notDetermined') {
            setError(t('Erlaube Mitteilungen, damit Realm deine ausgewählten Erinnerungen planen kann.'))
          }
        }
      } catch { /* The error stays visible; never infer a successful schedule. */ }
    }).finally(() => { if (active) setSyncBusy(false) })
    return () => { active = false }
  }, [entries, options.festival, options.enabled, options.paused, revision])

  const toggle = async (id: string) => {
    const current = latest.current
    if (!isNativeApp || current.paused || changing.current) return
    const valid = current.guard()
    const selecting = !current.selected[id]
    if (selecting && (!current.enabled || !current.candidate(id))) {
      current.toast(current.enabled ? t('Für diesen Auftritt ist keine Erinnerung {minutes} Minuten vorher mehr möglich.', { minutes: current.preferences.minutes }) : t('Im Demo-Modus werden keine iPhone-Erinnerungen geplant.'))
      return
    }
    changing.current = true
    setPermissionBusy(true)
    setError(null)
    try {
      if (selecting) {
        let actual = await nativeReminderAPI.getStatus({ festival: current.festival })
        if (!valid()) return
        if (actual.authorization === 'notDetermined') actual = await nativeReminderAPI.requestPermission({ festival: current.festival })
        if (!valid()) return
        setStatus(actual)
        if (!['authorized', 'provisional', 'ephemeral'].includes(actual.authorization)) {
          setError(t('Mitteilungen sind ausgeschaltet. Du kannst sie in den iPhone-Einstellungen erlauben.'))
          return
        }
        if (actual.total - actual.scheduled.length + latest.current.entries.length + 1 > actual.limit) {
          setError(t('Auf diesem Gerät sind höchstens 50 Realm-Erinnerungen gleichzeitig möglich.'))
          return
        }
      }
      if (!valid()) return
      if (selecting && (!latest.current.enabled || !latest.current.candidate(id))) {
        current.toast(latest.current.enabled ? t('Für diesen Auftritt ist keine Erinnerung {minutes} Minuten vorher mehr möglich.', { minutes: latest.current.preferences.minutes }) : t('Im Demo-Modus werden keine iPhone-Erinnerungen geplant.'))
        return
      }
      if (!latest.current.commit(id, selecting)) {
        setError(t('Erinnerung nicht gespeichert: Speicher des Geräts voll oder gesperrt.'))
        return
      }
      // Reconciliation below is also needed when an already-expired selection is removed.
      retry(n => n + 1)
    } catch (e) { if (valid()) setError(reminderError(e)) }
    finally { changing.current = false; setPermissionBusy(false) }
  }

  const openSettings = () => {
    void nativeReminderAPI.openSettings().catch(e => setError(reminderError(e)))
  }
  // One explicit plan-setting action may authorize even an empty plan. Future favorites
  // then schedule without new permission prompts; identity changes invalidate the action.
  const configure = async (preferences: RemindPreferences) => {
    const current = latest.current
    if (!isNativeApp || current.paused || changing.current) return
    if (preferences.automatic && !current.enabled) {
      current.toast(t('Im Demo-Modus werden keine iPhone-Erinnerungen geplant.'))
      return
    }
    const valid = current.guard()
    changing.current = true
    setPermissionBusy(true)
    setError(null)
    try {
      if (preferences.automatic) {
        let actual = await nativeReminderAPI.getStatus({ festival: current.festival })
        if (!valid()) return
        if (actual.authorization === 'notDetermined') actual = await nativeReminderAPI.requestPermission({ festival: current.festival })
        if (!valid()) return
        setStatus(actual)
        if (!['authorized', 'provisional', 'ephemeral'].includes(actual.authorization)) {
          setError(t('Mitteilungen sind ausgeschaltet. Du kannst sie in den iPhone-Einstellungen erlauben.'))
          return
        }
      }
      if (!valid() || latest.current.paused || (preferences.automatic && !latest.current.enabled)) return
      if (!latest.current.changePreferences(preferences)) {
        setError(t('Erinnerung nicht gespeichert: Speicher des Geräts voll oder gesperrt.'))
        return
      }
      retry(n => n + 1)
    } catch (e) { if (valid()) setError(reminderError(e)) }
    finally { changing.current = false; setPermissionBusy(false) }
  }
  const allow = async () => {
    const current = latest.current
    if (!isNativeApp || current.paused || !current.enabled || changing.current || !current.entries.some(entry => entry.fireAt > Date.now())) return
    const valid = current.guard()
    changing.current = true
    setPermissionBusy(true)
    setError(null)
    try {
      const actual = await nativeReminderAPI.requestPermission({ festival: current.festival })
      if (!valid() || latest.current.paused || !latest.current.enabled) return
      setStatus(actual)
      if (!['authorized', 'provisional', 'ephemeral'].includes(actual.authorization)) {
        setError(t('Mitteilungen sind ausgeschaltet. Du kannst sie in den iPhone-Einstellungen erlauben.'))
        return
      }
      // Upgrade from the web-only bell: keep every saved selection and reconcile after consent.
      retry(n => n + 1)
    } catch (e) { if (valid()) setError(reminderError(e)) }
    finally { changing.current = false; setPermissionBusy(false) }
  }
  const permissionNeeded = options.enabled && status?.authorization === 'notDetermined' && options.entries.some(entry => entry.fireAt > Date.now())
  return { status, error, busy: syncBusy || permissionBusy, permissionNeeded, allow, toggle, configure, openSettings, retry: () => retry(n => n + 1) }
}
