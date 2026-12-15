import { AREA_KINDS, type MapArea } from '../map/plan'
import { areaFrame } from '../map/shapes'

export const AREA_LABEL: Record<MapArea['kind'], string> = { zone: 'Bereich', stage: 'Bühnenfläche', building: 'Gebäude', camping: 'Camping', food: 'Gastronomie', green: 'Grünfläche', water: 'Wasserfläche', restricted: 'Sperrfläche' }
export const AREA_COLOR: Record<MapArea['kind'], string> = { zone: '#334155', stage: '#ff4757', building: '#64748b', camping: '#84cc16', food: '#f97316', green: '#166534', water: '#0369a1', restricted: '#7c3aed' }
export function AreaInspector({ area, patch, remove, duplicate, reorder, index, count, selectLabel, metersPerUnit, keepRatio, setKeepRatio, transform }: { area: MapArea; patch: (p: Partial<MapArea>, geometry?: boolean) => void; remove: () => void; duplicate: () => void; reorder: (delta: number) => void; index: number; count: number; selectLabel: () => void; metersPerUnit: number | null; keepRatio: boolean; setKeepRatio: (value: boolean) => void; transform: (width: number, depth: number, rotation: number) => void }) {
  const frame = areaFrame(area), unit = metersPerUnit ?? 1, unitLabel = metersPerUnit === null ? 'Planeinheiten' : 'm'
  const size = (axis: 'width' | 'depth', text: string) => {
    if (!text) return
    const value = Number(text) / unit, scale = value / frame[axis]
    transform(axis === 'width' ? value : keepRatio ? frame.width * scale : frame.width, axis === 'depth' ? value : keepRatio ? frame.depth * scale : frame.depth, frame.rotation)
  }
  return <section className="card area-inspector"><h3 className="admin-h">Fläche bearbeiten</h3>
    <label className="admin-field"><span>Flächenname</span><input className="field" maxLength={60} value={area.name} onChange={e => patch({ name: e.target.value }, false)} /></label>
    <label className="admin-field"><span>Flächentyp</span><select aria-label="Flächentyp" className="field" value={area.kind} onChange={e => { const kind = e.target.value as MapArea['kind']; patch({ kind, blocked: ['stage', 'building', 'water', 'restricted'].includes(kind), walkable: ['zone', 'camping', 'green'].includes(kind) }) }}>{AREA_KINDS.map(k => <option key={k} value={k}>{AREA_LABEL[k]}</option>)}</select></label>
    <div className="admin-row"><label className="admin-field"><span>Flächenbreite ({unitLabel})</span><input className="field" type="number" min={unit} step="any" value={Number((frame.width * unit).toFixed(2))} onChange={e => size('width', e.target.value)} /></label><label className="admin-field"><span>Flächentiefe ({unitLabel})</span><input className="field" type="number" min={unit} step="any" value={Number((frame.depth * unit).toFixed(2))} onChange={e => size('depth', e.target.value)} /></label></div>
    <label className="row small"><input type="checkbox" checked={keepRatio} onChange={e => setKeepRatio(e.target.checked)} /> Proportionen beibehalten</label>
    <label className="admin-field"><span>Flächendrehung (°)</span><input className="field" type="number" min="-180" max="180" step="1" value={Number(frame.rotation.toFixed(2))} onChange={e => { if (e.target.value) transform(frame.width, frame.depth, Number(e.target.value)) }} /></label>
    <p className="tiny muted">Den quadratischen Griff außerhalb der Fläche zum Skalieren ziehen. Maße folgen dem eingestellten Kartenmaßstab; der Mittelpunkt bleibt beim Vergrößern und Drehen erhalten.</p>
    <div className="admin-row"><label className="admin-field"><span>Flächenfarbe</span><input className="field" type="color" value={area.color} onChange={e => patch({ color: e.target.value }, false)} /></label><label className="admin-field"><span>Höhe (m)</span><input className="field" type="number" min="0" max="60" step=".5" value={area.height} onChange={e => patch({ height: Math.max(0, Math.min(60, Number(e.target.value))) }, false)} /></label></div>
    <label className="row small"><input type="checkbox" checked={area.blocked} onChange={e => patch({ blocked: e.target.checked, ...(e.target.checked ? { walkable: false } : {}) })} /> Fläche für Wege sperren</label>
    <label className="row small"><input type="checkbox" checked={!!area.walkable} disabled={area.blocked} onChange={e => patch({ walkable: e.target.checked })} /> Frei begehbare Fläche</label>
    <p className="tiny muted">Auf einer freien Wiese werden Routen innerhalb der Fläche berechnet. Wege verbinden getrennte Flächen; Wände und Sperren bleiben wirksam.</p>
    <p className="tiny muted">Gebäude und Sperrflächen sind anfangs gesperrt. Offene Wege dürfen gesperrte Flächen weder schneiden noch berühren.</p>
    <div className="admin-row"><label className="admin-field"><span>Schriftgröße</span><input className="field" type="number" min="8" max="64" value={area.labelSize} onChange={e => patch({ labelSize: Math.max(8, Math.min(64, Number(e.target.value))) }, false)} /></label><label className="admin-field"><span>Textwinkel (°)</span><input className="field" type="number" min="-180" max="180" value={area.labelAngle} onChange={e => patch({ labelAngle: Math.max(-180, Math.min(180, Number(e.target.value))) }, false)} /></label></div>
    <button className="btn secondary sm" onClick={selectLabel}>Beschriftung verschieben</button>
    <div className="map-editor-toolbar" style={{ marginTop: 12 }}><button className="btn ghost sm" disabled={index === count - 1} onClick={() => reorder(1)}>Eine Ebene nach vorn</button><button className="btn ghost sm" disabled={index === 0} onClick={() => reorder(-1)}>Eine Ebene zurück</button><button className="btn secondary sm" onClick={duplicate}>Fläche duplizieren</button><button className="btn ghost sm" onClick={remove}>Fläche löschen</button></div>
    <p className="tiny muted">Eckpunkte auf der Karte ziehen oder per Pfeiltasten bzw. Positionsfeldern ändern. Rückgängig stellt gelöschte Flächen wieder her.</p>
  </section>
}
