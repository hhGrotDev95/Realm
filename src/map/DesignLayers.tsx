import { useEffect, useRef, useState } from 'react'
import { t } from '../i18n'
import { MAP_W, MAP_H, mapIssues, designSources, type AerialSource, type MapPlan, type MapArea, type MapPoi, type Point } from './plan'
import { AERIAL_PROVIDERS } from './reference'
import { pointList, PlanGeometry } from './MapLayers'
import { pinInk } from '../screens/mapIcons'

export function DesignAreas({ plan, labels = true, onSelect }: { plan: MapPlan; labels?: boolean; onSelect?: (id: string) => void }) {
  return <g data-testid="design-areas">{plan.design?.areas.map(area => <g key={area.id}>
    <polygon data-area-id={area.id} points={pointList(area.points)} fill={area.color} stroke="#f8fafc" strokeOpacity=".65" strokeWidth="1.5"
      onPointerDown={onSelect ? e => { e.stopPropagation(); onSelect(area.id) } : undefined}
      onClick={onSelect ? e => e.stopPropagation() : undefined} style={{ pointerEvents: onSelect ? 'auto' : 'none', cursor: onSelect ? 'pointer' : undefined }} />
    {labels && <text x={area.label.x} y={area.label.y} textAnchor="middle" dominantBaseline="central" fill={pinInk(area.color)} fontSize={area.labelSize} fontWeight="800" transform={`rotate(${area.labelAngle} ${area.label.x} ${area.label.y})`} pointerEvents="none">{area.name}</text>}
  </g>)}</g>
}

export function AerialCredit({ source, adapted = false }: { source: AerialSource; adapted?: boolean }) {
  const provider = AERIAL_PROVIDERS[source]
  return <div className="map-attribution" data-aerial-credit={source}>{adapted && <>{t('Kartengeometrie nach')} </>}<a href={provider.creditUrl} target="_blank" rel="noreferrer">© {provider.credit}</a> / <a href={provider.licenseUrl} target="_blank" rel="noreferrer">CC-BY 4.0</a>{adapted && <> · {t('bearbeitet')}</>}</div>
}

export function DesignCredit({ plan }: { plan: MapPlan }) {
  return designSources(plan.design?.source ?? 'own').map(source => <AerialCredit key={source} source={source} adapted />)
}

/** Schematic extruded plan, not photogrammetry or terrain/elevation measurements. */
export function DesignPreview({ plan, pois, onClose }: { plan: MapPlan; pois: (MapPoi & { name: string })[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [angle, setAngle] = useState(-25), [zoom, setZoom] = useState(1)
  useEffect(() => { const el = dialog.current!; el.showModal(); return () => { if (el.open) el.close() } }, [])
  const rad = angle * Math.PI / 180, c = Math.cos(rad), s = Math.sin(rad)
  const project = (p: Point, height = 0): Point => ({ x: (p.x - MAP_W / 2) * c - (p.y - MAP_H / 2) * s, y: ((p.x - MAP_W / 2) * s + (p.y - MAP_H / 2) * c) * .58 - height * 3 })
  const corners = [{ x: 0, y: 0 }, { x: MAP_W, y: 0 }, { x: MAP_W, y: MAP_H }, { x: 0, y: MAP_H }]
  const byDepth = (a: MapArea) => a.points.reduce((sum, p) => sum + project(p).y, 0) / a.points.length
  // Flat zones are the base layer: a large site polygon must never cover a
  // building merely because its centroid lies nearer the camera.
  const areas = [
    ...(plan.design?.areas ?? []).filter(a => a.height === 0),
    ...(plan.design?.areas ?? []).filter(a => a.height > 0).sort((a, b) => byDepth(a) - byDepth(b)),
  ]
  const transform = `matrix(${c} ${s * .58} ${-s} ${c * .58} ${-MAP_W / 2 * c + MAP_H / 2 * s} ${(-MAP_W / 2 * s - MAP_H / 2 * c) * .58})`
  return <dialog ref={dialog} className="map-design-dialog" aria-labelledby="map-design-title" onCancel={e => { e.preventDefault(); onClose() }}>
    <header className="row"><div className="grow"><h2 id="map-design-title">{t('3D-Vorschau')}</h2><p className="small muted">{t('Gestalteter Geländeplan ohne Luftbild. Höhen sind schematisch überhöht; keine Geländevermessung.')}</p></div><button className="btn secondary sm" onClick={onClose}>{t('Schließen')}</button></header>
    <svg role="img" aria-label={t('Räumlicher Geländeplan')} viewBox={`${-850 / zoom} ${-650 / zoom} ${1700 / zoom} ${1200 / zoom}`} data-testid="design-3d">
      <polygon points={pointList(corners.map(p => project(p)))} fill={plan.design?.background ?? '#171b23'} stroke="#475569" />
      {areas.map(a => <g key={a.id} data-area-height={a.height}>
        {a.height > 0 && a.points.map((p, i) => { const q = a.points[(i + 1) % a.points.length]; return <g key={i}><polygon points={pointList([project(p), project(q), project(q, a.height), project(p, a.height)])} fill={a.color} stroke="#0f172a" strokeWidth="1" /><polygon points={pointList([project(p), project(q), project(q, a.height), project(p, a.height)])} fill="#000" opacity=".28" /></g> })}
        <polygon points={pointList(a.points.map(p => project(p, a.height)))} fill={a.color} stroke="#f8fafc" strokeOpacity=".6" strokeWidth="1.5" />
        <text x={project(a.label, a.height).x} y={project(a.label, a.height).y} fill={pinInk(a.color)} textAnchor="middle" fontSize={a.labelSize} fontWeight="800">{a.name}</text>
      </g>)}
      <g transform={transform}><PlanGeometry plan={plan} showPaths={plan.verified && mapIssues(plan, pois).length === 0} /></g>
      {pois.map(p => { const at = project(p); return <g key={p.id} transform={`translate(${at.x} ${at.y})`}><circle r="8" fill="#fff" stroke="#111827" strokeWidth="3" /><text y="-14" textAnchor="middle" className="ed-label" style={{ fontSize: 17 }}>{p.name}</text></g> })}
    </svg>
    <div className="admin-row"><label className="admin-field"><span>{t('Drehung')} · {angle}°</span><input aria-label={t('Drehung')} type="range" min="-180" max="180" value={angle} onChange={e => setAngle(Number(e.target.value))} /></label><label className="admin-field"><span>{t('Zoom')} · {Math.round(zoom * 100)} %</span><input aria-label={t('Zoom')} type="range" min=".7" max="2.5" step=".1" value={zoom} onChange={e => setZoom(Number(e.target.value))} /></label></div>
    <DesignCredit plan={plan} />
  </dialog>
}
