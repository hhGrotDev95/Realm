import { LazyMotion } from 'framer-motion'
import { lazy, StrictMode, Suspense, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { bootFestival, previousFestivalSlug, switchFestival } from './festival'
import { AppProvider } from './store'
import '@fontsource-variable/inter'
import '@fontsource-variable/bricolage-grotesque'
import './styles.css'
import { t } from './i18n'
import { isNativeApp } from './platform'
import { bootSecureSession } from './secureSession'
import { startNativeInvitations, subscribeInvitations, takeInitialInvitation } from './nativeInvitations'
import { invitationPath } from './invitations'
import { startNativeReminders, subscribeReminderActions, takeInitialReminder } from './nativeReminders'
import { reminderPath } from './reminders'

// The organizer console lives at /#admin and is loaded only there.
const Admin = lazy(() => import('./admin/Admin'))
const isAdmin = () => location.hash.startsWith('#admin')
const loadMotion = () => import('./motionFeatures').then((m) => m.default)
const root = createRoot(document.getElementById('root')!)

function FailedBootLinkIntake() {
  useEffect(() => {
    const invitations = subscribeInvitations(invitation => location.assign(invitationPath(invitation)))
    const reminders = subscribeReminderActions(action => location.assign(reminderPath(action)))
    return () => { invitations(); reminders() }
  }, [])
  return null
}

function BootError({ error }: { error: string }) {
  const previous = previousFestivalSlug()
  return (
    <div className="stagewrap">
      <FailedBootLinkIntake />
      <div className="card" style={{ maxWidth: 360, margin: 16, textAlign: 'center' }} role="alert">
        <h1 className="h-display" style={{ fontSize: 24, marginBottom: 8 }}>
          {t('Festival nicht erreichbar')}
        </h1>
        <p className="muted small">{t('Die Festivaldaten konnten nicht geladen werden und sind auf diesem Gerät noch nicht gespeichert. ({error})', { error })}</p>
        <button className="btn primary block" onClick={() => location.reload()}>
          {t('Erneut versuchen')}
        </button>
        {previous && <button className="btn ghost block" onClick={() => switchFestival(previous)}>
          {t('Zurück zum letzten Festival')}
        </button>}
      </div>
    </div>
  )
}

if (isAdmin()) {
  root.render(
    <StrictMode>
      <LazyMotion features={loadMotion} strict>
        <Suspense fallback={null}>
          <Admin />
        </Suspense>
      </LazyMotion>
    </StrictMode>,
  )
} else {
  Promise.all([startNativeInvitations(), startNativeReminders()]).then(() => {
    const invitation = takeInitialInvitation()
    const reminder = takeInitialReminder()
    if (reminder) history.replaceState(null, '', reminderPath(reminder))
    if (invitation) history.replaceState(null, '', invitationPath(invitation))
    return bootSecureSession()
  }).then(() => bootFestival()).then((boot) => {
    if (!boot.ok) return root.render(<BootError error={boot.error} />)
    // newer festival data arrived after rendering the cached copy: let the app re-read it
    boot.fresh.then((changed) => changed && window.dispatchEvent(new Event('realm:festival-updated')))
    root.render(
      <StrictMode>
        <LazyMotion features={loadMotion} strict>
          <AppProvider>
            <App />
          </AppProvider>
        </LazyMotion>
      </StrictMode>,
    )
  }).catch(() => root.render(
    <div className="stagewrap"><div className="card" role="alert">
      <FailedBootLinkIntake />
      <h1>{t('Sitzung nicht verfügbar')}</h1>
      <p>{t('Entsperre dein iPhone und versuche es erneut. Deine gespeicherten Daten werden nicht zurückgesetzt.')}</p>
      <button className="btn primary" onClick={() => location.reload()}>{t('Erneut versuchen')}</button>
    </div></div>,
  ))
}
window.addEventListener('hashchange', () => location.reload())

// Capacitor bundles all app assets; only the website needs the service-worker shell cache.
if (!isNativeApp && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}))
}
