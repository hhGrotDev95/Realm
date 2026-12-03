import { MAP_W, MAP_H, polygonInvalid, type MapArea, type Point } from './plan.ts'

const points = (values: number[][]): Point[] => values.map(([x, y]) => ({ x, y }))
/** Original generic footprints; no copied festival artwork or branded stage assets. */
export const STAGE_TEMPLATES = [
  { id: 'classic', name: 'Klassische Stage', color: '#ff4757', points: points([[0,0],[1,0],[1,1],[0,1]]) },
  { id: 'wings', name: 'Stage mit Seitenflügeln', color: '#8b5cf6', points: points([[.15,0],[.85,0],[.85,.2],[1,.2],[1,.8],[.85,.8],[.85,1],[.15,1],[.15,.8],[0,.8],[0,.2],[.15,.2]]) },
  { id: 'towers', name: 'Stage mit Türmen', color: '#06b6d4', points: points([[0,0],[.2,0],[.2,.35],[.8,.35],[.8,0],[1,0],[1,1],[0,1]]) },
  { id: 'tent', name: 'Zelt-Grundriss', color: '#f97316', points: points([[.15,0],[.85,0],[1,.5],[.85,1],[.15,1],[0,.5]]) },
  { id: 'round', name: 'Rundbühne', color: '#10b981', points: Array.from({ length: 24 }, (_, i) => ({ x: .5 + .5 * Math.cos(i * Math.PI / 12), y: .5 + .5 * Math.sin(i * Math.PI / 12) })) },
  { id: 'half', name: 'Halbrunde Stage', color: '#eab308', points: Array.from({ length: 17 }, (_, i) => ({ x: .5 + .5 * Math.cos(i * Math.PI / 16), y: Math.sin(i * Math.PI / 16) })) },
] as const
export type StageTemplate = typeof STAGE_TEMPLATES[number]
export const templatePoints = (template: StageTemplate, center: Point, width: number, depth: number) => template.points.map(p => ({ x: center.x + (p.x - .5) * width, y: center.y + (p.y - .5) * depth }))
export const templateLabel = (template: StageTemplate, center: Point, depth: number): Point => ({ x: center.x, y: center.y + (template.id === 'towers' ? depth * .2 : 0) })
const rotate = (p: Point, angle: number): Point => { const r = angle * Math.PI / 180; return { x: p.x * Math.cos(r) - p.y * Math.sin(r), y: p.x * Math.sin(r) + p.y * Math.cos(r) } }
const wrap = (angle: number) => ((angle + 180) % 360 + 360) % 360 - 180
export function areaFrame(area: MapArea) {
  const rotation = area.rotation ?? 0, local = area.points.map(p => rotate(p, -rotation))
  const left = Math.min(...local.map(p => p.x)), right = Math.max(...local.map(p => p.x)), top = Math.min(...local.map(p => p.y)), bottom = Math.max(...local.map(p => p.y))
  return { width: right - left, depth: bottom - top, rotation, center: rotate({ x: (left + right) / 2, y: (top + bottom) / 2 }, rotation) }
}
/** Scale in the object's own axes, preserving its center and label's relative position. */
export function transformArea(area: MapArea, width: number, depth: number, angle: number): MapArea | null {
  const frame = areaFrame(area), rotation = wrap(angle)
  if (![width, depth, angle].every(Number.isFinite) || width < 1 || depth < 1 || frame.width < 1e-7 || frame.depth < 1e-7) return null
  const transform = (p: Point) => {
    const local = rotate({ x: p.x - frame.center.x, y: p.y - frame.center.y }, -frame.rotation)
    const next = rotate({ x: local.x * width / frame.width, y: local.y * depth / frame.depth }, rotation)
    return { x: next.x + frame.center.x, y: next.y + frame.center.y }
  }
  const next = { ...area, rotation, points: area.points.map(transform), label: transform(area.label), labelAngle: wrap(area.labelAngle + rotation - frame.rotation) }
  if ([...next.points, next.label].some(p => p.x < -1e-7 || p.x > MAP_W + 1e-7 || p.y < -1e-7 || p.y > MAP_H + 1e-7) || polygonInvalid(next.points)) return null
  const bounded = (p: Point) => ({ x: Math.max(0, Math.min(MAP_W, p.x)), y: Math.max(0, Math.min(MAP_H, p.y)) })
  return { ...next, points: next.points.map(bounded), label: bounded(next.label) }
}
export function resizeHandle(area: MapArea) {
  const f = areaFrame(area), p = rotate({ x: f.width / 2 + 20, y: f.depth / 2 + 20 }, f.rotation)
  return { x: f.center.x + p.x, y: f.center.y + p.y }
}
export function resizeFromHandle(area: MapArea, at: Point, keepRatio: boolean) {
  const f = areaFrame(area), p = rotate({ x: at.x - f.center.x, y: at.y - f.center.y }, -f.rotation)
  let width = Math.max(1, (p.x - 20) * 2), depth = Math.max(1, (p.y - 20) * 2)
  if (keepRatio) { const scale = Math.max(width / f.width, depth / f.depth); width = f.width * scale; depth = f.depth * scale }
  return transformArea(area, width, depth, f.rotation)
}
