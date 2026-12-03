import { useState } from 'react'
import { isNativeApp } from './platform'
import { useApp } from './store'
import { t } from './i18n'

type ReminderChoice = 'off' | '15' | '30'

/** Opened from the plan's bell; permission still requires an explicit reminder choice. */
export function PlanReminderSettings() {
  const app = useApp()
  const [detailsOpen, setDetailsOpen] = useState(false)
  const { reminderPreferences, nativeReminders } = app
  const value: ReminderChoice = reminderPreferences.automatic ? String(reminderPreferences.minutes) as ReminderChoice : 'off'
  const disabled = app.authBusy || (isNativeApp && nativeReminders.busy)
  const demo = app.clockMode === 'demo'
  const authorization = nativeReminders.status?.authorization as string | undefined
  const settingsNeeded = authorization === 'denied' || authorization === 'restricted' ||
    nativeReminders.status?.alerts === false && authorization !== 'notDetermined'

  const change = (choice: ReminderChoice) => {
    app.setReminderPreferences(choice !== 'off', choice === 'off' ? reminderPreferences.minutes : choice === '30' ? 30 : 15)
  }

  return (
    <div className="plan-reminder-settings">
      <h2>{t('Erinnerungen')}</h2>
      <label className="small muted" htmlFor="plan-reminder-choice">{t('Erinnerungszeitpunkt')}</label>
      <select
        id="plan-reminder-choice"
        className="field"
        value={value}
        disabled={disabled}
        onChange={event => change(event.target.value as ReminderChoice)}
      >
        <option value="off">{t('Automatik aus')}</option>
        <option value="15" disabled={demo}>{t('15 Min. vorher')}</option>
        <option value="30" disabled={demo}>{t('30 Min. vorher')}</option>
      </select>
      <p className="small muted">{t('Gilt für deinen Plan im aktuellen Festival auf diesem Gerät.')}</p>

      {demo && <div className="plan-reminder-demo">
        <p className="small">{t('Demo-Uhr aktiv. Erinnerungen brauchen Echtzeit.')}</p>
        <button className="btn secondary sm" disabled={disabled} onClick={() => app.set('clockMode', 'real')}>
          {t('Echtzeit verwenden')}
        </button>
      </div>}

      {isNativeApp ? (
        <div className="small muted" aria-live="polite">
          {nativeReminders.busy && <p role="status">{t('Erinnerungen werden aktualisiert …')}</p>}
          {nativeReminders.error && <p role="alert">{nativeReminders.error}</p>}
          {!demo && !nativeReminders.busy && nativeReminders.status && (
            <p role="status">{t('Auf dem iPhone geplant: {count} von {total}', { count: app.scheduledReminderCount, total: app.reminderCount })}</p>
          )}
          {!demo && !nativeReminders.busy && !nativeReminders.status && !nativeReminders.error && (
            <p role="status">{t('Der iPhone-Status ist noch nicht verfügbar.')}</p>
          )}
          {nativeReminders.permissionNeeded && (
            <button className="btn secondary" disabled={disabled} onClick={() => void nativeReminders.allow()}>
              {t('Mitteilungen erlauben')}
            </button>
          )}
          {settingsNeeded && (
            <button className="btn secondary" onClick={nativeReminders.openSettings}>
              {t('Mitteilungseinstellungen öffnen')}
            </button>
          )}
          {nativeReminders.error && !nativeReminders.permissionNeeded && (
            <button className="btn secondary" disabled={disabled} onClick={nativeReminders.retry}>
              {t('Erneut versuchen')}
            </button>
          )}
        </div>
      ) : <p className="small muted">{t('Im Web funktionieren Erinnerungen nur, solange Realm geöffnet ist.')}</p>}

      <button className="btn ghost sm plan-reminder-info" aria-expanded={detailsOpen} aria-controls="plan-reminder-details" onClick={() => setDetailsOpen(value => !value)}>
        {t('Hinweise zu Erinnerungen')}
      </button>
      {detailsOpen && <div id="plan-reminder-details" className="small muted">
        <p>{reminderPreferences.automatic
          ? t('Neue Favoriten werden automatisch berücksichtigt, entfernte Acts nicht mehr erinnert. Einzelne Acts kannst du über ihre Glocke ausnehmen.')
          : t('Die Automatik ist aus; einzelne Glocken bleiben möglich. Beim Einschalten ersetzt dein Plan die bisher einzeln gewählten Erinnerungen.')}</p>
        {isNativeApp && <p>{t('Geplante Erinnerungen funktionieren auch bei geschlossener App und ohne Netz. Fokus und Mitteilungsübersicht können Hinweise verzögern.')}</p>}
      </div>}
    </div>
  )
}
