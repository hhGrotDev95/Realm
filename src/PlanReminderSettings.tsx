import { isNativeApp } from './platform'
import { useApp } from './store'
import { t } from './i18n'

type ReminderChoice = 'off' | '15' | '30'

/** Reminder controls for the current festival's plan. Permission is requested only by an explicit choice. */
export function PlanReminderSettings() {
  const app = useApp()
  const { reminderPreferences, nativeReminders } = app
  const value: ReminderChoice = reminderPreferences.automatic ? String(reminderPreferences.minutes) as ReminderChoice : 'off'
  const disabled = app.authBusy || (isNativeApp && nativeReminders.busy)
  const authorization = nativeReminders.status?.authorization as string | undefined
  const settingsNeeded = authorization === 'denied' || authorization === 'restricted' ||
    nativeReminders.status?.alerts === false && authorization !== 'notDetermined'

  const change = (choice: ReminderChoice) => {
    app.setReminderPreferences(choice !== 'off', choice === 'off' ? reminderPreferences.minutes : choice === '30' ? 30 : 15)
  }

  return (
    <section className="card" aria-labelledby="plan-reminder-heading">
      <h2 id="plan-reminder-heading" className="section-h">
        <span>{t('Mein Plan automatisch erinnern')}</span>
      </h2>
      <label className="small" htmlFor="plan-reminder-choice">{t('Erinnerungszeitpunkt')}</label>
      <select
        id="plan-reminder-choice"
        className="field"
        value={value}
        disabled={disabled}
        onChange={event => change(event.target.value as ReminderChoice)}
      >
        <option value="off">{t('Automatik aus')}</option>
        <option value="15" disabled={app.clockMode === 'demo'}>{t('15 Min. vorher')}</option>
        <option value="30" disabled={app.clockMode === 'demo'}>{t('30 Min. vorher')}</option>
      </select>

      <p className="small muted">{t('Gilt für deinen Plan im aktuellen Festival auf diesem Gerät.')}</p>
      <p className="small muted">{reminderPreferences.automatic
        ? t('Neue Favoriten werden automatisch berücksichtigt, entfernte Acts nicht mehr erinnert. Einzelne Acts kannst du über ihre Glocke ausnehmen.')
        : t('Die Automatik ist aus; einzelne Glocken bleiben möglich. Beim Einschalten ersetzt dein Plan die bisher einzeln gewählten Erinnerungen.')}</p>

      {isNativeApp ? (
        <div className="small muted" aria-live="polite">
          {nativeReminders.busy && <p role="status">{t('Erinnerungen werden aktualisiert …')}</p>}
          {nativeReminders.error && <p role="alert">{nativeReminders.error}</p>}
          {!nativeReminders.busy && nativeReminders.status && (
            <p role="status">{t('Auf dem iPhone geplant: {count} von {total}', { count: app.scheduledReminderCount, total: app.reminderCount })}</p>
          )}
          {!nativeReminders.busy && !nativeReminders.status && !nativeReminders.error && (
            <p role="status">{t('Der iPhone-Status ist noch nicht verfügbar.')}</p>
          )}
          <p>{t('Geplante Erinnerungen funktionieren auch bei geschlossener App und ohne Netz. Fokus und Mitteilungsübersicht können Hinweise verzögern.')}</p>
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
      ) : (
        <p className="small muted">{t('Im Web funktionieren Erinnerungen nur, solange Realm geöffnet ist.')}</p>
      )}
    </section>
  )
}
