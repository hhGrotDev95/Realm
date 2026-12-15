import type { Poi } from '../data'
import { AREA_KINDS, emptyPlan, MAP_H, MAP_W, parseMapPlan, type GeoAnchor, type MapArea, type MapPlan, type MapSource, type Point } from '../map/plan'
import type { MapViewport } from '../map/tiles'

export type EditorState = { siteMap: string | null; stages: Record<string, Point>; pois: Poi[]; plan: MapPlan }
export type MapSketch = {
  version: 1
  data: EditorState
  step: number
  availableStep: number
  advanced: boolean
  drawing: Point[]
  frameDrawing: Point[]
  draftSource: MapSource
  draftGeo: GeoAnchor | null
  viewport: MapViewport
  areaKind: MapArea['kind']
  preset?: string
  aerial: boolean
  providerChoice: 'auto' | 'cuzk' | 'tlbg'
  geoInput: { lat: string; lng: string; width: string }
}

function validPoint(p: Point) {
  return Number.isFinite(p?.x) && Number.isFinite(p?.y)
}

function onMap(p: Point) {
  return validPoint(p) && p.x >= 0 && p.x <= MAP_W && p.y >= 0 && p.y <= MAP_H
}

export function readSketch(value: unknown, stages: Record<string, Point>): MapSketch | null {
  try {
    const s = value as MapSketch
    const d = s.data
    if (s.version !== 1 || !Number.isInteger(s.step) || !Number.isInteger(s.availableStep) ||
      s.step < 0 || s.step > s.availableStep || s.availableStep > 7 || typeof s.advanced !== 'boolean' ||
      !AREA_KINDS.includes(s.areaKind) || !['own', 'cuzk', 'tlbg', 'cuzk-tlbg'].includes(s.draftSource) ||
      !['auto', 'cuzk', 'tlbg'].includes(s.providerChoice) || typeof s.aerial !== 'boolean') return null
    if (!Array.isArray(s.drawing) || !Array.isArray(s.frameDrawing) || s.drawing.length > 60 || s.frameDrawing.length > 4 ||
      (s.drawing.length && s.frameDrawing.length) || !s.drawing.every(onMap) || !s.frameDrawing.every(validPoint) ||
      !validPoint(s.viewport) || !Number.isFinite(s.viewport.width) || s.viewport.width <= 0 ||
      ![s.geoInput.lat, s.geoInput.lng, s.geoInput.width].every(v => typeof v === 'string')) return null
    if (Object.keys(d.stages).length !== Object.keys(stages).length ||
      !Object.keys(stages).every(id => Object.hasOwn(d.stages, id) && onMap(d.stages[id]))) return null
    if (!Array.isArray(d.pois) || d.pois.length > 300 || !d.pois.every(p => onMap(p) &&
      typeof p.name === 'string' && typeof p.detail === 'string' && typeof p.id === 'string' &&
      ['water', 'wc', 'food', 'medical', 'bar', 'entrance', 'camping', 'info', 'shuttle'].includes(p.cat))) return null
    if (d.siteMap !== null && (typeof d.siteMap !== 'string' || d.siteMap.length > 900000 ||
      !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(d.siteMap))) return null
    parseMapPlan({ ...emptyPlan(), geo: s.draftGeo })
    parseMapPlan(d.plan)
    if (s.frameDrawing.length && !(s.draftGeo || d.plan.geo)) return null
    return s
  } catch {
    return null
  }
}

export function downloadSketch(slug: string, baseRevision: number, content: unknown) {
  const url = URL.createObjectURL(new Blob([JSON.stringify({ slug, baseRevision, content })], { type: 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = slug + '-kartenentwurf.json'
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 10000)
}
