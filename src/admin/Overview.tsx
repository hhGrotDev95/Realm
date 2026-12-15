import { useEffect, useMemo, useState } from 'react'
import { adminApi, type Readiness } from '../api'
import { ACTS, FESTIVAL, STAGES } from '../data'

type Destination = 'announcements' | 'timetable' | 'map' | 'import' | 'settings' | 'setup' | 'access'
const statusText = { draft: 'Entwurf', published: 'Veröffentlicht', archived: 'Archiviert' }
function actionLabel(action: string) {
  if (action.includes('/announcements')) return action.startsWith('DELETE') ? 'Meldung entfernt' : 'Meldung gespeichert'
  if (action.includes('/timetable/')) return 'Live-Timetable geändert'
  // The audit endpoint records dry runs at this same path and has no payload details.
  if (action.includes('/import')) return 'Timetable-Import geprüft oder durchgeführt'
  if (action.endsWith('/map-draft')) return action.startsWith('DELETE') ? 'Kartenentwurf entfernt' : 'Kartenentwurf gesichert'
  if (action.endsWith('/map')) return 'Karte gespeichert'
  if (action.includes('/faq')) return 'FAQ geändert'
  if (action.includes('/legal')) return 'Rechtstexte geändert'
  if (action.includes('/theme')) return 'Branding gespeichert'
  if (action.includes('/modules')) return 'Module geändert'
  return 'Vorgang in der Festivalverwaltung'
}

export function Overview({ token, slug, open }: { token: string; slug: string; open: (tab: Destination) => void }) {
  const admin = useMemo(() => adminApi(token), [token])
  const [checks, setChecks] = useState<Readiness[] | null>(null)
  const [log, setLog] = useState<Awaited<ReturnType<typeof admin.audit>> | null>(null)
  const [failed, setFailed] = useState<string[]>([])
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let active = true
    setChecks(null); setLog(null); setFailed([])
    void Promise.allSettled([admin.readiness(slug), admin.audit(slug)]).then(([readiness, audit]) => {
      if (!active) return
      const errors: string[] = []
      if (readiness.status === 'fulfilled') setChecks(readiness.value.checks)
      else errors.push('Datenprüfung')
      if (audit.status === 'fulfilled') setLog(audit.value)
      else errors.push('Änderungsprotokoll')
      setFailed(errors)
    })
    return () => { active = false }
  }, [admin, slug, attempt])
  const missing = checks?.filter(c => c.kind === 'data' && !c.ok)
  return <div className="stack" style={{ gap: 16 }}>
    <section className="card">
      <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}>
        <div className="grow"><h2 className="admin-h">Übersicht · {FESTIVAL.name}</h2><p className="small muted">{ACTS.length} Acts · {STAGES.length} Bühnen · {FESTIVAL.timezone}</p></div>
        <span className="tag">{statusText[FESTIVAL.status]}</span>
      </div>
      <p className="small muted">{FESTIVAL.status === 'published' ? 'Gespeicherte Inhaltsänderungen werden in App und Website beim nächsten erfolgreichen Abruf sichtbar.' : 'Vor der Veröffentlichung Daten prüfen und die Besucher-Vorschau ansehen.'}</p>
      <div className="admin-quick-actions">
        <button className="btn primary" onClick={() => open('announcements')}>Meldung verfassen</button>
        <button className="btn secondary" onClick={() => open('timetable')}>Auftritt ändern</button>
        <button className="btn secondary" onClick={() => open('map')}>Karte bearbeiten</button>
        <button className="btn secondary" onClick={() => open('import')}>Timetable importieren</button>
      </div>
    </section>
    {failed.length > 0 && <div className="card" role="alert"><p>{failed.join(' und ')} konnten nicht geladen werden. Der Prüfstand ist unvollständig.</p><button className="btn secondary" onClick={() => setAttempt(n => n + 1)}>Erneut laden</button></div>}
    <div className="admin-grid">
      <section className="card">
        <h2 className="admin-h">Vor der Veröffentlichung</h2>
        {!checks && !failed.includes('Datenprüfung') && <p className="small muted">Prüfe Festivaldaten …</p>}
        {missing && (missing.length ? <ul className="admin-task-list">{missing.map(c => <li key={c.id}>{c.text}</li>)}</ul> : <p className="small">Die technischen Datenprüfungen sind erfüllt. Die inhaltliche Freigabe und Bestätigungen erfolgen unter „Status“.</p>)}
        <button className="btn secondary" onClick={() => open(FESTIVAL.status === 'draft' ? 'setup' : 'settings')}>{FESTIVAL.status === 'draft' ? 'Einrichtung fortsetzen' : 'Prüfung und Status öffnen'}</button>
      </section>
      <section className="card">
        <h2 className="admin-h">Letzte Vorgänge</h2>
        {!log && !failed.includes('Änderungsprotokoll') && <p className="small muted">Lade Änderungen …</p>}
        {log?.length === 0 && <p className="small muted">Noch keine Änderungen protokolliert.</p>}
        <ul className="admin-task-list">{log?.slice(0, 4).map((entry, i) => <li key={`${entry.at}:${i}`}><strong>{entry.status >= 400 ? `Vorgang fehlgeschlagen (HTTP ${entry.status})` : actionLabel(entry.action)}</strong><span className="small muted" style={{ display: 'block' }}>{entry.by} · {new Date(entry.at).toLocaleString('de-DE')}</span></li>)}</ul>
        <button className="btn ghost" onClick={() => open('access')}>Vollständiges Protokoll</button>
      </section>
    </div>
  </div>
}
