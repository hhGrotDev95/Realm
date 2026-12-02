import { BarChart3, KeyRound, Scale, MessagesSquare, CalendarClock, Map as MapIcon, CircleHelp, FileUp, LayoutGrid, Palette, ToggleRight, LogOut, Megaphone, Pencil, Plus, RotateCcw, Settings2, Trash2, Wand2 } from 'lucide-react'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { adminApi, ApiError, online, setFestival, type Announcement } from '../api'
import { Branding } from './Branding'
import { Modules } from './Modules'
import { FaqEditor } from './FaqEditor'
import { MapEditor } from './MapEditor'
import { Analytics } from './Analytics'
import { ChatModeration } from './ChatModeration'
import { LegalEditor } from './Legal'
import { AccessPanel, inviteFromUrl, SignIn, sessionState } from './Access'
import { CommunityReports } from './CommunityReports'
import { announcementDraft, announcementForm, announcementPatch, type AnnouncementDraft, type AnnouncementForm } from './announcementDraft'
import { CreateFestival, ImportPanel, Settings, SetupWizard, StagesEditor } from './Setup'
import { AdminEditing, useAdminDraft, useAdminEditing, useAdminForm } from './Editing'
import { Overview } from './Overview'
import { currentSlug } from '../festival'
import { matchPlace, poiForUpdate } from '../updatePoi'
import { night } from '../festivalTime'
import type { ModuleKey } from '../modules'
import { ACTS, actById, DAYS, FESTIVAL, fmt, loadFestivalBundle, on, POIS, STAGES, stageById, type Act, type StageId, type TimetableChange, actTime } from '../data'

const KEY = 'realm.admin'
type Tab = 'overview' | 'legal' | 'access' | 'setup' | 'announcements' | 'timetable' | 'import' | 'stages' | 'map' | 'faq' | 'analytics' | 'chat' | 'branding' | 'modules' | 'settings'

/** Parses "22:30" (or "01:30" after midnight) into festival-day minutes – the same night rule as everywhere (audit F15). */
function parseTime(v: string): number | null {
  const m = v.trim().match(/^(\d{1,2}):(\d{2})$/)
  if (!m) return null
  const h = Number(m[1])
  const min = Number(m[2])
  if (h > 23 || min > 59) return null
  return night(h * 60 + min)
}

export default function Admin() {
  return <AdminEditing><AdminSession /></AdminEditing>
}

function AdminSession() {
  const { leave } = useAdminEditing()
  const [token, setToken] = useState<string | null>(() => {
    try {
      return sessionStorage.getItem(KEY)
    } catch {
      return null
    }
  })
  const [checkedToken, setCheckedToken] = useState<string | null>(null)
  const [msg, setMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null)
  const flash = useCallback((kind: 'ok' | 'err', text: string) => {
    setMsg({ kind, text })
    window.setTimeout(() => setMsg((m) => (m?.text === text ? null : m)), 4000)
  }, [])
  // a stored session that expired, was revoked or never finished two-factor goes back to the sign-in
  useEffect(() => {
    if (!token || !online) return
    let active = true
    sessionState(token).then((st) => {
      if (!active) return
      if (st !== 'gone') { setCheckedToken(token); return }
      try {
        sessionStorage.removeItem(KEY)
      } catch {}
      setToken(null)
    })
    return () => { active = false }
  }, [token])

  if (!online)
    return (
      <AdminShell>
        <div className="card">
          <h2 className="h-display" style={{ fontSize: 24 }}>
            Kein Server konfiguriert
          </h2>
          <p className="muted">Die Veranstalter-Konsole braucht das Realm-Backend. Baue die App mit <code>VITE_API_URL</code>.</p>
        </div>
      </AdminShell>
    )
  if (!token || inviteFromUrl())
    return (
      <AdminShell>
        <SignIn
          onReady={(t) => {
            try {
              sessionStorage.setItem(KEY, t)
            } catch {}
            setToken(t)
          }}
        />
      </AdminShell>
    )
  if (checkedToken !== token) return <AdminShell><p role="status">Prüfe Sitzung …</p></AdminShell>
  return (
    <AdminShell
      onLogout={() => leave(() => {
        adminApi(token).logout().catch(() => {})
        try {
          sessionStorage.removeItem(KEY)
        } catch {}
        setToken(null)
      })}
      msg={msg}
    >
      <Console token={token} flash={flash} />
    </AdminShell>
  )
}

function AdminShell({ children, onLogout, msg }: { children: React.ReactNode; onLogout?: () => void; msg?: { kind: 'ok' | 'err'; text: string } | null }) {
  return (
    <div className="admin">
      <header className="admin-bar">
        <div className="logo" aria-hidden>
          R
        </div>
        <div className="grow">
          <h1 style={{ fontSize: 15, margin: 0, fontWeight: 700 }}>Realm · Veranstalter-Konsole</h1>
          <span className="tiny faint" style={{ display: 'block' }}>
            Gespeicherte Inhalte erscheinen beim nächsten Abruf in App und Web.
          </span>
        </div>
        {onLogout && (
          <button className="btn ghost sm" onClick={onLogout}>
            <LogOut size={16} /> Abmelden
          </button>
        )}
      </header>
      <main className="admin-main">{children}</main>
      {msg && (
        <div className={`toast admin-toast ${msg.kind}`} role="status">
          {msg.text}
        </div>
      )}
    </div>
  )
}

