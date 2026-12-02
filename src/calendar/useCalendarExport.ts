import { useRef, useState } from 'react'
import type { Act } from '../data'
import { t } from '../i18n'
import { downloadIcs } from './download'

export function useCalendarExport(toast: (message: string) => void) {
  const pending = useRef(false)
  const [busy, setBusy] = useState(false)
  return {
    busy,
    export: async (acts: Act[], name?: string) => {
      if (pending.current) return
      pending.current = true
      setBusy(true)
      try {
        const result = await downloadIcs(acts, name)
        if (result === 'failed') toast(t('Kalenderexport nicht möglich. Bitte versuche es erneut.'))
        else if (result === 'download-started') toast(t('Kalenderdownload gestartet. Import bitte in deiner Kalender-App abschließen.'))
        else if (result === 'shared') toast(t('Kalenderdatei weitergegeben. Import bitte in der Ziel-App abschließen.'))
        // Dismissal is deliberately silent, without a fallback download.
      } finally {
        pending.current = false
        setBusy(false)
      }
    },
  }
}
