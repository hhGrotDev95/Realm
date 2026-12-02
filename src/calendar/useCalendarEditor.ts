import { useEffect, useRef, useState } from 'react'
import { DAYS, FESTIVAL, stageById, type Act } from '../data'
import { t } from '../i18n'
import { isNativeApp } from '../platform'
import { addCalendarEvent, buildCalendarEvent, calendarEditorCanAdd } from './editor'
import { nativeCalendar } from './native'

export function useCalendarEditor(toast: (message: string) => void) {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  const [available, setAvailable] = useState(false)
  useEffect(() => {
    let active = true
    void calendarEditorCanAdd(isNativeApp ? nativeCalendar : null).then(value => {
      if (active) setAvailable(value)
    })
    return () => { active = false }
  }, [])
  return {
    available,
    busy,
    add: async (act: Act) => {
      if (pending.current || !available) return
      pending.current = true
      setBusy(true)
      try {
        if (act.change?.cancelled) throw new Error('Cancelled act')
        const draft = buildCalendarEvent({
          festival: FESTIVAL.name, timezone: FESTIVAL.timezone, location: FESTIVAL.location, days: DAYS,
          act: { ...act, stage: stageById[act.stage]?.name ?? '' },
        })
        const result = await addCalendarEvent(draft, isNativeApp ? nativeCalendar : null)
        if (result === 'saved') toast(t('Termin im Kalender gespeichert.'))
        else if (result === 'failed') toast(t('Kalendereintrag nicht möglich. Bitte versuche es erneut.'))
      } catch {
        toast(t('Kalendereintrag nicht möglich. Bitte versuche es erneut.'))
      } finally {
        pending.current = false
        setBusy(false)
      }
    },
  }
}