const STATUS: Record<string, string> = { draft: 'Entwurf', published: 'Veröffentlicht', archived: 'Archiviert' }

function Console({ token, flash }: { token: string; flash: (k: 'ok' | 'err', t: string) => void }) {
  const { leave } = useAdminEditing()
  const [tab, setTab] = useState<Tab>('overview')
  const [festivals, setFestivals] = useState<{ slug: string; name: string; status: string }[]>([])
  const [slug, setSlug] = useState(currentSlug)
  const [loaded, setLoaded] = useState<string | null>(null)
  const [version, setVersion] = useState(0)
  const [creating, setCreating] = useState(false)
  const admin = useMemo(() => adminApi(token), [token])

  const loadList = useCallback(() => admin.festivals().then(setFestivals, (e) => flash('err', errText(e))), [admin, flash])
  useEffect(() => {
    loadList()
  }, [loadList])

  /** Re-reads the selected festival after a change (stages, import, status). */
  const reload = useCallback(async (preserveEditor = false) => {
    const b = await admin.bundle(slug)
    loadFestivalBundle(b)
    if (!preserveEditor) setVersion((v) => v + 1)
    loadList()
  }, [admin, slug, loadList])

  // every request below is scoped to the selected festival (X-Festival)
  useEffect(() => {
    let active = true
    setLoaded(null)
    setFestival(slug)
    admin.bundle(slug).then(
      (b) => {
        if (!active) return
        loadFestivalBundle(b)
        // Keep the console's selection across reloads without relying on a visitor preview
        // to overwrite the last successfully opened visitor festival.
        const url = new URL(location.href)
        url.searchParams.set('f', slug)
        history.replaceState(null, '', url.pathname + url.search + url.hash)
        setLoaded(slug)
        if (b.festival.status === 'draft') setTab('setup')
        else setTab((t) => (t === 'setup' ? 'announcements' : t))
      },
      (e) => { if (active) flash('err', errText(e)) },
    )
    return () => { active = false }
  }, [admin, slug, flash])

  if (creating)
    return (
      <CreateFestival
        token={token}
        flash={flash}
        onCancel={() => leave(() => setCreating(false))}
        onCreated={(s) => {
          setCreating(false)
          loadList()
          setSlug(s)
        }}
      />
    )

  return (
    <>
      <div className="row" style={{ gap: 10, marginBottom: 14, flexWrap: 'wrap' }}>
        <label className="admin-field" style={{ marginBottom: 0, maxWidth: 360 }}>
          <span>Festival</span>
          <select className="field" value={slug} onChange={(e) => { const next = e.target.value; if (next !== slug) leave(() => setSlug(next)) }}>
            {!festivals.some((f) => f.slug === slug) && <option value={slug}>{slug}</option>}
            {festivals.map((f) => (
              <option key={f.slug} value={f.slug}>
                {f.name} · {STATUS[f.status] ?? f.status}
              </option>
            ))}
          </select>
        </label>
        <button className="btn secondary" style={{ alignSelf: 'flex-end' }} onClick={() => leave(() => setCreating(true))}>
          <Plus size={17} /> Neues Festival
        </button>
      </div>
      {loaded !== slug ? (
        <p className="muted small">Lade Festival …</p>
      ) : (
        <ConsoleTabs key={`${slug}:${version}`} slug={slug} tab={tab} setTab={setTab} token={token} flash={flash} reload={reload} />
      )}
    </>
  )
}

const TABS: { id: Tab; label: string; icon: typeof Megaphone; draftOnly?: boolean; module?: ModuleKey }[] = [
  { id: 'overview', label: 'Übersicht', icon: LayoutGrid },
  { id: 'setup', label: 'Einrichtung', icon: Wand2, draftOnly: true },
  { id: 'announcements', label: 'Meldungen', icon: Megaphone },
  { id: 'timetable', label: 'Live-Änderungen', icon: CalendarClock },
  { id: 'import', label: 'Import', icon: FileUp },
  { id: 'stages', label: 'Bühnen', icon: LayoutGrid },
  { id: 'map', label: 'Karte', icon: MapIcon },
  { id: 'faq', label: 'FAQ', icon: CircleHelp },
  { id: 'branding', label: 'Branding', icon: Palette },
  { id: 'modules', label: 'Module', icon: ToggleRight },
  { id: 'chat', label: 'Chat-Moderation', icon: MessagesSquare },
  { id: 'analytics', label: 'Auswertung', icon: BarChart3 },
  { id: 'settings', label: 'Status', icon: Settings2 },
  { id: 'legal', label: 'Recht', icon: Scale },
  { id: 'access', label: 'Zugang', icon: KeyRound },
]

