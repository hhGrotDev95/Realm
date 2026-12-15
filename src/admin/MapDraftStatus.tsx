import { downloadSketch, readSketch, type MapSketch } from './mapSketch'
import type { useMapDraft } from './useMapDraft'

type Props = {
  draft: ReturnType<typeof useMapDraft>
  slug: string
  base: number | undefined
  sketch: MapSketch
  conflict: boolean
  resume: (content: MapSketch) => void
  discard: () => void
  refresh: () => void
}

const when = (time: number) => new Date(time).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export function MapDraftStatus({ draft, slug, base, sketch, conflict, resume, discard, refresh }: Props) {
  const { candidate, state, saved, error, synced, writing } = draft
  if (base === undefined || state === 'published') return <div className="map-draft" role="alert">
    <span>{state === 'published' ? 'Karte gespeichert. Der neue Stand konnte noch nicht geladen werden.' : 'Die Kartenversion fehlt.'}</span>
    <button className="btn secondary sm" onClick={refresh}>Karte neu laden</button>
  </div>
  if (candidate) {
    const compatible = base === candidate.baseRevision
    const value = compatible ? readSketch(candidate.content, sketch.data.stages) : null
    return <section className="map-draft" aria-label="Persönlicher Zwischenstand">
      <div className="grow">
        <strong>Dein Zwischenstand vom {when(candidate.updatedAt)}</strong>
        <p>{!compatible ? 'Die Festivalkarte wurde inzwischen geändert. Du kannst deinen alten Stand als Datei sichern.' :
          !value ? 'Dieser Zwischenstand lässt sich nicht mehr öffnen. Du kannst ihn als Datei sichern.' :
          'Nur für dich sichtbar. Noch nicht in die Festivalkarte übernommen.'}</p>
        {error && <p role="alert">{error}</p>}
      </div>
      {value && <button className="btn primary sm" onClick={() => resume(value)}>Weiterzeichnen</button>}
      <button className="btn secondary sm" onClick={() => downloadSketch(slug, candidate.baseRevision, candidate.content)}>Kopie herunterladen</button>
      <button className="btn ghost sm" onClick={draft.skip}>Gespeicherte Karte öffnen</button>
      <button className="btn ghost sm" onClick={discard}>Zwischenstand löschen</button>
    </section>
  }
  if (conflict || state === 'conflict') return <div className="map-draft" role="alert">
    <div className="grow"><strong>{conflict ? 'Die Festivalkarte hat einen neueren Stand.' : 'Dein Zwischenstand wurde in einem anderen Tab geändert.'}</strong>
      <p>Es wurde nichts überschrieben. Sichere deine Änderungen als Datei, bevor du neu lädst.</p></div>
    <button className="btn secondary sm" onClick={() => downloadSketch(slug, base, sketch)}>Kopie herunterladen</button>
    <button className="btn secondary sm" onClick={refresh}>Aktuelle Karte laden</button>
  </div>
  if (state === 'loading') return <div className="map-draft" role="status">Suche deinen Zwischenstand …</div>
  if (state === 'off') return <div className="map-draft">Automatische Sicherung aus. Änderungen mit „Karte speichern“ übernehmen.</div>
  if (state === 'unavailable') return <div className="map-draft" role="alert">
    <span>Zwischenstand nicht erreichbar. Deine Arbeit wird gerade nicht automatisch gesichert.</span>
    <button className="btn secondary sm" onClick={draft.retry}>Erneut versuchen</button>
  </div>
  return <div className="map-draft">
    <span className="grow" role="status">{writing ? 'Sichere deinen Zwischenstand …' : error ? 'Nicht gesichert: ' + error :
      !synced ? 'Änderungen noch nicht gesichert' : saved ? 'Privater Zwischenstand gesichert · ' + when(saved.updatedAt) :
      'Automatische Sicherung aktiv · Nur für dich sichtbar · Nach 30 Tagen ohne Änderung gelöscht.'}</span>
    {!synced && !writing && <button className="btn secondary sm" onClick={draft.start}>Jetzt sichern</button>}
  </div>
}
