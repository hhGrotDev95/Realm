import { freeAreas, inFreeArea, freeAreaRoute } from './freeRouting.ts'
/** Shared, versioned map document. Coordinates stay compatible with existing festival pins. */
export const MAP_W = 1000, MAP_H = 940
export type Point = { x: number; y: number }
export type GeoAnchor = { lat: number; lng: number; widthMeters: number }
export const POI_ICONS = ['default', 'food', 'bar', 'coffee', 'merch', 'cloakroom', 'charging', 'parking', 'accessible', 'water', 'wc', 'medical', 'info', 'entrance', 'camping', 'shuttle'] as const
export type PoiIcon = typeof POI_ICONS[number]
export const AREA_KINDS = ['zone', 'stage', 'building', 'camping', 'food', 'green', 'water', 'restricted'] as const
export type MapArea = { id: string; name: string; kind: typeof AREA_KINDS[number]; points: Point[]; color: string; height: number; blocked: boolean; label: Point; labelSize: number; labelAngle: number; rotation?: number; walkable?: boolean }
export type AerialSource = 'cuzk' | 'tlbg'
export type MapSource = 'own' | AerialSource | 'cuzk-tlbg'
export const designSources = (source: MapSource): AerialSource[] => source === 'own' ? [] : source === 'cuzk-tlbg' ? ['cuzk', 'tlbg'] : [source]
/** Provenance is cumulative, including when a draft is closed with its image hidden. */
export function mergeMapSources(...sources: MapSource[]): MapSource {
  const all = new Set(sources.flatMap(designSources))
  return all.size === 2 ? 'cuzk-tlbg' : all.has('tlbg') ? 'tlbg' : all.has('cuzk') ? 'cuzk' : 'own'
}
export type MapDesign = { background: string; areas: MapArea[]; source: MapSource }
export const emptyDesign = (): MapDesign => ({ background: '#171b23', areas: [], source: 'own' })
export type MapPlan = {
  version: 1
  geo: GeoAnchor | null
  boundary: Point[]
  barriers: Point[][]
  nodes: (Point & { id: string })[]
  edges: { from: string; to: string; blocked: boolean }[]
  access: { poi: string; node: string }[]
  styles: Record<string, { icon: PoiIcon; color: string }>
  verified: boolean
  design?: MapDesign
}
export type MapPoi = Point & { id: string; status?: string | null }
export const emptyPlan = (): MapPlan => ({ version: 1, geo: null, boundary: [], barriers: [], nodes: [], edges: [], access: [], styles: {}, verified: false })
const finite = (n: unknown, min: number, max: number): n is number => typeof n === 'number' && Number.isFinite(n) && n >= min && n <= max
const idOK = (id: unknown): id is string => typeof id === 'string' && /^[a-z0-9_-]{1,60}$/i.test(id) && !['__proto__', 'constructor', 'prototype'].includes(id)
const record = (v: unknown): Record<string, unknown> => {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw new Error('Kartendaten müssen ein Objekt sein')
  return v as Record<string, unknown>
}
const list = (v: unknown, max: number): unknown[] => {
  if (!Array.isArray(v) || v.length > max) throw new Error(`Ungültige Kartenliste (höchstens ${max} Einträge)`)
  return v
}
const point = (v: unknown): Point => {
  const p = record(v)
  if (!finite(p.x, 0, MAP_W) || !finite(p.y, 0, MAP_H)) throw new Error('Kartenpunkt liegt außerhalb der Karte')
  return { x: p.x, y: p.y }
}
const identifier = (v: unknown) => { if (!idOK(v)) throw new Error('Ungültige Kennung in den Kartendaten'); return v }
/** Bounds and shape checks apply to drafts too. Unknown fields never reach storage. */
export function parseMapPlan(value: unknown): MapPlan {
  const raw = record(value)
  if (raw.version !== 1 || typeof raw.verified !== 'boolean') throw new Error('Unbekannte Kartenversion oder fehlende Freigabe')
  let geo: GeoAnchor | null = null
  if (raw.geo !== null) {
    const g = record(raw.geo)
    if (!finite(g.lat, -80, 80) || !finite(g.lng, -179, 179) || !finite(g.widthMeters, 100, 10000)) throw new Error('Standort ungültig: Breite ±80°, Länge ±179°, Kartenausschnitt 100–10000 m')
    geo = { lat: g.lat, lng: g.lng, widthMeters: g.widthMeters }
  }
  const nodes = list(raw.nodes, 200).map(v => ({ ...point(v), id: identifier(record(v).id) }))
  const ids = new Set(nodes.map(n => n.id))
  if (ids.size !== nodes.length) throw new Error('Wegpunkte brauchen eindeutige Kennungen')
  const pairs = new Set<string>()
  const edges = list(raw.edges, 400).map(v => {
    const e = record(v), from = identifier(e.from), to = identifier(e.to), key = [from, to].sort().join(':')
    if (!ids.has(from) || !ids.has(to) || from === to || pairs.has(key) || typeof e.blocked !== 'boolean') throw new Error('Wegverbindung ist doppelt oder verweist auf fehlende Wegpunkte')
    pairs.add(key)
    return { from, to, blocked: e.blocked }
  })
  const linked = new Set<string>()
  const access = list(raw.access, 340).map(v => {
    const a = record(v), poi = identifier(a.poi), node = identifier(a.node)
    if (!ids.has(node) || linked.has(poi)) throw new Error('Ein Ort braucht genau einen vorhandenen Zugangspunkt')
    linked.add(poi)
    return { poi, node }
  })
  const rawStyles = record(raw.styles)
  if (Object.keys(rawStyles).length > 340) throw new Error('Zu viele Kartensymbole')
  const styles = Object.fromEntries(Object.entries(rawStyles).map(([id, value]) => {
    identifier(id)
    const style = record(value)
    if (!POI_ICONS.includes(style.icon as PoiIcon) || typeof style.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(style.color)) throw new Error('Ungültiges Kartensymbol oder Farbe')
    return [id, { icon: style.icon as PoiIcon, color: style.color }]
  }))
  let design: MapDesign | undefined
  if (raw.design !== undefined) {
    const d = record(raw.design)
    const color = (v: unknown) => { if (typeof v !== 'string' || !/^#[0-9a-f]{6}$/i.test(v)) throw new Error('Ungültige Flächenfarbe'); return v }
    if (d.source !== 'own' && d.source !== 'cuzk' && d.source !== 'tlbg' && d.source !== 'cuzk-tlbg') throw new Error('Unbekannte Kartenquelle')
    const areaIds = new Set<string>()
    const areas = list(d.areas, 60).map(value => {
      const a = record(value), id = identifier(a.id), points = list(a.points, 60).map(point)
      if (areaIds.has(id)) throw new Error('Flächen brauchen eindeutige Kennungen')
      areaIds.add(id)
      if (typeof a.name !== 'string' || !a.name.trim() || a.name.length > 60 || !AREA_KINDS.includes(a.kind as MapArea['kind'])) throw new Error('Flächenname oder Kategorie ungültig')
      if (!finite(a.height, 0, 60) || typeof a.blocked !== 'boolean' || !finite(a.labelSize, 8, 64) || !finite(a.labelAngle, -180, 180)) throw new Error('Flächenhöhe oder Beschriftung ungültig')
      if (a.walkable !== undefined && typeof a.walkable !== 'boolean') throw new Error('Freie Begehbarkeit muss wahr oder falsch sein')
      if (a.walkable && a.blocked) throw new Error('Eine gesperrte Fläche kann nicht frei begehbar sein')
      if (a.rotation !== undefined && !finite(a.rotation, -180, 180)) throw new Error('Flächendrehung ungültig')
      if (polygonInvalid(points)) throw new Error('Eine Fläche braucht mindestens drei unterschiedliche, kreuzungsfreie Eckpunkte')
      return { ...(a.walkable === undefined ? {} : { walkable: a.walkable as boolean }), id, name: a.name.trim(), kind: a.kind as MapArea['kind'], points, color: color(a.color), height: a.height, blocked: a.blocked, label: point(a.label), labelSize: a.labelSize, labelAngle: a.labelAngle, ...(a.rotation === undefined ? {} : { rotation: a.rotation as number }) }
    })
    design = { background: color(d.background), source: d.source, areas }
  }
  return { ...(design ? { design } : {}), version: 1, geo, boundary: list(raw.boundary, 100).map(point), barriers: list(raw.barriers, 20).map(v => list(v, 20).map(point)), nodes, edges, access, styles, verified: raw.verified }
}
const EPS = 1e-7
const cross = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)
const onSegment = (p: Point, a: Point, b: Point) => Math.abs(cross(a, b, p)) < EPS && p.x >= Math.min(a.x, b.x) - EPS && p.x <= Math.max(a.x, b.x) + EPS && p.y >= Math.min(a.y, b.y) - EPS && p.y <= Math.max(a.y, b.y) + EPS
export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
export function intersects(a: Point, b: Point, c: Point, d: Point) {
  const x = cross(a, b, c), y = cross(a, b, d), z = cross(c, d, a), w = cross(c, d, b)
  return ((x > EPS && y < -EPS || x < -EPS && y > EPS) && (z > EPS && w < -EPS || z < -EPS && w > EPS)) || onSegment(c, a, b) || onSegment(d, a, b) || onSegment(a, c, d) || onSegment(b, c, d)
}
export function inside(p: Point, polygon: Point[]) {
  if (polygon.length < 3) return false
  let yes = false
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j]
    if (onSegment(p, a, b)) return true
    if ((a.y > p.y) !== (b.y > p.y) && p.x < (b.x - a.x) * (p.y - a.y) / (b.y - a.y) + a.x) yes = !yes
  }
  return yes
}
/** Test every interval between boundary crossings, so concave grounds cannot be shortcut. */
export function segmentInside(a: Point, b: Point, polygon: Point[]) {
  if (!inside(a, polygon) || !inside(b, polygon)) return false
  const cuts = [0, 1], dx = b.x - a.x, dy = b.y - a.y
  for (let i = 0; i < polygon.length; i++) {
    const c = polygon[i], d = polygon[(i + 1) % polygon.length], ex = d.x - c.x, ey = d.y - c.y
    const den = dx * ey - dy * ex
    if (Math.abs(den) < EPS) continue
    const t = ((c.x - a.x) * ey - (c.y - a.y) * ex) / den
    const u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / den
    if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t)
  }
  cuts.sort((x, y) => x - y)
  return cuts.slice(1).every((t, i) => { const mid = (t + cuts[i]) / 2; return inside({ x: a.x + dx * mid, y: a.y + dy * mid }, polygon) })
}
export function polygonInvalid(points: Point[]) {
  if (points.length < 3) return true
  const area = points.reduce((sum, p, i) => { const q = points[(i + 1) % points.length]; return sum + p.x * q.y - q.x * p.y }, 0)
  if (Math.abs(area) < 1 || points.some((p, i) => distance(p, points[(i + 1) % points.length]) < EPS)) return true
  for (let i = 0; i < points.length; i++) for (let j = i + 1; j < points.length; j++) {
    if (j === i + 1 || i === 0 && j === points.length - 1) continue
    if (intersects(points[i], points[(i + 1) % points.length], points[j], points[(j + 1) % points.length])) return true
  }
  return false
}
export function clearSegment(a: Point, b: Point, plan: MapPlan) {
  return segmentInside(a, b, plan.boundary) && !plan.barriers.some(wall => wall.slice(1).some((p, i) => intersects(a, b, wall[i], p))) && !(plan.design?.areas ?? []).some(area => area.blocked && (inside(a, area.points) || inside(b, area.points) || area.points.some((p, i) => intersects(a, b, p, area.points[(i + 1) % area.points.length]))))
}
/** Human review is required as well; geometry cannot know an unrecorded real-world wall. */
export function mapIssues(plan: MapPlan, pois: MapPoi[]): string[] {
  const errors = new Set<string>(), boundary = plan.boundary
  if (plan.design?.areas.some(a => polygonInvalid(a.points))) errors.add('Eine gestaltete Fläche hat ungültige oder sich kreuzende Eckpunkte.')
  if (!plan.geo) errors.add('Festivalstandort und Maßstab fehlen.')
  if (boundary.length < 3) errors.add('Der Geländeumriss braucht mindestens drei Eckpunkte.')
  const area = boundary.reduce((sum, p, i) => { const q = boundary[(i + 1) % boundary.length]; return sum + p.x * q.y - q.x * p.y }, 0)
  if (boundary.length >= 3 && Math.abs(area) < 1) errors.add('Der Geländeumriss hat keine Fläche.')
  for (let i = 0; i < boundary.length; i++) for (let j = i + 1; j < boundary.length; j++) {
    if (j === i + 1 || i === 0 && j === boundary.length - 1) continue
    if (intersects(boundary[i], boundary[(i + 1) % boundary.length], boundary[j], boundary[(j + 1) % boundary.length])) errors.add('Der Geländeumriss überschneidet sich.')
  }
  if (boundary.some((p, i) => distance(p, boundary[(i + 1) % boundary.length]) < EPS)) errors.add('Doppelte Eckpunkte im Geländeumriss.')
  if (plan.barriers.some(w => w.length < 2)) errors.add('Eine Wand/Sperre braucht mindestens zwei Punkte.')
  if (!freeAreas(plan).length && (!plan.nodes.length || !plan.edges.some(e => !e.blocked))) errors.add('Ein begehbares Wegenetz fehlt.')
  const nodes = new Map(plan.nodes.map(n => [n.id, n]))
  if (plan.nodes.some(n => !inside(n, boundary))) errors.add('Wegpunkte liegen außerhalb des Geländeumrisses.')
  for (const edge of plan.edges) {
    if (edge.blocked) continue
    const a = nodes.get(edge.from), b = nodes.get(edge.to)
    if (!a || !b || distance(a, b) < EPS || !clearSegment(a, b, plan)) errors.add('Eine offene Wegverbindung verlässt das Gelände oder berührt eine Wand/Sperre.')
  }
  const byId = new Map(pois.map(p => [p.id, p]))
  for (const access of plan.access) {
    const poi = byId.get(access.poi), node = nodes.get(access.node)
    if (!poi || !node) errors.add('Ein Zugang verweist auf einen entfernten Ort oder Wegpunkt.')
    else if (!clearSegment(poi, node, plan)) errors.add('Ein Zugang zum Ort verlässt das Gelände oder berührt eine Wand/Sperre.')
  }
  if (new Set([...plan.access.map(a => a.poi), ...pois.filter(p => inFreeArea(p, plan)).map(p => p.id)]).size < 2) errors.add('Mindestens zwei Orte müssen ausdrücklich mit dem Wegenetz verbunden sein.')
  return [...errors]
}
export type WalkingRoute = { points: Point[]; meters: number; minutes: number }
/** Only reviewed geometry: explicit paths and opt-in freely walkable areas. No unsafe fallback. */
export function walkingRoute(plan: MapPlan | null | undefined, pois: MapPoi[], fromPoi: string, toPoi: string, preview = false): WalkingRoute | null {
  if (!plan || !plan.geo || (!preview && !plan.verified) || mapIssues(plan, pois).length) return null
  const from = pois.find(p => p.id === fromPoi), to = pois.find(p => p.id === toPoi)
  if (!from || !to || from.status === 'closed' || to.status === 'closed') return null
  if (fromPoi === toPoi) return { points: [from], meters: 0, minutes: 0 }
  if (freeAreas(plan).length) return freeAreaRoute(plan, from, to)
  const start = plan.access.find(a => a.poi === fromPoi)?.node, end = plan.access.find(a => a.poi === toPoi)?.node
  if (!start || !end) return null
  const nodes = new Map(plan.nodes.map(n => [n.id, n])), costs = new Map([[start, 0]]), previous = new Map<string, string>(), pending = new Set(nodes.keys())
  while (pending.size) {
    let next: string | null = null, best = Infinity
    for (const id of pending) if ((costs.get(id) ?? Infinity) < best) { next = id; best = costs.get(id)! }
    if (!next) break
    pending.delete(next)
    if (next === end) break
    for (const e of plan.edges) {
      if (e.blocked) continue
      const other = e.from === next ? e.to : e.to === next ? e.from : null
      if (!other || !pending.has(other)) continue
      const cost = best + distance(nodes.get(next)!, nodes.get(other)!)
      if (cost < (costs.get(other) ?? Infinity)) { costs.set(other, cost); previous.set(other, next) }
    }
  }
  if (!costs.has(end)) return null
  const ids = [end]
  while (ids[0] !== start) { const prev = previous.get(ids[0]); if (!prev) return null; ids.unshift(prev) }
  const points = [from, ...ids.map(id => nodes.get(id)!), to]
  const meters = points.slice(1).reduce((sum, p, i) => sum + distance(points[i], p), 0) * plan.geo.widthMeters / MAP_W
  return { points, meters: Math.round(meters), minutes: Math.max(1, Math.ceil(meters / 70)) }
}
const R = 6378137, radians = Math.PI / 180
export function mercator(lat: number, lng: number): Point { return { x: R * lng * radians, y: R * Math.log(Math.tan(Math.PI / 4 + lat * radians / 2)) } }
export function toGeo(point: Point, geo: GeoAnchor) {
  const center = mercator(geo.lat, geo.lng), scale = geo.widthMeters / MAP_W / Math.cos(geo.lat * radians)
  return { lat: (2 * Math.atan(Math.exp((center.y - (point.y - MAP_H / 2) * scale) / R)) - Math.PI / 2) / radians, lng: (center.x + (point.x - MAP_W / 2) * scale) / R / radians }
}
export function fromGeo(lat: number, lng: number, geo: GeoAnchor): Point {
  const center = mercator(geo.lat, geo.lng), p = mercator(lat, lng), scale = geo.widthMeters / MAP_W / Math.cos(geo.lat * radians)
  return { x: MAP_W / 2 + (p.x - center.x) / scale, y: MAP_H / 2 - (p.y - center.y) / scale }
}

export function readMapPlan(value: unknown): MapPlan | null {
  if (value == null) return null
  try { return parseMapPlan(value) } catch { return null }
}