function ConsoleTabs({ slug, tab, setTab: setTabRaw, token, flash, reload }: { slug: string; tab: Tab; setTab: (t: Tab) => void; token: string; flash: (k: 'ok' | 'err', t: string) => void; reload: () => Promise<void> }) {
  const { leave } = useAdminEditing()
  const setTab = (next: Tab) => { if (next !== tab) leave(() => setTabRaw(next)) }
  const draft = FESTIVAL.status === 'draft'
  // the setup wizard only exists for drafts; once published the same place shows the status
  if (tab === 'setup' && !draft) tab = 'settings'
  const visible = TABS.filter((t) => (!t.draftOnly || draft) && (!t.module || on(t.module)))
  // an announcement prepared from a cancellation or move in "Live-Änderungen"
  const [annDraft, setAnnDraft] = useState<AnnouncementDraft | null>(null)
  return (
    <>
      {/* narrow screens: one compact picker instead of five rows of tabs; going live stays one tap away (audit D09) */}
      <div className="admin-picker row">
        <label className="admin-field" style={{ marginBottom: 0 }}>
          <span>Bereich</span>
          <select className="field" value={tab} onChange={(e) => setTab(e.target.value as Tab)}>
            {visible.map((t) => (
              <option key={t.id} value={t.id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        {tab !== 'settings' && tab !== 'setup' && (
          <button type="button" className="btn secondary sm" style={{ alignSelf: 'flex-end', minHeight: 44 }} onClick={() => setTab(draft ? 'setup' : 'settings')}>
            {draft ? 'Veröffentlichen' : 'Status'}
          </button>
        )}
      </div>
      <nav className="admin-tabs" role="tablist" aria-label="Bereiche">
        {visible.map((t) => (
          <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => setTab(t.id)}>
            <t.icon size={17} /> {t.label}
          </button>
        ))}
      </nav>
      {tab === 'overview' && <Overview token={token} slug={slug} open={setTab} />}
      {tab === 'setup' && <SetupWizard token={token} flash={flash} slug={slug} reload={reload} />}
      {tab === 'announcements' && (
        <div className="stack" style={{ gap: 16 }}>
          <Announcements key={annDraft ? `draft:${annDraft.title}` : 'new'} token={token} flash={flash} draft={annDraft} onDraftDone={() => setAnnDraft(null)} />
          {on('reports') && <CommunityReports token={token} flash={flash} slug={slug} />}
        </div>
      )}
      {tab === 'timetable' && (
        <Timetable
          token={token}
          flash={flash}
          slug={slug}
          onDraft={(d) => {
            leave(() => { setAnnDraft(d); setTabRaw('announcements') })
          }}
        />
      )}
      {tab === 'import' && (
        <div className="card">
          <ImportPanel token={token} flash={flash} slug={slug} reload={reload} />
        </div>
      )}
      {tab === 'stages' && (
        <div className="card">
          <StagesEditor token={token} flash={flash} slug={slug} reload={reload} />
        </div>
      )}
      {tab === 'legal' && <LegalEditor token={token} flash={flash} slug={slug} reload={reload} />}
      {tab === 'access' && <AccessPanel token={token} flash={flash} slug={slug} />}
      {tab === 'chat' && <ChatModeration token={token} flash={flash} slug={slug} />}
      {tab === 'analytics' && <Analytics token={token} flash={flash} slug={slug} />}
      {tab === 'map' && <MapEditor token={token} flash={flash} slug={slug} reload={reload} />}
      {tab === 'branding' && <Branding token={token} flash={flash} slug={slug} reload={reload} />}
      {tab === 'faq' && <FaqEditor token={token} flash={flash} slug={slug} reload={reload} />}
      {tab === 'modules' && <Modules token={token} flash={flash} slug={slug} reload={reload} />}
      {tab === 'settings' && (
        <div className="card">
          <Settings token={token} flash={flash} slug={slug} reload={reload} />
        </div>
      )}
    </>
  )
}

const errText = (e: unknown) => (e instanceof Error ? e.message : 'Fehler')

const EMPTY_FORM: AnnouncementForm = { title: '', body: '', titleEn: '', bodyEn: '', place: '', severity: 'info', valid: '' }

function Announcements({ token, flash, draft, onDraftDone }: { token: string; flash: (k: 'ok' | 'err', t: string) => void; draft?: AnnouncementDraft | null; onDraftDone?: () => void }) {
  const admin = useMemo(() => adminApi(token), [token])
  const [items, setItems] = useState<Announcement[] | null>(null)
  const [form, setForm] = useState(() => (draft ? { title: draft.title, body: draft.body, titleEn: draft.titleEn, bodyEn: draft.bodyEn, place: draft.place, severity: draft.severity as Announcement['severity'], valid: draft.valid } : EMPTY_FORM))
  const [busy, setBusy] = useState(false)
  const busyRef = useRef(false)
  // editing an active announcement borrows the form; what was typed before (a new one, a prepared draft) comes back afterwards
  const [editing, setEditing] = useState<{ a: Announcement; before: AnnouncementForm; stash: AnnouncementForm } | null>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const stopEditing = () => {
    if (editing) setForm(editing.stash)
    setEditing(null)
  }
  const load = useCallback(() => admin.announcements().then(setItems, (e) => flash('err', errText(e))), [admin, flash])
  useEffect(() => {
    load()
  }, [load])
  const { canLeave } = useAdminEditing()
  useAdminDraft('Meldung', JSON.stringify(form) !== JSON.stringify(editing?.before ?? EMPTY_FORM) || (!!editing && JSON.stringify(editing.stash) !== JSON.stringify(EMPTY_FORM)), busy)
  const validMin = form.valid ? Number(form.valid) : undefined
  // the app links an announcement to the map only when its place names exactly one point – show that here
  const placeMatch = matchPlace(form.place, POIS)
  const placeNames = useMemo(() => [...new Set(POIS.map((p) => p.name))].sort((a, b) => a.localeCompare(b, 'de')), [])
  const placeId = useId()
  const poiId = placeMatch && 'point' in placeMatch ? placeMatch.point.id : null
  const patch = editing ? announcementPatch(editing.before, form, poiId) : null
  const invalid = form.title.trim().length < 3 || (!!form.titleEn.trim() && form.titleEn.trim().length < 3) || (!!form.bodyEn.trim() && !form.titleEn.trim()) || (validMin !== undefined && (!Number.isInteger(validMin) || validMin < 1))
  return (
    <div className="admin-grid">
      <form
        className="card"
        onSubmit={async (e) => {
          e.preventDefault()
          if (busyRef.current) return
          busyRef.current = true
          setBusy(true)
          if (editing) {
            try {
              await admin.updateAnnouncement(editing.a.id, patch!)
              stopEditing()
              flash('ok', 'Meldung geändert – die App zeigt sie beim nächsten erfolgreichen Abruf')
            } catch (e) {
              // Keep the text even when the server record has expired or was deleted elsewhere.
              if (e instanceof ApiError && e.status === 404) {
                flash('err', 'Diese Meldung wurde entfernt oder ist abgelaufen. Deine Eingaben bleiben zum Kopieren erhalten.')
              } else flash('err', errText(e))
            }
            load()
            busyRef.current = false
            setBusy(false)
            return
          }
          try {
            await admin.announce({ title: form.title.trim(), body: form.body.trim() || undefined, titleEn: form.titleEn.trim() || undefined, bodyEn: form.bodyEn.trim() || undefined, place: form.place.trim() || undefined, poi: placeMatch && 'point' in placeMatch ? placeMatch.point.id : undefined, severity: form.severity, validMin, actId: draft?.actId })
            setForm(EMPTY_FORM)
            onDraftDone?.()
            flash('ok', 'Meldung veröffentlicht')
            load()
          } catch (e) {
            flash('err', errText(e))
          }
          busyRef.current = false
          setBusy(false)
        }}
      >
        <h2 className="admin-h">{editing ? 'Meldung bearbeiten' : 'Neue Meldung'}</h2>
        {editing && (
          <p className="tiny faint" style={{ marginTop: -4 }}>
            Alter und Verknüpfungen bleiben erhalten. Eine geänderte Gültigkeit zählt ab dem Speichern.
          </p>
        )}
        <fieldset disabled={busy} style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
        {draft && !editing && (
          <div className="admin-draft small" role="status" data-testid="announcement-draft">
            <span className="grow">Vorausgefüllt aus der Änderung an {draft.source}. Bitte prüfen, dann veröffentlichen.</span>
            <button
              type="button"
              className="btn secondary sm"
              onClick={() => {
                setForm(EMPTY_FORM)
                onDraftDone?.()
              }}
            >
              Verwerfen
            </button>
          </div>
        )}
        <label className="admin-field">
          <span>Titel</span>
          <input ref={titleRef} className="field" value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="z. B. Gewitterwarnung ab 22:30" />
        </label>
        <label className="admin-field">
          <span>Text (optional)</span>
          <textarea className="field" value={form.body} maxLength={1000} onChange={(e) => setForm({ ...form, body: e.target.value })} />
        </label>
        <details className="admin-en">
          <summary>Englische Fassung (optional)</summary>
          <label className="admin-field" style={{ marginTop: 8 }}>
            <span>Titel (Englisch)</span>
            <input className="field" lang="en" value={form.titleEn} maxLength={120} onChange={(e) => setForm({ ...form, titleEn: e.target.value })} placeholder="e.g. Thunderstorm warning from 22:30" />
          </label>
          <label className="admin-field">
            <span>Text (Englisch, optional)</span>
            <textarea className="field" lang="en" value={form.bodyEn} maxLength={1000} onChange={(e) => setForm({ ...form, bodyEn: e.target.value })} />
          </label>
        </details>
        <div className="admin-row">
          <div className="admin-field">
            <label htmlFor={`${placeId}-in`}>Ort (optional)</label>
            <input id={`${placeId}-in`} className="field" list={`${placeId}-list`} value={form.place} maxLength={60} aria-describedby={`${placeId}-hint`} onChange={(e) => setForm({ ...form, place: e.target.value })} placeholder="Kartenpunkt wählen oder frei eingeben" />
            <datalist id={`${placeId}-list`}>
              {placeNames.map((n) => (
                <option key={n} value={n} />
              ))}
            </datalist>
            <span id={`${placeId}-hint`} className={`tiny ${placeMatch && 'point' in placeMatch ? '' : 'faint'}`} aria-live="polite" data-testid="place-match">
              {!form.place.trim()
                ? 'Mit einem Kartenpunkt führt die Meldung in der App direkt dorthin.'
                : placeMatch && 'point' in placeMatch
                  ? `Wird auf der Karte verlinkt: ${placeMatch.point.name}`
                  : placeMatch
                    ? `${placeMatch.ambiguous.length} Kartenpunkte heißen so – die Meldung bekommt keinen Kartenlink.`
                    : 'Kein Kartenpunkt mit diesem Namen – die Meldung erscheint ohne Kartenlink.'}
            </span>
          </div>
          <label className="admin-field">
            <span>Gültig (Min., leer = bis gelöscht)</span>
            <input className="field" inputMode="numeric" value={form.valid} onChange={(e) => setForm({ ...form, valid: e.target.value.replace(/\D/g, '') })} />
          </label>
        </div>
        <fieldset className="admin-field" style={{ border: 0, padding: 0, margin: 0 }}>
          <span>Stufe</span>
          <div className="chips">
            {(
              [
                ['info', 'Info'],
                ['warning', 'Warnung'],
                ['critical', 'Kritisch'],
              ] as const
            ).map(([v, l]) => (
              <button type="button" key={v} className={`chip ${form.severity === v ? 'on' : ''}`} aria-pressed={form.severity === v} onClick={() => setForm({ ...form, severity: v })}>
                {l}
              </button>
            ))}
          </div>
          <span className="tiny faint">Warnung und Kritisch erscheinen in jeder Festivalphase ganz oben auf dem Home-Screen aller Besucher – Info nur in der Update-Liste.</span>
        </fieldset>
        {editing ? (
          <div className="row" style={{ gap: 8 }}>
            <button type="button" className="btn secondary" disabled={busy} onClick={() => { if (JSON.stringify(form) === JSON.stringify(editing.before) || canLeave()) stopEditing() }}>
              Abbrechen
            </button>
            <button className="btn primary grow" disabled={busy || invalid || !Object.keys(patch!).length}>
              {busy ? 'Speichere …' : 'Änderungen speichern'}
            </button>
          </div>
        ) : (
          <button className="btn primary block" disabled={busy || invalid}>
            {busy ? 'Veröffentliche …' : 'Veröffentlichen'}
          </button>
        )}
        </fieldset>
      </form>

      <section className="card">
        <h2 className="admin-h">Aktiv ({items?.length ?? '…'})</h2>
        {items === null ? (
          <p className="muted small">Lade …</p>
        ) : items.length === 0 ? (
          <p className="muted small">Keine aktiven Meldungen.</p>
        ) : (
          <div className="list">
            {items.map((a) => (
              <div key={a.id} className="list-item" style={{ alignItems: 'flex-start', ...(editing?.a.id === a.id ? { outline: '2px solid var(--brand)', outlineOffset: -2 } : {}) }} aria-current={editing?.a.id === a.id ? 'true' : undefined}>
                <div className="grow">
                  <div className="row" style={{ gap: 8 }}>
                    <span className={`tag ${a.severity === 'critical' ? 'crit' : a.severity === 'warning' ? 'warn' : 'official'}`}>{a.severity === 'critical' ? 'Kritisch' : a.severity === 'warning' ? 'Warnung' : 'Info'}</span>
                    <span className="tiny faint">
                      vor {a.ageMin} Min.{a.validMin !== null ? ` · noch ${a.validMin} Min.` : ''}
                    </span>
                  </div>
                  <div style={{ fontWeight: 600, marginTop: 4 }}>{a.title}</div>
                  {a.body && <div className="small muted">{a.body}</div>}
                  {a.actId && actById[a.actId] && <div className="tiny faint">Zur Änderung an {actById[a.actId].artist} – wird beim Zurücksetzen zum Entfernen angeboten</div>}
                  <MapLinkNote a={a} />
                </div>
                <button
                  className="icon-btn"
                  disabled={busy}
                  aria-label={`„${a.title}“ bearbeiten`}
                  aria-pressed={editing?.a.id === a.id}
                  onClick={() => {
                    if (editing && JSON.stringify(form) !== JSON.stringify(editing.before) && !canLeave()) return
                    const before = announcementForm(a)
                    setEditing({ a, before, stash: editing ? editing.stash : form })
                    setForm(before)
                    titleRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' })
                    titleRef.current?.focus({ preventScroll: true })
                  }}
                >
                  <Pencil size={18} />
                </button>
                <button
                  className="icon-btn"
                  disabled={busy}
                  aria-label={`„${a.title}“ entfernen`}
                  onClick={async () => {
                    if (busyRef.current) return
                    if (!confirm(`„${a.title}“ entfernen?`)) return
                    busyRef.current = true
                    setBusy(true)
                    try {
                      await admin.removeAnnouncement(a.id)
                      if (editing?.a.id === a.id) stopEditing()
                      flash('ok', 'Meldung entfernt')
                      load()
                    } catch (e) {
                      flash('err', errText(e))
                    } finally {
                      busyRef.current = false
                      setBusy(false)
                    }
                  }}
                >
                  <Trash2 size={18} />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

// whether the app links this announcement to a map point – older ones carry no poi, so say it here
function MapLinkNote({ a }: { a: Announcement }) {
  if (!a.place && !a.poi) return null
  const point = poiForUpdate({ poi: a.poi ?? undefined, place: a.place ?? undefined }, POIS)
  return (
    <div className={`tiny ${point ? '' : 'faint'}`} data-testid="announcement-map">
      {point ? `Karte: ${point.name}` : `Ort „${a.place ?? a.poi}“ – kein Kartenlink`}
    </div>
  )
}

const dayEn = (date: string) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'UTC' })

function Timetable({ token, flash, slug, onDraft }: { token: string; flash: (k: 'ok' | 'err', t: string) => void; slug: string; onDraft: (d: AnnouncementDraft) => void }) {
  const { canLeave } = useAdminEditing()
  const admin = useMemo(() => adminApi(token), [token])
  const [day, setDay] = useState(0)
  const [changes, setChanges] = useState<TimetableChange[] | null>(null)
  const [edit, setEdit] = useState<Act | null>(null)
  // the last published change, offered as an announcement for everyone (cleared when another act is picked)
  const [published, setPublished] = useState<{ actId: string; draft: AnnouncementDraft } | null>(null)
  // announcements published earlier from a change of this act that no longer describe the timetable
  const [stale, setStale] = useState<{ actId: string; reverted: boolean; items: Announcement[] } | null>(null)
  const checkStale = useCallback(
    async (actId: string, reverted: boolean) => {
      try {
        const items = (await admin.announcements()).filter((a) => a.actId === actId)
        setStale(items.length ? { actId, reverted, items } : null)
      } catch {
        setStale(null) // optional hint: the change itself already succeeded
      }
    },
    [admin],
  )
  // how many synced plans hold each act, so a cancellation or move says whom it reaches;
  // the same aggregates as the analytics tab (groups below minGroup withheld). Optional: on failure the list stays as is.
  const [interest, setInterest] = useState<PlanInterest | null>(null)
  const load = useCallback(
    () =>
      admin.timetableChanges().then(setChanges, (e) => {
        flash('err', errText(e))
        setChanges((c) => c ?? []) // as before: the form still opens, starting from the line-up
      }),
    [admin, flash],
  )
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    let current = true
    admin.analytics(slug).then(
      (d) => current && setInterest({ minGroup: d.minGroup, plans: new Map(d.acts.map((a) => [a.id, a.plans])) }),
      () => current && setInterest(null),
    )
    return () => {
      current = false
    }
  }, [admin, slug])
  const byId = new Map((changes ?? []).map((c) => [c.actId, c]))
  return (
    <div className="admin-grid">
      <section className="card">
        <div className="row" style={{ justifyContent: 'space-between', marginBottom: 8 }}>
          <h2 className="admin-h" style={{ margin: 0 }}>
            Timetable
          </h2>
          <div className="chips">
            {DAYS.map((d) => (
              <button key={d.idx} className={`chip ${day === d.idx ? 'on' : ''}`} aria-pressed={day === d.idx} onClick={() => setDay(d.idx)}>
                {d.label}
              </button>
            ))}
          </div>
        </div>
        <div className="list">
          {ACTS.filter((a) => a.day === day).map((a) => {
            const c = byId.get(a.id)
            return (
              <button
                key={a.id}
                className={`list-item ${edit?.id === a.id ? 'admin-sel' : ''}`}
                onClick={() => {
                  if (edit?.id !== a.id && !canLeave()) return
                  setEdit(a)
                  if (published?.actId !== a.id) setPublished(null)
                }}
              >
                <span style={{ width: 110, flex: 'none', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                  {fmt(a.start)}–{fmt(a.end)}
                </span>
                <span className="grow">
                  <span style={{ fontWeight: 600 }}>{a.artist}</span>
                  <span className="small faint" style={{ display: 'block' }}>
                    {stageById[a.stage].name}
                  </span>
                </span>
                {interest?.plans.has(a.id) && <span className="small faint" style={{ whiteSpace: 'nowrap' }}>{interest.plans.get(a.id)!.toLocaleString('de-DE')} Pläne</span>}
                {c && <span className={`tag ${c.cancelled ? 'crit' : 'warn'}`}>{c.cancelled ? 'Abgesagt' : [c.start !== null && `→ ${fmt(c.start)}`, c.stage && `→ ${stageById[c.stage].name}`].filter(Boolean).join(' ')}</span>}
              </button>
            )
          })}
        </div>
      </section>
      <section className="card">
        {edit && changes === null ? (
          // the form starts from the published change – opening it before that loaded would silently drop what is typed when it arrives
          <p className="muted small" role="status">
            Lade Änderungen …
          </p>
        ) : edit ? (
          <ChangeForm
            key={edit.id + (byId.get(edit.id)?.note ?? '') + JSON.stringify(byId.get(edit.id) ?? null)}
            act={edit}
            change={byId.get(edit.id)}
            interest={interest}
            onSave={async (c) => {
              try {
                await admin.setChange(edit.id, c)
                flash('ok', `${edit.artist}: Änderung veröffentlicht`)
                const d = DAYS[edit.day]
                const draft = announcementDraft(
                  {
                    artist: edit.artist,
                    dayDe: d.label,
                    dayEn: dayEn(d.date),
                    start: edit.start,
                    end: edit.end,
                    stage: stageById[edit.stage].name,
                    cancelled: !!c.cancelled,
                    newStart: c.start,
                    newEnd: c.end,
                    newStage: c.stage ? stageById[c.stage].name : undefined,
                    note: c.note,
                    endsAt: actTime(edit.day, c.end ?? edit.end),
                  },
                  Date.now(),
                )
                setPublished(draft ? { actId: edit.id, draft: { ...draft, actId: edit.id } } : null)
                await load()
                checkStale(edit.id, false)
              } catch (e) {
                flash('err', errText(e))
              }
            }}
            onRevert={async () => {
              try {
                await admin.revertChange(edit.id)
                setPublished(null)
                flash('ok', `${edit.artist}: Originalzeit wiederhergestellt`)
                await load()
                checkStale(edit.id, true)
              } catch (e) {
                flash('err', errText(e))
              }
            }}
          />
        ) : (
          <p className="muted small">Wähle links einen Act, um ihn zu verschieben, die Bühne zu ändern oder ihn abzusagen.</p>
        )}
        {edit && stale?.actId === edit.id && (
          <div className="admin-draft small" role="status" data-testid="stale-announcements" style={{ marginTop: 14 }}>
            <span className="grow">
              {stale.reverted ? `${edit.artist} spielt wieder wie ursprünglich geplant.` : `${edit.artist} hat sich erneut geändert.`}{' '}
              {stale.items.length === 1 ? 'Diese Meldung ist noch aktiv und stimmt nicht mehr' : `Diese ${stale.items.length} Meldungen sind noch aktiv und stimmen nicht mehr`}: {stale.items.map((a) => `„${a.title}“`).join(', ')}
            </span>
            <span className="row" style={{ gap: 8 }}>
              <button
                type="button"
                className="btn primary sm"
                onClick={async () => {
                  const results = await Promise.allSettled(stale.items.map((a) => admin.removeAnnouncement(a.id)))
                  const failed = results.filter((r) => r.status === 'rejected' && !(r.reason instanceof ApiError && r.reason.status === 404)).length
                  if (failed) flash('err', `${failed} Meldung(en) konnten nicht entfernt werden – bitte unter „Meldungen“ erneut versuchen`)
                  else flash('ok', stale.items.length === 1 ? 'Meldung entfernt' : 'Meldungen entfernt')
                  setStale(null)
                }}
              >
                <Trash2 size={16} /> {stale.items.length === 1 ? 'Meldung entfernen' : 'Meldungen entfernen'}
              </button>
              <button type="button" className="btn secondary sm" onClick={() => setStale(null)}>
                Behalten
              </button>
            </span>
          </div>
        )}
        {edit && published?.actId === edit.id && (
          <div className="admin-draft small" role="status" data-testid="offer-announcement" style={{ marginTop: 14 }}>
            <span className="grow">
              Die Änderung ist live. Wer {edit.artist} geplant hat, sieht sie auf Home, alle anderen nur im Line-up. {published.draft.severity === 'warning' ? 'Eine Warnung erreicht alle Besucher:innen ganz oben auf Home.' : 'Eine Meldung erreicht alle Besucher:innen in den Updates.'}
            </span>
            <button type="button" className="btn primary sm" onClick={() => onDraft(published.draft)}>
              <Megaphone size={16} /> Meldung vorbereiten
            </button>
          </div>
        )}
      </section>
    </div>
  )
}

type PlanInterest = { minGroup: number; plans: Map<string, number> }

/** who a change reaches: planned acts get a notice on Home, everyone sees the line-up mark */
function PlanReach({ act, interest }: { act: Act; interest: PlanInterest | null }) {
  if (!interest) return null
  const n = interest.plans.get(act.id)
  return (
    <p className="small muted" data-testid="plan-reach" style={{ margin: '0 0 12px' }}>
      {n
        ? `In ${n.toLocaleString('de-DE')} abgeglichenen Plänen – diese Besucher:innen sehen die Änderung als Hinweis auf Home.`
        : `In weniger als ${interest.minGroup} abgeglichenen Plänen (oder keinem). Kleinere Zahlen zeigt die Konsole nicht.`}
    </p>
  )
}

function ChangeForm({ act, change, interest, onSave, onRevert }: { act: Act; change?: TimetableChange; interest: PlanInterest | null; onSave: (c: { start?: number; end?: number; stage?: StageId; cancelled?: boolean; note?: string }) => Promise<void>; onRevert: () => Promise<void> }) {
  const [start, setStart] = useState(fmt(change?.start ?? act.start))
  const [end, setEnd] = useState(fmt(change?.end ?? act.end))
  const [stage, setStage] = useState<StageId>(change?.stage ?? act.stage)
  const [cancelled, setCancelled] = useState(change?.cancelled ?? false)
  const [note, setNote] = useState(change?.note ?? '')
  const [busy, setBusy] = useState(false)
  useAdminForm('Auftritt', { start, end, stage, cancelled, note }, busy)
  const s = parseTime(start)
  const e = parseTime(end)
  const timeErr = s === null || e === null ? 'Zeit im Format HH:MM' : e <= s ? 'Ende muss nach dem Beginn liegen' : null
  const moved = s !== act.start || e !== act.end
  const restaged = stage !== act.stage
  const nothing = !moved && !restaged && !cancelled
  const shift = (d: number) => {
    if (s === null || e === null) return
    setStart(fmt(s + d))
    setEnd(fmt(e + d))
  }
  return (
    <form
      onSubmit={async (ev) => {
        ev.preventDefault()
        setBusy(true)
        await onSave({ ...(moved ? { start: s!, end: e! } : {}), ...(restaged ? { stage } : {}), cancelled, note: note.trim() || undefined })
        setBusy(false)
      }}
    >
      <h2 className="admin-h">{act.artist}</h2>
      <p className="small faint" style={{ marginTop: -6 }}>
        Veröffentlicht: {DAYS[act.day].label} {fmt(act.start)}–{fmt(act.end)} · {stageById[act.stage].name}
      </p>
      <PlanReach act={act} interest={interest} />
      <div className="admin-row">
        <label className="admin-field">
          <span>Beginn</span>
          <input className="field" value={start} onChange={(ev) => setStart(ev.target.value)} inputMode="numeric" aria-invalid={!!timeErr} />
        </label>
        <label className="admin-field">
          <span>Ende</span>
          <input className="field" value={end} onChange={(ev) => setEnd(ev.target.value)} inputMode="numeric" aria-invalid={!!timeErr} />
        </label>
      </div>
      <div className="chips" style={{ marginBottom: 6 }}>
        {[-15, -5, 5, 15, 30].map((d) => (
          <button type="button" key={d} className="chip" onClick={() => shift(d)}>
            {d > 0 ? '+' : '−'}
            {Math.abs(d)} Min.
          </button>
        ))}
      </div>
      {timeErr && (
        <p className="small" role="alert" style={{ color: 'var(--crit)', margin: '4px 0 10px' }}>
          {timeErr}
        </p>
      )}
      <label className="admin-field">
        <span>Bühne</span>
        <select className="field" value={stage} onChange={(ev) => setStage(ev.target.value as StageId)}>
          {STAGES.map((st) => (
            <option key={st.id} value={st.id}>
              {st.name}
            </option>
          ))}
        </select>
      </label>
      <label className="row small" style={{ gap: 10, margin: '6px 0 14px', minHeight: 44 }}>
        <input type="checkbox" checked={cancelled} onChange={(ev) => setCancelled(ev.target.checked)} style={{ width: 22, height: 22 }} />
        Auftritt absagen
      </label>
      <label className="admin-field">
        <span>Hinweis für Besucher (optional)</span>
        <input className="field" value={note} maxLength={140} onChange={(ev) => setNote(ev.target.value)} placeholder="z. B. Technischer Umbau" />
      </label>
      <div className="row" style={{ gap: 8 }}>
        <button className="btn primary grow" disabled={busy || !!timeErr || nothing}>
          {nothing ? 'Keine Änderung' : busy ? 'Speichere …' : 'Änderung veröffentlichen'}
        </button>
        {change && (
          <button
            type="button"
            className="btn secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              await onRevert()
              setBusy(false)
            }}
          >
            <RotateCcw size={16} /> Zurücksetzen
          </button>
        )}
      </div>
    </form>
  )
}
