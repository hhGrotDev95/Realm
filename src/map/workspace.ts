import { MAP_W, MAP_H, fromGeo, toGeo, polygonInvalid, parseMapPlan, type GeoAnchor, type MapPlan, type Point } from './plan.ts'
import { FULL_MAP, type MapViewport } from './tiles.ts'

export function readCoordinates(text: string) {
  const match = text.trim().match(/(?:@|map=\d+\/)?(-?\d+(?:\.\d+)?)\s*[,/]\s*(-?\d+(?:\.\d+)?)/)
  if (!match) throw new Error('Bitte Koordinaten wie 50.55, 13.65 oder einen vollständigen Kartenlink eingeben.')
  const lat = Number(match[1]), lng = Number(match[2])
  if (Math.abs(lat) > 80 || Math.abs(lng) > 179) throw new Error('Koordinaten liegen außerhalb des unterstützten Bereichs.')
  return { lat, lng }
}
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(max, n))
/** Camera navigation never changes stored coordinates or the walking review. */
export function limitCamera(view: MapViewport, geo: GeoAnchor | null): MapViewport {
  const nw = geo ? fromGeo(85, -180, geo) : { x: 0, y: 0 }
  const se = geo ? fromGeo(-85, 180, geo) : { x: MAP_W, y: MAP_H }
  const maxWidth = Math.min(se.x - nw.x, (se.y - nw.y) * MAP_W / MAP_H)
  const width = clamp(view.width, geo ? 20 * MAP_W / geo.widthMeters : 20, maxWidth), height = width * MAP_H / MAP_W
  return { width, height, x: clamp(view.x, nw.x, se.x - width), y: clamp(view.y, nw.y, se.y - height) }
}
export function zoomCamera(view: MapViewport, factor: number, anchor: Point, geo: GeoAnchor | null) {
  const size = limitCamera({ ...view, width: view.width * factor }, geo)
  return limitCamera({ ...size, x: view.x + anchor.x * (view.width - size.width), y: view.y + anchor.y * (view.height - size.height) }, geo)
}
export function cameraAt(lat: number, lng: number, geo: GeoAnchor, widthMeters = 2000) {
  const center = fromGeo(lat, lng, geo), width = widthMeters / geo.widthMeters * MAP_W
  return limitCamera({ x: center.x - width / 2, y: center.y - width * MAP_H / MAP_W / 2, width, height: width * MAP_H / MAP_W }, geo)
}
export function fitCamera(points: Point[], geo: GeoAnchor | null) {
  if (!points.length) return FULL_MAP
  const left = Math.min(...points.map(p => p.x)), right = Math.max(...points.map(p => p.x)), top = Math.min(...points.map(p => p.y)), bottom = Math.max(...points.map(p => p.y))
  const width = Math.max(right - left, (bottom - top) * MAP_W / MAP_H, 20) * 1.15, height = width * MAP_H / MAP_W
  return limitCamera({ x: (left + right - width) / 2, y: (top + bottom - height) / 2, width, height }, geo)
}
type Layout<T extends Point> = { plan: MapPlan; stages: Record<string, Point>; pois: T[]; siteMap: string | null }
/** Fit a new working frame while retaining the real-world position of existing objects. */
export function frameWorkspace<T extends Point>(data: Layout<T>, corners: Point[], reference: GeoAnchor): Layout<T> {
  if (corners.length !== 4 || polygonInvalid(corners)) throw new Error('Vier Eckpunkte rund um das Gelände setzen; die Linien dürfen sich nicht kreuzen.')
  const old = data.plan.geo
  if (old && data.siteMap) throw new Error('Zum Neuabgrenzen zuerst den veröffentlichten Bildplan entfernen. Seine Ausrichtung kann nicht automatisch geändert werden.')
  const inReference = (p: Point) => { if (!old) return p; const g = toGeo(p, old); return fromGeo(g.lat, g.lng, reference) }
  const existing = old ? [...Object.values(data.stages), ...data.pois, ...data.plan.nodes, ...data.plan.barriers.flat(), ...(data.plan.design?.areas.flatMap(a => [...a.points, a.label]) ?? [])].map(inReference) : []
  const extent = [...corners, ...existing]
  const left = Math.min(...extent.map(p => p.x)), right = Math.max(...extent.map(p => p.x)), top = Math.min(...extent.map(p => p.y)), bottom = Math.max(...extent.map(p => p.y))
  const center = toGeo({ x: (left + right) / 2, y: (top + bottom) / 2 }, reference)
  const projectionScale = reference.widthMeters / MAP_W / Math.cos(reference.lat * Math.PI / 180)
  const widthMeters = Math.max(100, Math.max(right - left, (bottom - top) * MAP_W / MAP_H) * 1.08 * projectionScale * Math.cos(center.lat * Math.PI / 180))
  if (widthMeters > 10000) throw new Error('Der Arbeitsbereich wäre größer als 10 km. Geländepunkte enger wählen und vorhandene Orte prüfen.')
  const geo = { ...center, widthMeters }
  const mapped = (p: Point, source: GeoAnchor) => {
    const g = toGeo(p, source), q = fromGeo(g.lat, g.lng, geo)
    if (q.x < -1e-5 || q.x > MAP_W + 1e-5 || q.y < -1e-5 || q.y > MAP_H + 1e-5) throw new Error('Ein vorhandener Punkt liegt außerhalb des neuen Arbeitsbereichs.')
    return { x: clamp(q.x, 0, MAP_W), y: clamp(q.y, 0, MAP_H) }
  }
  const map = (p: Point) => old ? mapped(p, old) : { ...p }
  const scale = old ? (old.widthMeters / Math.cos(old.lat * Math.PI / 180)) / (geo.widthMeters / Math.cos(geo.lat * Math.PI / 180)) : 1
  const plan: MapPlan = { ...data.plan, geo, boundary: corners.map(p => mapped(p, reference)), verified: false,
    nodes: data.plan.nodes.map(p => ({ ...p, ...map(p) })), barriers: data.plan.barriers.map(w => w.map(map)),
    ...(data.plan.design ? { design: { ...data.plan.design, areas: data.plan.design.areas.map(a => ({ ...a, points: a.points.map(map), label: map(a.label), labelSize: clamp(a.labelSize * scale, 8, 64) })) } } : {}),
  }
  return { ...data, plan: parseMapPlan(plan), stages: Object.fromEntries(Object.entries(data.stages).map(([id, p]) => [id, map(p)])), pois: data.pois.map(p => ({ ...p, ...map(p) })) }
}
