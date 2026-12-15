import { useEffect, useRef, useState } from 'react'
import { MAP_W, MAP_H, distance, type MapPlan, type MapPoi, type Point } from '../map/plan'
import { pointList } from '../map/MapLayers'
import { drawNetwork, nearbyPlace } from './mapNetwork'

type Hint = { trace: Point[]; valid: boolean }

// Keep pointer updates inside the overlay. The editor, tiles and draft should
// not need to render on every move. Preview and click use the same path rules.
export function LinePreview({ plan, places, from, wall, scale }: {
  plan: MapPlan; places: MapPoi[]; from: string | null; wall?: Point; scale: number
}) {
  const layer = useRef<SVGGElement>(null)
  const [hint, setHint] = useState<Hint | null>(null)
  useEffect(() => {
    const svg = layer.current?.ownerSVGElement
    const start = wall ?? plan.nodes.find(n => n.id === from)
    if (!svg || !start) return
    let frame = 0
    const clear = () => { cancelAnimationFrame(frame); setHint(null) }
    const move = (event: PointerEvent) => {
      if (event.buttons) return clear()
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const matrix = svg.getScreenCTM()
        if (!matrix) return
        const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse())
        const at = { x, y }
        const pin = (event.target as Element).closest('[data-map-pin]')?.getAttribute('data-map-pin')
        if (wall) {
          setHint(pin ? null : { trace: [wall, at], valid: x >= 0 && y >= 0 && x <= MAP_W && y <= MAP_H })
          return
        }
        const tolerance = 14 * MAP_W * scale / svg.getBoundingClientRect().width
        const node = pin?.startsWith('node:') ? plan.nodes.find(n => n.id === pin.slice(5)) : undefined
        const poi = pin ? places.find(p => p.id === pin) : nearbyPlace(places, at, tolerance)
        const target = node ?? poi ?? at
        try {
          const { trace } = drawNetwork(plan, target, tolerance, { from, node: node?.id, poi: poi?.id })
          setHint(trace.length > 1 ? { trace, valid: true } : null)
        } catch {
          setHint({ trace: [start, target], valid: false })
        }
      })
    }
    svg.addEventListener('pointermove', move)
    svg.addEventListener('pointerleave', clear)
    svg.addEventListener('pointerdown', clear)
    svg.addEventListener('wheel', clear)
    return () => {
      cancelAnimationFrame(frame)
      svg.removeEventListener('pointermove', move)
      svg.removeEventListener('pointerleave', clear)
      svg.removeEventListener('pointerdown', clear)
      svg.removeEventListener('wheel', clear)
    }
  }, [plan, places, from, wall, scale])
  const tip = hint?.trace.at(-1)
  const length = hint?.trace.reduce((total, point, i, path) => total + (i ? distance(path[i - 1], point) : 0), 0) ?? 0
  const color = !hint?.valid ? '#ff6578' : wall ? '#fbbf24' : '#5eead4'
  return <g ref={layer} pointerEvents="none" aria-hidden="true">
    {hint && tip && <g data-testid="map-line-preview" data-valid={hint.valid}>
      <polyline points={pointList(hint.trace)} fill="none" stroke={color} strokeWidth="4" strokeDasharray="9 5" vectorEffect="non-scaling-stroke" />
      {hint.trace.slice(1, -1).map((point, i) => <circle key={i} cx={point.x} cy={point.y} r={scale * 13} fill="none" stroke={color} strokeWidth={scale * 3} />)}
      <g transform={`translate(${tip.x} ${tip.y}) scale(${scale})`}>
        <circle r="8" fill="#17142e" stroke={color} strokeWidth="3" />
        {(!hint.valid || plan.geo) && <>
          <rect x="-58" y="-62" width="116" height="32" rx="8" fill="#14171c" stroke={color} strokeWidth="2" />
          <text y="-40" fill={color} textAnchor="middle" fontSize="18" fontWeight="700">{!hint.valid ? '× Gesperrt' : Math.round(length * plan.geo!.widthMeters / MAP_W) + ' m'}</text>
        </>}
      </g>
    </g>}
  </g>
}
