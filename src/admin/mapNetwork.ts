import { clearSegment, distance, inside, parseMapPlan, type MapPlan, type MapPoi, type Point } from '../map/plan.ts'

// Passage IDs use the existing version-1 node format, so older visitors/editors
// can route through them without a schema migration.
export const isPassage = (id: string) => /^gate\d+$/.test(id)
export const nodeLabel = (id: string) => isPassage(id) ? `Durchgang ${id.slice(4)}` : `Wegpunkt ${id}`

/** Once a prefix has crossed an obstacle, every longer prefix is invalid too.
 * Reuse the routing predicate so even concave borders and closed areas agree. */
export function firstObstruction(a: Point, b: Point, plan: MapPlan): Point {
  if (!clearSegment(a, a, plan)) return a
  let low = 0, high = 1
  const at = (t: number) => ({ x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) })
  const length = distance(a, b)
  while (length * (high - low) > .05) {
    const mid = (low + high) / 2
    if (clearSegment(a, at(mid), plan)) low = mid
    else high = mid
  }
  return at(high)
}

export function nearbyPlace(places: MapPoi[], point: Point, tolerance: number) {
  let closest: MapPoi | undefined
  for (const place of places) {
    const gap = distance(place, point)
    if (gap <= tolerance && (!closest || gap < tolerance)) {
      closest = place
      tolerance = gap
    }
  }
  return closest
}
const nextId = (plan: MapPlan, prefix: string) => { let i = 1; while (plan.nodes.some(n => n.id === prefix + i)) i++; return prefix + i }
function projection(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y, length = dx * dx + dy * dy
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / length)) : 0
  const point = { x: a.x + dx * t, y: a.y + dy * t }
  return { point, t, distance: distance(p, point) }
}
function addEdge(plan: MapPlan, from: string, to: string) {
  if (from === to) return
  const existing = plan.edges.find(e => e.from === from && e.to === to || e.from === to && e.to === from)
  if (existing?.blocked) throw new Error('Diese Verbindung ist gesperrt. Wähle einen anderen Weg oder öffne sie ausdrücklich.')
  if (!existing) plan.edges.push({ from, to, blocked: false })
}

/** An explicit editor click snaps only within a small screen-space tolerance.
 * It never changes visitor routing or opens a blocked edge. Work on a copy so
 * a rejected connection cannot leave a partial node, split or access behind. */
export function drawNetwork(input: MapPlan, point: Point, tolerance: number, options: { from?: string | null; node?: string; poi?: string; passage?: boolean } = {}) {
  const plan = structuredClone(input)
  if (!inside(point, plan.boundary)) throw new Error('Durchgänge und Wege müssen innerhalb des Geländes liegen.')
  let node = options.node ? plan.nodes.find(n => n.id === options.node) : plan.nodes.filter(n => distance(n, point) <= tolerance && clearSegment(point, n, plan)).sort((a, b) => distance(a, point) - distance(b, point))[0]
  if (options.node && !node) throw new Error('Dieser Wegpunkt ist nicht mehr vorhanden.')
  if (!node) {
    const edge = plan.edges.filter(e => !e.blocked).map(e => {
      const a = plan.nodes.find(n => n.id === e.from)!, b = plan.nodes.find(n => n.id === e.to)!
      return { e, ...projection(point, a, b) }
    }).filter(e => e.distance <= tolerance && e.t > 0 && e.t < 1 && clearSegment(point, e.point, plan)).sort((a, b) => a.distance - b.distance)[0]
    const position = edge?.point ?? point
    node = { id: nextId(plan, options.passage ? 'gate' : 'w'), x: position.x, y: position.y }
    plan.nodes.push(node)
    if (edge) {
      plan.edges = plan.edges.filter(e => e !== edge.e)
      addEdge(plan, edge.e.from, node.id); addEdge(plan, node.id, edge.e.to)
    }
  }
  if (options.passage && !isPassage(node.id)) {
    const old = node.id, id = nextId(plan, 'gate')
    node.id = id
    plan.edges = plan.edges.map(e => ({ ...e, from: e.from === old ? id : e.from, to: e.to === old ? id : e.to }))
    plan.access = plan.access.map(a => ({ ...a, node: a.node === old ? id : a.node }))
  }
  let trace: Point[] = [node]
  if (options.from && options.from !== node.id) {
    const from = plan.nodes.find(n => n.id === options.from)
    if (!from) throw new Error('Der Anfang des Weges fehlt. Bitte eine neue Linie beginnen.')
    // Reuse passages and junctions along the drawn line, rather than passing
    // visually over them with a disconnected edge.
    const between = plan.nodes.filter(n => n.id !== from.id && n.id !== node.id).map(n => ({ n, ...projection(n, from, node!) }))
      .filter(n => n.t > 0 && n.t < 1 && n.distance <= tolerance).sort((a, b) => a.t - b.t)
    const chain = [from, ...between.map(n => n.n), node]
    trace = chain
    for (let i = 1; i < chain.length; i++) {
      if (distance(chain[i - 1], chain[i]) < .001 || !clearSegment(chain[i - 1], chain[i], plan)) throw new Error('Der Weg berührt eine Sperre oder verlässt das Gelände. Zeichne ihn über einen freien Durchgang.')
      addEdge(plan, chain[i - 1].id, chain[i].id)
    }
  }
  if (options.poi) {
    if (!clearSegment(point, node, plan)) throw new Error('Der Zugang zum Ort ist versperrt.')
    if (distance(node, point) > .001) trace.push(point)
    plan.access = [...plan.access.filter(a => a.poi !== options.poi), { poi: options.poi, node: node.id }]
  }
  plan.verified = false
  parseMapPlan(plan)
  return { plan, node: node.id, trace }
}
