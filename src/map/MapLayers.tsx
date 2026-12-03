import { useEffect, useMemo, useState } from 'react'
import { t } from '../i18n'
import { type GeoAnchor, type MapPlan, type Point } from './plan'

import { FULL_MAP, visibleTiles, type MapViewport } from './tiles'
export { FULL_MAP, type MapViewport } from './tiles'

export function MapTiles({ geo, viewport = FULL_MAP, scale = 1, onError, clipToMap = true }: { geo: GeoAnchor; viewport?: MapViewport; scale?: number; onError: () => void; clipToMap?: boolean }) {
  const tiles = useMemo(() => visibleTiles(geo, viewport, scale, clipToMap), [geo, viewport, scale, clipToMap])
  return <g aria-hidden="true" data-testid="map-tiles">{tiles.map(tile => <image key={tile.key} href={`https://tile.openstreetmap.org/${tile.key}.png`} x={tile.x} y={tile.y} width={tile.size} height={tile.size} onError={onError} />)}</g>
}
export function MapAttribution({ failed }: { failed: boolean }) {
  return <div className="map-attribution">
    {failed && <span role="status">{t('Kartenunterlage nicht erreichbar. Eingezeichnete Orte und Wege bleiben sichtbar.')} </span>}
    © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> {t('Mitwirkende')}
  </div>
}
export function useMapTiles() {
  const [enabled, enable] = useState(false), [failed, setFailed] = useState(false)
  useEffect(() => { if (!enabled) setFailed(false) }, [enabled])
  return { enabled, enable, failed, fail: () => setFailed(true) }
}
export const pointList = (points: Point[]) => points.map(p => `${p.x},${p.y}`).join(' ')
export function PlanGeometry({ plan, showNodes = false, showPaths = true }: { plan: MapPlan; showNodes?: boolean; showPaths?: boolean }) {
  const nodes = new Map(plan.nodes.map(n => [n.id, n]))
  return <g pointerEvents="none" data-testid="map-geometry">
    {plan.boundary.length > 0 && <polygon points={pointList(plan.boundary)} fill="rgba(126,91,255,.07)" stroke="#9b7aff" strokeWidth="3" strokeDasharray={plan.boundary.length < 3 ? '6 5' : undefined} />}
    {showPaths && plan.edges.map((edge, i) => { const a = nodes.get(edge.from), b = nodes.get(edge.to); return a && b ? <line key={i} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={edge.blocked ? '#f87171' : '#2dd4bf'} strokeWidth="5" strokeDasharray={edge.blocked ? '7 5' : undefined} opacity=".8" /> : null })}
    {plan.barriers.map((wall, i) => <polyline key={i} points={pointList(wall)} fill="none" stroke="#fb7185" strokeWidth="7" strokeLinecap="round" />)}
    {showNodes && plan.nodes.map(node => <g key={node.id}><circle cx={node.x} cy={node.y} r="8" fill="#0c7169" stroke="#fff" strokeWidth="2" /><text x={node.x + 12} y={node.y - 12} className="ed-label">{node.id}</text></g>)}
  </g>
}
