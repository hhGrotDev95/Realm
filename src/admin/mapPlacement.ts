import { MAP_W, MAP_H, type Point, type MapArea } from '../map/plan.ts'

export type Guides = { x?: number; y?: number }

export function alignPosition(at: Point, anchors: Point[], tolerance: number) {
  const guides: Guides = {}
  for (const axis of ['x', 'y'] as const) {
    let best = tolerance
    for (const a of anchors) {
      const gap = Math.abs(at[axis] - a[axis])
      if (gap <= best) {
        best = gap
        guides[axis] = a[axis]
      }
    }
  }
  return { point: { ...at, ...guides }, guides }
}

export function moveFootprint(area: MapArea, target: Point): MapArea {
  const all = [...area.points, area.label]
  const shift = (axis: 'x' | 'y', max: number) => {
    const values = all.map(p => p[axis])
    return Math.max(-Math.min(...values), Math.min(max - Math.max(...values), target[axis] - area.label[axis]))
  }
  const dx = shift('x', MAP_W), dy = shift('y', MAP_H)
  const move = (p: Point) => ({ x: p.x + dx, y: p.y + dy })
  return { ...area, label: move(area.label), points: area.points.map(move) }
}
