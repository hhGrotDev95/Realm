import { clearSegment, distance, inside, type MapPlan, type MapPoi, type Point, type WalkingRoute } from './plan.ts'

export const freeAreas = (plan: MapPlan) => (plan.design?.areas ?? []).filter(a => a.walkable && !a.blocked)
export const inFreeArea = (point: Point, plan: MapPlan) => freeAreas(plan).some(a => inside(point, a.points)) && clearSegment(point, point, plan)

/** Check the entire line against the union of explicitly walkable polygons.
 * Endpoint checks alone would cut across concave areas, gaps or unmarked land. */
export function freeSegment(a: Point, b: Point, plan: MapPlan): boolean {
  if (!clearSegment(a, b, plan)) return false
  const areas = freeAreas(plan), contains = (p: Point) => areas.some(area => inside(p, area.points))
  if (!contains(a) || !contains(b)) return false
  const cuts = [0, 1], dx = b.x - a.x, dy = b.y - a.y
  for (const area of areas) for (let i = 0; i < area.points.length; i++) {
    const c = area.points[i], d = area.points[(i + 1) % area.points.length], ex = d.x - c.x, ey = d.y - c.y
    const den = dx * ey - dy * ex
    if (Math.abs(den) < 1e-8) continue
    const t = ((c.x - a.x) * ey - (c.y - a.y) * ex) / den, u = ((c.x - a.x) * dy - (c.y - a.y) * dx) / den
    if (t > 0 && t < 1 && u >= 0 && u <= 1) cuts.push(t)
  }
  cuts.sort((x, y) => x - y)
  return cuts.slice(1).every((t, i) => { const mid = (t + cuts[i]) / 2; return contains({ x: a.x + dx * mid, y: a.y + dy * mid }) })
}

/** Visibility routing combines free areas with the explicit path graph.
 * Offset obstacle corners produce safe detours; every resulting segment is
 * checked, including the terrain outline. No route is safer than a shortcut.
 * This is a schematic pedestrian route, not a GPS or accessibility service. */
export function freeAreaRoute(plan: MapPlan, from: MapPoi, to: MapPoi): WalkingRoute | null {
  if ([from, to].some(p => !inFreeArea(p, plan) && !plan.access.some(a => a.poi === p.id))) return null
  const byId = new Map(plan.nodes.map(n => [n.id, n]))
  const closedEdges = plan.edges.filter(e => e.blocked).map(e => [byId.get(e.from)!, byId.get(e.to)!])
  const freePlan = { ...plan, barriers: [...plan.barriers, ...closedEdges] }
  const points: Point[] = [], indices = new Map<string, number>(), ids = new Map<string, number>()
  const add = (point: Point) => {
    const key = `${point.x.toFixed(5)},${point.y.toFixed(5)}`
    let i = indices.get(key)
    if (i === undefined) { i = points.length; points.push(point); indices.set(key, i) }
    return i
  }
  for (const node of plan.nodes) ids.set(node.id, add(node))
  const start = add(from), end = add(to)
  const vertices = [
    ...plan.boundary, ...freeAreas(plan).flatMap(a => a.points),
    ...(plan.design?.areas ?? []).filter(a => a.blocked).flatMap(a => a.points),
    ...freePlan.barriers.flat(),
  ]
  for (const point of vertices) {
    if (inFreeArea(point, freePlan)) add(point)
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4, candidate = { x: point.x + Math.cos(angle) * .5, y: point.y + Math.sin(angle) * .5 }
      if (inFreeArea(candidate, freePlan)) add(candidate)
    }
    // Bound interactive work on unusually complex imported plans. Never return
    // a partial route or fall back to a straight line when the bound is hit.
    if (points.length > 700) return null
  }
  const explicit = new Map<number, Set<number>>()
  const link = (a: number, b: number) => { if (!explicit.has(a)) explicit.set(a, new Set()); if (!explicit.has(b)) explicit.set(b, new Set()); explicit.get(a)!.add(b); explicit.get(b)!.add(a) }
  for (const edge of plan.edges) if (!edge.blocked) link(ids.get(edge.from)!, ids.get(edge.to)!)
  for (const [poi, index] of [[from, start], [to, end]] as const) {
    const access = plan.access.find(a => a.poi === poi.id), target = access && ids.get(access.node)
    if (target !== undefined) link(index, target)
  }
  const costs = points.map(() => Infinity), previous = points.map(() => -1), visited = new Set<number>()
  const isFree = points.map(p => inFreeArea(p, freePlan))
  costs[start] = 0
  while (visited.size < points.length) {
    let next = -1, best = Infinity
    for (let i = 0; i < points.length; i++) if (!visited.has(i) && costs[i] < best) { next = i; best = costs[i] }
    if (next < 0) return null
    if (next === end) break
    visited.add(next)
    for (let i = 0; i < points.length; i++) {
      if (visited.has(i)) continue
      const cost = best + distance(points[next], points[i])
      if (cost >= costs[i]) continue
      if (!explicit.get(next)?.has(i) && !(isFree[next] && isFree[i] && freeSegment(points[next], points[i], freePlan))) continue
      costs[i] = cost; previous[i] = next
    }
  }
  if (!Number.isFinite(costs[end])) return null
  const path = [end]
  while (path[0] !== start) { const i = previous[path[0]]; if (i < 0) return null; path.unshift(i) }
  const meters = costs[end] * plan.geo!.widthMeters / 1000
  return { points: path.map(i => points[i]), meters: Math.round(meters), minutes: Math.max(1, Math.ceil(meters / 70)) }
}
