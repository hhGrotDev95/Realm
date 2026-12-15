import { clearSegment, distance, type MapPlan, type MapPoi, type Point, type WalkingRoute } from '../map/plan'
import { pointList } from '../map/MapLayers'
import { firstObstruction, nodeLabel } from './mapNetwork'

type BrokenLink = { a: Point; b: Point; obstruction: Point; label: string }

export function brokenLinks(plan: MapPlan, points: (MapPoi & { name: string })[]): BrokenLink[] {
  const nodes = new Map(plan.nodes.map(n => [n.id, n]))
  const places = new Map(points.map(p => [p.id, p]))
  const lines: BrokenLink[] = []
  for (const e of plan.edges) {
    const a = nodes.get(e.from), b = nodes.get(e.to)
    if (!e.blocked && a && b && (!clearSegment(a, b, plan) || distance(a, b) < 1e-7)) {
      lines.push({ a, b, obstruction: firstObstruction(a, b, plan), label: nodeLabel(e.from) + ' → ' + nodeLabel(e.to) })
    }
  }
  for (const link of plan.access) {
    const a = places.get(link.poi), b = nodes.get(link.node)
    if (a && b && !clearSegment(a, b, plan)) lines.push({ a, b, obstruction: firstObstruction(a, b, plan), label: a.name + ' → ' + nodeLabel(link.node) })
  }
  return lines
}

export function RouteOverlay({ broken, points, preview, from, to, scale }: {
  broken: BrokenLink[]; points: MapPoi[]; preview: WalkingRoute | null; from: string; to: string; scale: number
}) {
  return <g pointerEvents="none" aria-hidden="true">
    {broken.map(({ a, b, obstruction }, i) => <g key={i} data-testid="map-broken-link">
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#fb575c" strokeWidth="5" strokeDasharray="9 5" vectorEffect="non-scaling-stroke" />
      <g transform={`translate(${obstruction.x} ${obstruction.y}) scale(${scale})`}>
        <circle r="13" fill="#961d30" stroke="white" strokeWidth="2" />
        <path d="M-5-5 5 5M-5 5 5-5" stroke="white" strokeWidth="3" strokeLinecap="round" />
      </g>
    </g>)}
    {preview && <g fill="none" strokeLinejoin="round" strokeLinecap="round">
      <polyline points={pointList(preview.points)} stroke="#17142e" strokeWidth="10" vectorEffect="non-scaling-stroke" />
      <polyline data-testid="route-preview" points={pointList(preview.points)} stroke="#fcf797" strokeWidth="5" vectorEffect="non-scaling-stroke" />
    </g>}
    {[from, to].map((id, i) => {
      const p = points.find(p => p.id === id)
      if (!p || (i && from === to)) return null
      return <g key={id} transform={`translate(${p.x} ${p.y}) scale(${scale})`}>
        <circle r="25" fill="none" stroke="#fcf797" strokeWidth="3" />
        <circle cx="23" cy="-22" r="13" fill="#fcf797" />
        <text x="23" y="-17" fontSize="15" fontWeight="800" textAnchor="middle" fill="#17142e">{i ? 'B' : 'A'}</text>
      </g>
    })}
  </g>
}
