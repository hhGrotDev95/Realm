import { ImageUp, Plus, Minus, Trash2, X, Undo2, Redo2, ExternalLink } from 'lucide-react'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { adminApi, ApiError } from '../api'
import { FESTIVAL, POIS, STAGES, type Poi, type PoiCat } from '../data'
import { Ground } from '../screens/MapGround'
import { CAT_ICON, poiIcon, pinInk } from '../screens/mapIcons'
import { useAdminDraft } from './Editing'
import { useMapDraft } from './useMapDraft'
import { MapDraftStatus } from './MapDraftStatus'
import type { EditorState, MapSketch } from './mapSketch'
import { AreaInspector, AREA_LABEL, AREA_COLOR } from './AreaInspector'
import { StageTemplates } from './StageTemplates'
import { templatePoints, templateLabel, areaFrame, transformArea, resizeHandle, resizeFromHandle, type StageTemplate } from '../map/shapes'
import { DesignAreas, DesignCredit, DesignPreview, AerialCredit } from '../map/DesignLayers'
import { AERIAL_PROVIDERS, aerialProviderAt, withinAerialCoverage } from '../map/reference'
import { MapReference } from './MapReference'
import { MAP_STEPS, MAP_TOOLS, MapWorkflow, type MapTool } from './MapWorkflow'
import { inFreeArea } from '../map/freeRouting'
import { drawNetwork, isPassage, nearbyPlace, nodeLabel } from './mapNetwork'
import { LinePreview } from './LinePreview'
import { alignPosition, moveFootprint, type Guides } from './mapPlacement'
import { brokenLinks, RouteOverlay } from './RouteOverlay'
import { cameraAt, fitCamera, frameWorkspace, limitCamera, readCoordinates, zoomCamera } from '../map/workspace'
import { emptyPlan, emptyDesign, mergeMapSources, type MapSource, type AerialSource, polygonInvalid, AREA_KINDS, type MapArea, mapIssues, parseMapPlan, walkingRoute, toGeo, MAP_W, MAP_H, POI_ICONS, type Point, type MapPlan, type GeoAnchor, type PoiIcon } from '../map/plan'
import { FULL_MAP, MapTiles, MapAttribution, PlanGeometry, pointList, useMapTiles, type MapViewport } from '../map/MapLayers'
type Flash = (k: 'ok' | 'err', t: string) => void
const errText = (e: unknown) => e instanceof Error ? e.message : 'Fehler'
const SITE_MAP_MAX = 900_000
const clamp = (v: number, max: number) => Math.round(Math.min(max, Math.max(0, v)))

/** Scales a photo or scan of the site plan to at most 1600 px and re-encodes it as JPEG. */
async function readSiteMap(file: File): Promise<string> {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Bitte PNG, JPEG oder WebP wählen')
  const img = new Image()
  img.src = URL.createObjectURL(file)
  try {
    await img.decode()
  } finally {
    URL.revokeObjectURL(img.src)
  }
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(img.width * scale)
  canvas.height = Math.round(img.height * scale)
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#14171c'
  ctx.fillRect(0, 0, canvas.width, canvas.height)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  for (const q of [0.82, 0.7, 0.55]) {
    const url = canvas.toDataURL('image/jpeg', q)
    if (url.length <= SITE_MAP_MAX) return url
  }
  throw new Error('Geländeplan ist auch komprimiert zu groß')
}

type Mode = MapTool | 'place' | 'test'
const AREA_PRESETS = [{ name: 'Festivalgelände', kind: 'zone', color: '#334155' }, { name: 'Zeltplatz', kind: 'camping', color: '#84cc16' }, { name: 'See', kind: 'water', color: '#0369a1' }, { name: 'Parkplatz', kind: 'zone', color: '#64748b' }] as const
const inMap = (p: Point) => p.x >= 0 && p.x <= MAP_W && p.y >= 0 && p.y <= MAP_H
const ICON_LABEL: Record<PoiIcon, string> = { default: 'Nach Kategorie', food: 'Essensstand', bar: 'Getränkestand', coffee: 'Kaffee', merch: 'Merchandise', cloakroom: 'Garderobe', charging: 'Ladestation', parking: 'Parkplatz', accessible: 'Barrierefreier Service', water: 'Trinkwasser', wc: 'WC', medical: 'Sanität', info: 'Information', entrance: 'Eingang', camping: 'Camping', shuttle: 'Shuttle' }
const CAT_LABEL: Record<Exclude<PoiCat, 'stage'>, string> = { water: 'Wasser', wc: 'WC', food: 'Essen', bar: 'Bar', medical: 'Sanität', entrance: 'Eingang', camping: 'Camping', info: 'Info / Stand', shuttle: 'Shuttle' }
const nextId = (prefix: string, ids: string[]) => { let n = 1; while (ids.includes(prefix + n)) n++; return prefix + n }

export function MapEditor({ token, flash, slug, reload }: { token: string; flash: Flash; slug: string; reload: () => Promise<void> }) {
  const admin = useMemo(() => adminApi(token), [token])
  const [history, setHistory] = useState<{ past: EditorState[]; present: EditorState; future: EditorState[] }>(() => ({ past: [], future: [], present: { siteMap: FESTIVAL.siteMap, stages: Object.fromEntries(STAGES.map(s => [s.id, { x: s.x, y: s.y }])), pois: POIS.filter(p => p.cat !== 'stage').map(p => ({ ...p })), plan: structuredClone(FESTIVAL.mapPlan ?? emptyPlan()) } }))
  const data = history.present, plan = data.plan
  const initialStep = plan.geo ? polygonInvalid(plan.boundary) ? 1 : 7 : 0
  const [step, setStep] = useState(initialStep), [availableStep, setAvailableStep] = useState(initialStep)
  const [advanced, setAdvanced] = useState(false), [extras, setExtras] = useState(false)
  const [poiKind, setPoiKind] = useState<Exclude<PoiCat, 'stage'>>('info')
  const [mode, setMode] = useState<Mode>('select'), [selected, select] = useState<string | null>(null)
  const [lastNode, setLastNode] = useState<string | null>(null), [activeWall, setActiveWall] = useState<number | null>(null)
  const [busy, setBusy] = useState(false), [filter, setFilter] = useState('')
  const [viewport, setViewport] = useState<MapViewport>(FULL_MAP)
  const [from, setFrom] = useState(''), [to, setTo] = useState('')
  const [align, setAlign] = useState(false)
  const [guides, setGuides] = useState<Guides>({})
  const [drawing, setDrawing] = useState<Point[]>([]), [areaKind, setAreaKind] = useState<MapArea['kind']>('zone')
  const [areaPreset, setAreaPreset] = useState<(typeof AREA_PRESETS)[number] | null>(null)
  const [draftSource, setDraftSource] = useState<MapSource>('own')
  const [frameDrawing, setFrameDrawing] = useState<Point[]>([]), [cursor, setCursor] = useState<Point | null>(null)
  const [locationInput, setLocationInput] = useState(''), [draftGeo, setDraftGeo] = useState<GeoAnchor | null>(null)
  const viewGeo = plan.geo ?? draftGeo
  const needsFrame = !!draftGeo && !plan.geo
  const [keepRatio, setKeepRatio] = useState(true)
  const [reference, setReference] = useState<'none' | 'aerial' | 'image'>('none'), [referenceImage, setReferenceImage] = useState<string | null>(null), [referenceOpacity, setReferenceOpacity] = useState(.65), [referenceFailed, setReferenceFailed] = useState(false)
  const [providerChoice, setProviderChoice] = useState<'auto' | AerialSource>('auto')
  const referenceFile = useRef<HTMLInputElement>(null)
  const [previewOpen, setPreviewOpen] = useState(false), [showAreas, setShowAreas] = useState(true), [showLabels, setShowLabels] = useState(true)
  const [coordinateInput, setCoordinateInput] = useState('')
  const geoValues = (geo: GeoAnchor | null) => ({ lat: geo ? String(geo.lat) : '', lng: geo ? String(geo.lng) : '', width: String(geo?.widthMeters ?? 1000) })
  const [geoInput, setGeoInput] = useState(() => geoValues(plan.geo))
  const geoPending = JSON.stringify(geoInput) !== JSON.stringify(geoValues(plan.geo))
  const [base] = useState(FESTIVAL.mapRevision)
  const [conflict, setConflict] = useState(false)
  const [original] = useState(() => JSON.stringify(data))
  const dirty = useMemo(() => JSON.stringify(data) !== original, [data, original])
  const tiles = useMapTiles(), svg = useRef<SVGSVGElement>(null), fileRef = useRef<HTMLInputElement>(null)
  const satelliteUrl = useMemo(() => {
    if (!viewGeo) return null
    const center = toGeo({ x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 }, viewGeo)
    const widthMeters = viewGeo.widthMeters * viewport.width / MAP_W
    const zoom = Math.max(0, Math.min(21, Math.round(Math.log2(2 * Math.PI * 6378137 * Math.cos(center.lat * Math.PI / 180) * 800 / widthMeters / 256))))
    const params = new URLSearchParams({ api: '1', map_action: 'map', center: `${center.lat},${center.lng}`, zoom: String(zoom), basemap: 'satellite' })
    return `https://www.google.com/maps/@?${params}`
  }, [viewGeo, viewport])
  const cameraCenter = viewGeo ? toGeo({ x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 }, viewGeo) : null
  const provider = providerChoice === 'auto' ? cameraCenter && aerialProviderAt(cameraCenter) : providerChoice
  const aerialCoverage = !!provider && !!cameraCenter && withinAerialCoverage(provider, cameraCenter)
  const activeSource: MapSource = reference === 'aerial' && aerialCoverage && provider ? provider : 'own'
  const startedOnPin = useRef(false)
  const cameraDrag = useRef<{ start: Point; view: MapViewport; scale: number; moved: boolean } | null>(null)
  const suppressClick = useRef(false)
  const drag = useRef<{ id: string; moved: boolean; last: Point; canvasTop: number } | null>(null)
  // Selection controls and the draft status can appear above the canvas while
  // dragging. Compensate only for shifts the browser did not already absorb.
  useLayoutEffect(() => {
    if (!drag.current || !svg.current) return
    const shift = svg.current.getBoundingClientRect().top - drag.current.canvasTop
    if (Math.abs(shift) >= 1) window.scrollBy({ top: shift, behavior: 'instant' })
  })
  useEffect(() => {
    const el = svg.current!
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      if (drag.current || cameraDrag.current) return
      const bounds = el.getBoundingClientRect(), delta = e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? bounds.height : 1)
      setCursor(null); setGuides({})
      setViewport(v => zoomCamera(v, Math.exp(Math.max(-1, Math.min(1, delta * .002))), { x: (e.clientX - bounds.left) / bounds.width, y: (e.clientY - bounds.top) / bounds.height }, viewGeo))
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [viewGeo])
  const points = useMemo(() => [...data.pois, ...STAGES.map(s => ({ ...s, ...data.stages[s.id], id: 'stage-' + s.id, cat: 'stage' as const, detail: s.vibe }))], [data.pois, data.stages])
  const issues = useMemo(() => mapIssues(plan, points), [plan, points])
  const broken = useMemo(() => brokenLinks(plan, points), [plan, points])
  const origin = points.find(p => p.id === from), destination = points.find(p => p.id === to)
  useEffect(() => {
    if (from && !origin) { setFrom(''); setTo('') }
    if (to && !destination) setTo('')
  }, [from, to, origin, destination])
  const preview = useMemo(() => from && to ? walkingRoute(plan, points, from, to, true) : null, [plan, points, from, to])
  const selectedPoi = points.find(p => p.id === selected)
  const PlacementIcon = mode === 'place' && selectedPoi ? poiIcon(selectedPoi, plan) : CAT_ICON[poiKind]
  const design = plan.design ?? emptyDesign()
  const selectedArea = design.areas.find(a => selected === 'area:' + a.id || selected === 'label:' + a.id || selected === 'size:' + a.id || selected?.startsWith('vertex:' + a.id + ':'))
  const selectedNode = plan.nodes.find(n => 'node:' + n.id === selected)
  const update = (fn: (value: EditorState) => EditorState, record = true, geometry = true) => setHistory(h => { let next = fn(h.present); if (geometry && activeSource !== 'own') next = { ...next, plan: { ...next.plan, design: { ...(next.plan.design ?? emptyDesign()), source: mergeMapSources(next.plan.design?.source ?? 'own', activeSource) } } }; return { past: record ? [...h.past, h.present].slice(-30) : h.past, present: geometry ? { ...next, plan: { ...next.plan, verified: false } } : next, future: [] } })
  const changePlan = (fn: (p: MapPlan) => MapPlan, geometry = true) => update(d => ({ ...d, plan: fn(d.plan) }), true, geometry)
  const patchArea = (patch: Partial<MapArea>, geometry = true) => changePlan(p => ({ ...p, design: { ...(p.design ?? emptyDesign()), areas: (p.design?.areas ?? []).map(a => a.id === selectedArea?.id ? { ...a, ...patch } : a) } }), geometry)
  const createArea = (points: Point[], template?: StageTemplate) => {
    if (needsFrame) return flash('err', 'Zuerst die vier Geländepunkte setzen und das Gelände übernehmen.')
    if (points.some(p => !inMap(p))) return flash('err', 'Die Fläche muss im Arbeitsbereich liegen. „Ganzes Gelände“ anzeigen oder das Gelände neu festlegen.')
    if (polygonInvalid(points)) return flash('err', 'Mindestens drei unterschiedliche Eckpunkte setzen; Linien dürfen sich nicht kreuzen.')
    if (design.areas.length >= 60) return flash('err', 'Höchstens 60 Flächen pro Karte')
    const id = nextId('area', design.areas.map(a => a.id))
    const area: MapArea = { walkable: !template && ['zone', 'camping', 'green'].includes(areaKind), id, name: template?.name ?? areaPreset?.name ?? AREA_LABEL[areaKind], kind: template ? 'stage' : areaKind, points, color: template?.color ?? areaPreset?.color ?? AREA_COLOR[areaKind], height: template || ['stage', 'building'].includes(areaKind) ? 8 : 0, blocked: !!template || ['building', 'restricted', 'water'].includes(areaKind), label: { x: points.reduce((n, p) => n + p.x, 0) / points.length, y: points.reduce((n, p) => n + p.y, 0) / points.length }, labelSize: 24, labelAngle: 0 }
    if (template) { const frame = areaFrame(area); area.label = templateLabel(template, frame.center, frame.depth); area.labelSize = Math.max(8, Math.min(20, frame.width / (area.name.length * .6))) }
    changePlan(p => ({ ...p, design: { ...(p.design ?? emptyDesign()), source: mergeMapSources(p.design?.source ?? 'own', drawing.length ? draftSource : 'own'), areas: [...(p.design?.areas ?? []), area] } })); setDrawing([]); setRemoved([]); setCursor(null); setMode('select'); select('area:' + id)
  }
  const [removed, setRemoved] = useState<Point[]>([])
  const sketch = frameDrawing.length ? 'frame' : drawing.length ? 'area' : mode === 'frame' || mode === 'area' ? mode : null
  const editPoint = (redo = false) => {
    const vertices = sketch === 'frame' ? frameDrawing : drawing
    const setVertices = sketch === 'frame' ? setFrameDrawing : setDrawing
    const point = redo ? removed.at(-1) : vertices.at(-1)
    if (!point) return
    setVertices(redo ? [...vertices, point] : vertices.slice(0, -1))
    setRemoved(redo ? removed.slice(0, -1) : [...removed, point])
    if (mode !== sketch && sketch) changeMode(sketch)
  }
  const changeMode = (next: Mode) => { if (!drawing.length && !frameDrawing.length && mode !== next) setRemoved([]); drag.current = null; cameraDrag.current = null; setCursor(null); setGuides({}); setMode(next); select(null); setLastNode(null); setActiveWall(null) }
  const position = (id: string): Point | undefined => {
    if (id.startsWith('size:')) { const area = design.areas.find(a => a.id === id.slice(5)); return area ? resizeHandle(area) : undefined }
    if (id.startsWith('vertex:')) { const [, area, i] = id.split(':'); return design.areas.find(a => a.id === area)?.points[Number(i)] }
    if (id.startsWith('area:') || id.startsWith('label:')) return design.areas.find(a => a.id === id.split(':')[1])?.label
    if (id.startsWith('node:')) return plan.nodes.find(n => n.id === id.slice(5))
    if (id.startsWith('boundary:')) return plan.boundary[Number(id.slice(9))]
    if (id.startsWith('wall:')) { const [, w, i] = id.split(':').map(Number); return plan.barriers[w]?.[i] }
    return points.find(p => p.id === id)
  }
  const move = (id: string, p: Point, record = true) => update(d => {
    if (id.startsWith('size:')) return { ...d, plan: { ...d.plan, design: { ...(d.plan.design ?? emptyDesign()), areas: (d.plan.design?.areas ?? []).map(a => a.id === id.slice(5) ? resizeFromHandle(a, p, keepRatio) ?? a : a) } } }
    if (id.startsWith('vertex:') || id.startsWith('area:') || id.startsWith('label:')) {
      const [kind, areaId, vertex] = id.split(':')
      return { ...d, plan: { ...d.plan, design: { ...(d.plan.design ?? emptyDesign()), areas: (d.plan.design?.areas ?? []).map(a => {
        if (a.id !== areaId) return a
        if (kind === 'vertex') return { ...a, points: a.points.map((v, i) => i === Number(vertex) ? p : v) }
        if (kind === 'label') return { ...a, label: p }
        return moveFootprint(a, p)
      }) } } }
    }
    if (id.startsWith('node:')) return { ...d, plan: { ...d.plan, nodes: d.plan.nodes.map(n => n.id === id.slice(5) ? { ...n, ...p } : n) } }
    if (id.startsWith('boundary:')) return { ...d, plan: { ...d.plan, boundary: d.plan.boundary.map((v, i) => i === Number(id.slice(9)) ? p : v) } }
    if (id.startsWith('wall:')) { const [, w, i] = id.split(':').map(Number); return { ...d, plan: { ...d.plan, barriers: d.plan.barriers.map((wall, j) => j === w ? wall.map((v, k) => k === i ? p : v) : wall) } } }
    if (id.startsWith('stage-')) return { ...d, stages: { ...d.stages, [id.slice(6)]: p } }
    return { ...d, pois: d.pois.map(poi => poi.id === id ? { ...poi, ...p } : poi) }
  }, record, !id.startsWith('label:'))
  const toMap = (e: { clientX: number; clientY: number }, bounded = true): Point => {
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.current!.getScreenCTM()!.inverse())
    return bounded ? { x: clamp(p.x, MAP_W), y: clamp(p.y, MAP_H) } : { x: p.x, y: p.y }
  }
  const addPoi = (p: Point) => { if (needsFrame) return flash('err', 'Zuerst das Gelände übernehmen.'); const id = nextId('p', data.pois.map(p => p.id)); update(d => ({ ...d, pois: [...d.pois, { id, ...p, name: poiKind === 'info' ? 'Neuer Stand' : CAT_LABEL[poiKind], cat: poiKind, detail: '', important: true }] })); select(id) }
  const snapTolerance = () => viewport.width * 14 / (svg.current?.getBoundingClientRect().width || 800)
  const placement = (id: string, p: Point, bypass: boolean) => {
    if (!align || bypass || id.includes(':') && !id.startsWith('area:')) return { point: p, guides: {} }
    const anchors: Point[] = points.filter(place => place.id !== id)
    if (showAreas) for (const a of design.areas) if (id !== 'area:' + a.id) anchors.push(a.label)
    const result = alignPosition(p, anchors, snapTolerance() * .5)
    if (id.startsWith('area:')) {
      const area = design.areas.find(a => 'area:' + a.id === id)
      if (area) {
        const { label } = moveFootprint(area, result.point)
        if (Math.abs(label.x - result.point.x) > .001) delete result.guides.x
        if (Math.abs(label.y - result.point.y) > .001) delete result.guides.y
      }
    }
    return result
  }
  const chooseEndpoint = (id: string) => {
    if (!points.some(p => p.id === id)) return
    if (!from || to) { setFrom(id); setTo('') }
    else if (id !== from) setTo(id)
  }
  const startPlacement = () => {
    const id = selectedArea ? 'area:' + selectedArea.id : selectedPoi?.id
    if (!id || unfinished) return
    changeMode('place'); select(id)
    svg.current?.scrollIntoView({ block: 'center' })
    svg.current?.focus({ preventScroll: true })
  }
  const showOnMap = (locations: Point[]) => {
    if (!locations.length) return
    setCursor(null); setGuides({})
    if (locations.length === 1) {
      const { x, y } = locations[0]
      const width = Math.min(viewport.width, MAP_W / 3), height = width * MAP_H / MAP_W
      setViewport(limitCamera({ x: x - width / 2, y: y - height / 2, width, height }, viewGeo))
    } else setViewport(fitCamera(locations, viewGeo))
    svg.current?.scrollIntoView({ block: 'center' })
  }
  const routePoint = (p: Point, node?: string, poi?: string) => {
    try {
      const next = drawNetwork(plan, p, snapTolerance(), { from: lastNode, node, poi })
      if (JSON.stringify({ ...next.plan, verified: plan.verified }) !== JSON.stringify(plan)) changePlan(() => next.plan)
      setLastNode(next.node); select('node:' + next.node)
    } catch (e) { flash('err', errText(e)) }
  }
  const connect = (node: string) => { const p = plan.nodes.find(n => n.id === node); if (p) routePoint(p, node) }
  const addAt = (p: Point, bypass: boolean) => {
    if (mode === 'test') return
    if (mode === 'place') {
      if (!selected || !inMap(p)) return flash('err', 'Bitte innerhalb des Arbeitsbereichs platzieren.')
      move(selected, placement(selected, { x: Math.round(p.x), y: Math.round(p.y) }, bypass).point)
      setMode('select'); setGuides({}); setCursor(null)
      return
    }
    if (mode === 'frame' || mode === 'area') {
      setRemoved([])
      setDraftSource(previous => mergeMapSources((mode === 'frame' ? frameDrawing.length : drawing.length) === 0 ? 'own' : previous, activeSource))
    }
    if (mode === 'frame') { if (frameDrawing.length < 4) setFrameDrawing(v => [...v, p]); return }
    if (mode === 'pan' || mode === 'select') { select(null); return }
    if (needsFrame) return flash('err', 'Zuerst die vier Geländepunkte setzen und das Gelände übernehmen.')
    if (!inMap(p)) return flash('err', 'Außerhalb des Arbeitsbereichs. Zuerst das Gelände mit vier Punkten festlegen oder „Ganzes Gelände“ anzeigen.')
    if (mode === 'area') { if (drawing.length < 60) setDrawing(v => [...v, p]); else flash('err', 'Höchstens 60 Eckpunkte pro Fläche') }
    else if (mode === 'poi') addPoi(placement('', p, bypass).point)
    else if (mode === 'boundary') { changePlan(v => ({ ...v, boundary: [...v.boundary, p] })); select('boundary:' + plan.boundary.length) }
    else if (mode === 'wall') {
      const idx = activeWall ?? plan.barriers.length
      changePlan(v => ({ ...v, barriers: activeWall === null ? [...v.barriers, [p]] : v.barriers.map((wall, i) => i === idx ? [...wall, p] : wall) }))
      setActiveWall(idx); select(`wall:${idx}:${plan.barriers[idx]?.length ?? 0}`)
    } else if (mode === 'gate') {
      try { const next = drawNetwork(plan, p, snapTolerance(), { passage: true }); changePlan(() => next.plan); select('node:' + next.node) } catch (e) { flash('err', errText(e)) }
    } else if (mode === 'way') {
      const poi = nearbyPlace(points, p, snapTolerance())
      routePoint(poi ?? p, undefined, poi?.id)
    } else select(null)
  }
  const patchPoi = (id: string, patch: Partial<Poi>) => update(d => ({ ...d, pois: d.pois.map(p => p.id === id ? { ...p, ...patch } : p) }))
  const pinProps = (id: string, label: string) => ({ 'data-map-pin': id, style: { pointerEvents: ['pan', 'frame', 'area', 'place'].includes(mode) || mode === 'test' && id.startsWith('node:') ? 'none' as const : undefined }, tabIndex: ['pan', 'frame', 'area', 'place'].includes(mode) || mode === 'test' && id.startsWith('node:') ? -1 : 0, role: 'button', 'aria-label': mode === 'test' ? `${label} – als Routenpunkt wählen` : `${label} – mit Pfeiltasten verschieben`, 'aria-pressed': selected === id,
    onPointerDown: (e: React.PointerEvent) => { if (e.button !== 0) return; e.stopPropagation(); startedOnPin.current = true; if (mode === 'test') { chooseEndpoint(id); return } if (mode === 'way') { drag.current = null; if (id.startsWith('node:')) connect(id.slice(5)); else { const poi = points.find(p => p.id === id); if (poi) routePoint(poi, undefined, poi.id) }; return } e.currentTarget.setPointerCapture(e.pointerId); drag.current = { id, moved: false, last: position(id)!, canvasTop: svg.current!.getBoundingClientRect().top }; select(id) },
    onClick: (e: React.MouseEvent) => e.stopPropagation(),
    onKeyDown: (e: React.KeyboardEvent) => { if (mode === 'test') { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); chooseEndpoint(id) }; return } if (e.key === 'Enter' && mode === 'way') { e.preventDefault(); if (id.startsWith('node:')) connect(id.slice(5)); else { const poi = points.find(p => p.id === id); if (poi) routePoint(poi, undefined, poi.id) }; return } const delta = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; const p = position(id); if (!delta || !p) return; e.preventDefault(); const step = e.shiftKey ? 25 : 5; move(id, { x: clamp(p.x + delta[0] * step, MAP_W), y: clamp(p.y + delta[1] * step, MAP_H) }) }, onFocus: () => { if (mode !== 'test' && mode !== 'place') select(id) } })
  const zoom = (factor: number) => { setCursor(null); setViewport(v => zoomCamera(v, factor, { x: .5, y: .5 }, viewGeo)) }
  const pan = (x: number, y: number) => { setCursor(null); setViewport(v => limitCamera({ ...v, x: v.x + x * v.width / 3, y: v.y + y * v.height / 3 }, viewGeo)) }
  const locate = () => {
    try {
      const target = readCoordinates(locationInput), geo = viewGeo ?? { ...target, widthMeters: 2000 }
      if (!viewGeo) setDraftGeo(geo)
      setViewport(cameraAt(target.lat, target.lng, geo)); changeMode('pan'); setReferenceFailed(false); setAvailableStep(v => Math.max(v, 1)); if (!advanced && !plan.geo) { setStep(1); changeMode('frame') }
      const covered = aerialProviderAt(target)
      setProviderChoice('auto'); setReference(covered ? 'aerial' : 'none'); tiles.enable(!covered)
      if (!covered) flash('ok', 'Standort angezeigt. Amtliche Luftbilder sind für Thüringen und Tschechien verfügbar; hier kannst du OpenStreetMap oder eine eigene lizenzierte Zeichenhilfe nutzen.')
    } catch (e) { flash('err', errText(e)) }
  }
  const applyFrame = () => {
    if (!viewGeo) return
    try {
      const next = frameWorkspace(data, frameDrawing, viewGeo)
      if (draftSource !== 'own') next.plan = { ...next.plan, design: { ...(next.plan.design ?? emptyDesign()), source: mergeMapSources(next.plan.design?.source ?? 'own', draftSource) } }
      update(() => next); setGeoInput(geoValues(next.plan.geo)); setCoordinateInput(''); setFrameDrawing([]); setRemoved([]); setReferenceImage(null)
      if (reference === 'image') setReference('none')
      setViewport(fitCamera(next.plan.boundary, next.plan.geo)); changeMode('select'); setAvailableStep(v => Math.max(v, 2))
    } catch (e) { flash('err', errText(e)) }
  }
  const pointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    startedOnPin.current = false; suppressClick.current = false
    if (mode === 'poi') { setCursor(null); setGuides({}) }
    if (e.button === 0) e.currentTarget.focus({ preventScroll: true })
    if (!['pan', 'select', 'area', 'frame', 'test', 'place'].includes(mode) && e.button !== 1) return
    if (e.button !== 0 && e.button !== 1) return
    e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId)
    cameraDrag.current = { start: { x: e.clientX, y: e.clientY }, view: viewport, scale: viewport.width / e.currentTarget.getBoundingClientRect().width, moved: false }
  }
  const pointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const camera = cameraDrag.current
    if (camera) {
      const dx = e.clientX - camera.start.x, dy = e.clientY - camera.start.y
      if (!camera.moved && Math.hypot(dx, dy) < 4) return
      camera.moved = true; suppressClick.current = true; setCursor(null); setGuides({})
      setViewport(limitCamera({ ...camera.view, x: camera.view.x - dx * camera.scale, y: camera.view.y - dy * camera.scale }, viewGeo)); return
    }
    if (mode === 'area' || mode === 'frame') setCursor(toMap(e, false))
    if ((mode === 'place' && selected || mode === 'poi') && !e.buttons) {
      const point = toMap(e, false)
      if (!inMap(point) || mode === 'poi' && (e.target as Element).closest('[data-map-pin]')) {
        setCursor(null); setGuides({}); return
      }
      const target = mode === 'poi' ? placement('', point, e.altKey) : placement(selected!, toMap(e), e.altKey)
      setGuides(target.guides); setCursor(target.point)
    }
    if (!(e.buttons & 1)) { drag.current = null; return }
    const current = drag.current; if (!current) return
    const { point, guides: lines } = placement(current.id, toMap(e), e.altKey)
    setGuides(lines)
    if (point.x === current.last.x && point.y === current.last.y) return
    const first = !current.moved; current.moved = true; current.last = point; move(current.id, point, first)
  }
  const drawingKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.preventDefault(); if (mode === 'test') { setFrom(''); setTo('') }; setDrawing([]); setFrameDrawing([]); setRemoved([]); changeMode('select') }
    if (e.key === 'Enter' && mode === 'area' && drawing.length >= 3) { e.preventDefault(); createArea(drawing) }
    if (e.key === 'Enter' && mode === 'frame' && frameDrawing.length === 4) { e.preventDefault(); applyFrame() }
    if (e.key === 'Backspace' && ['area', 'frame'].includes(mode)) { e.preventDefault(); editPoint() }
  }
  const undo = (redo = false) => { drag.current = null; const next = redo ? history.future[0] : history.past.at(-1); if (!next) return; setGeoInput(geoValues(next.plan.geo)); setCoordinateInput(''); if (JSON.stringify(next.plan.geo) !== JSON.stringify(plan.geo)) setViewport(fitCamera(next.plan.boundary, next.plan.geo)); setHistory(h => redo ? { past: [...h.past, h.present], present: next, future: h.future.slice(1) } : { past: h.past.slice(0, -1), present: next, future: [h.present, ...h.future] }); select(null); setLastNode(null); setActiveWall(null) }
  const applyGeo = () => { try { const geo = { lat: Number(geoInput.lat), lng: Number(geoInput.lng), widthMeters: Number(geoInput.width) }; if (!geoInput.lat.trim() || !geoInput.lng.trim()) throw new Error('Breiten- und Längengrad fehlen'); parseMapPlan({ ...plan, geo }); changePlan(p => ({ ...p, geo })); setGeoInput(geoValues(geo)); setCoordinateInput(''); setReference('none'); setReferenceFailed(false); setViewport(FULL_MAP); tiles.enable(true) } catch (e) { flash('err', errText(e)) } }
  const unfinished = drawing.length > 0 || frameDrawing.length > 0
  const sketchData: MapSketch = {
    version: 1, data, step, availableStep, advanced, drawing, frameDrawing, draftSource,
    draftGeo, viewport, areaKind, preset: areaPreset?.name, aerial: reference === 'aerial', providerChoice, geoInput,
  }
  const draft = useMapDraft(admin, slug, base, sketchData, dirty || unfinished || geoPending, busy)
  const locked = draft.state === 'loading' || !!draft.candidate || draft.state === 'published' || base === undefined
  const pendingEdit = draft.state !== 'published' && (!draft.synced || !!coordinateInput)
  useAdminDraft('Karte', pendingEdit, busy)
  const resume = (s: MapSketch) => {
    if (!draft.candidate) return
    if (pendingEdit && !window.confirm('Deine ungesicherten Eingaben durch den persönlichen Zwischenstand ersetzen?')) return
    setCoordinateInput(''); setRemoved([]); setReferenceImage(null)
    setHistory({ past: [], present: s.data, future: [] })
    setGeoInput(s.geoInput); setDraftGeo(s.draftGeo); setDraftSource(s.draftSource)
    setDrawing(s.drawing); setFrameDrawing(s.frameDrawing)
    setStep(s.step); setAvailableStep(s.availableStep); setAdvanced(s.advanced)
    setAreaKind(s.areaKind); setAreaPreset(AREA_PRESETS.find(p => p.name === s.preset) ?? null)
    setExtras(!!s.drawing.length)
    setViewport(limitCamera(s.viewport, s.data.plan.geo ?? s.draftGeo))
    setProviderChoice(s.providerChoice); setReference(s.aerial ? 'aerial' : 'none')
    changeMode(s.frameDrawing.length ? 'frame' : s.drawing.length ? 'area' : 'select')
    draft.resume(draft.candidate, s)
  }
  const discard = async () => {
    if (!window.confirm('Deinen persönlichen Zwischenstand endgültig löschen? Die Festivalkarte bleibt erhalten.')) return
    setBusy(true)
    try { await draft.discard() } finally { setBusy(false) }
  }
  const refresh = async () => {
    if ((pendingEdit || conflict || draft.state === 'conflict') && !window.confirm('Aktuelle Festivalkarte laden? Nicht gesicherte Änderungen gehen verloren.')) return
    setBusy(true)
    try { await draft.beforePublish(); await reload() }
    catch (e) { flash('err', errText(e)) } finally { setBusy(false) }
  }
  const save = async () => {
    if (locked || conflict || base === undefined || draft.state === 'conflict') return
    setBusy(true)
    try {
      parseMapPlan(plan)
      const backup = await draft.beforePublish()
      if (backup.conflict) return
      await admin.saveMap(slug, {
        baseRevision: base, draftRevision: backup.revision,
        siteMap: data.siteMap === FESTIVAL.siteMap ? undefined : data.siteMap, mapPlan: plan,
        stages: Object.entries(data.stages).map(([id, p]) => ({ id, ...p })),
        pois: data.pois.map(({ confirmedMin: _c, ...p }) => ({ ...p, name: p.name.trim(), detail: p.detail.trim() })),
      })
      draft.published()
      await reload()
      flash('ok', 'Karte gespeichert')
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) setConflict(true)
      flash('err', errText(e))
    } finally { setBusy(false) }
  }
  const editingPoints = unfinished || !!sketch && removed.length > 0
  const canUndo = editingPoints ? unfinished : history.past.length > 0
  const canRedo = editingPoints ? removed.length > 0 : history.future.length > 0
  const rewind = (redo = false) => {
    if (busy || previewOpen || drag.current || cameraDrag.current || !(redo ? canRedo : canUndo)) return
    if (mode === 'place') changeMode('select')
    if (editingPoints) editPoint(redo)
    else undo(redo)
  }
  const shortcut = (e: React.KeyboardEvent) => {
    if (e.defaultPrevented || e.altKey || !(e.ctrlKey || e.metaKey) || previewOpen || e.nativeEvent.isComposing) return
    if ((e.target as Element).closest('input, textarea, select, [contenteditable], [role="dialog"]')) return
    const key = e.key.toLowerCase()
    if (key !== 'z' && key !== 'y') return
    e.preventDefault()
    if (!e.repeat) rewind(key === 'y' || e.shiftKey)
  }
  const chooseStep = (next: number) => {
    if (unfinished) return
    setStep(next); setExtras(false)
    changeMode(next === 1 && !plan.geo ? 'frame' : next === 3 ? 'gate' : next === 4 ? 'way' : next === 5 ? 'wall' : next === 6 ? 'poi' : 'select')
  }
  const continueReady = step === 0 ? !!viewGeo : step === 1 ? !!plan.geo && !polygonInvalid(plan.boundary) : true
  const nextStep = () => { if (!continueReady || unfinished) return; setAvailableStep(v => Math.max(v, Math.min(7, step + 1))); chooseStep(Math.min(7, step + 1)) }
  const canEdit = advanced || !!plan.geo && !polygonInvalid(plan.boundary)
  return <>
    <MapDraftStatus draft={draft} slug={slug} base={base} sketch={sketchData} conflict={conflict} resume={resume} discard={discard} refresh={refresh} />
    <div className="map-workbench" onKeyDown={shortcut} inert={locked} aria-disabled={locked}>
    <section className="card map-workbench-header">
      <div className="row" style={{ gap: 12, flexWrap: 'wrap' }}><div className="grow"><h2 className="admin-h">Geländekarte · {FESTIVAL.name}</h2><p className="small muted">Ein Schritt nach dem anderen. Gespeicherte Pläne bleiben jederzeit bearbeitbar.</p></div><span className={`tag ${plan.verified ? 'ok' : ''}`}>{plan.verified ? 'Wege freigegeben' : 'Wege im Entwurf'}</span></div>
      <MapWorkflow step={step} available={availableStep} locked={unfinished} choose={chooseStep} />
      <div className="map-step-heading"><div><h3 className="admin-h">{step + 1}. {MAP_STEPS[step].title}</h3><p className="small muted">{MAP_STEPS[step].hint}</p></div><div className="map-step-actions"><button className="btn ghost sm" disabled={step === 0 || unfinished} onClick={() => chooseStep(step - 1)}>Zurück</button>{step < 7 && <button className="btn primary sm" disabled={!continueReady || unfinished} onClick={nextStep}>Weiter: {MAP_STEPS[step + 1].title}</button>}</div></div>
      {unfinished && <p role="status" className="small">Die offene Zeichnung abschließen oder verwerfen, bevor du den Schritt wechselst.</p>}
    </section>
    {(advanced || step < 2) && <section className="card map-location-steps" aria-label="Gelände auf dem Luftbild planen">
      {(advanced || step === 0) && <>
      <h3 className="admin-h">1. Standort finden</h3>
      <div className="map-location-row"><label className="admin-field"><span>Ungefähre Koordinaten oder vollständiger Kartenlink</span><input className="field" value={locationInput} placeholder="50.55, 13.65" onChange={e => setLocationInput(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); locate() } }} /></label><button className="btn primary" onClick={locate} disabled={!locationInput.trim()}>Standort mit Luftbild anzeigen</button></div>
      <p className="small muted">Der Ausschnitt springt zum Standort. Mausrad oder Trackpad zoomen; mit „Karte verschieben“ ziehst du die Karte auch auf dem Touchscreen. Das verändert keine gespeicherten Orte. In Thüringen laden amtliche Luftbilder von GDI-Th, in Tschechien von ČÚZK; andernorts OpenStreetMap.</p>
      </>}
      {(advanced || step === 1) && <>
      <h3 className="admin-h">Gelände mit vier Punkten festlegen</h3>
      <div className="map-editor-toolbar"><button className="btn secondary" disabled={!viewGeo || drawing.length > 0} aria-pressed={mode === 'frame'} onClick={() => changeMode('frame')}>{frameDrawing.length ? 'Geländepunkte weiterzeichnen' : 'Gelände neu abgrenzen'}</button>{frameDrawing.length > 0 && <><span className="small">{frameDrawing.length} / 4 Eckpunkte</span><button className="btn primary" disabled={frameDrawing.length !== 4} onClick={applyFrame}>Gelände übernehmen</button><button className="btn ghost sm" onClick={() => editPoint()}>Letzten Geländepunkt entfernen</button><button className="btn ghost sm" onClick={() => { setFrameDrawing([]); changeMode('pan') }}>Geländepunkte verwerfen</button></>}</div>
      <p className="tiny muted">Vier Punkte der Reihe nach um das ganze Gelände setzen. Erst „Gelände übernehmen“ ändert den Plan. Vorhandene geografische Positionen bleiben erhalten; die Wegefreigabe wird zurückgesetzt.</p>
      </>}
    </section>}
    <div className="map-workbench-grid">
      <section className="card map-editor-surface">
        {(mode === 'frame' || mode === 'area') && <p className="tiny muted">Klicken setzt einen Punkt. Ziehen verschiebt die Karte. Mausrad zoomt. Rückgängig: Strg+Z / ⌘Z · Wiederholen: Strg+Y / ⇧⌘Z.</p>}
        <div className="map-toolstrip" role="toolbar" aria-label="Kartenwerkzeuge" onKeyDown={e => { if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return; const buttons = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]; const i = buttons.indexOf(document.activeElement as HTMLButtonElement); const n = e.key === 'Home' ? 0 : e.key === 'End' ? buttons.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + buttons.length) % buttons.length; e.preventDefault(); buttons[n]?.focus() }}>
          {MAP_TOOLS.map(tool => { const Icon = tool.icon; const disabled = !advanced && 'step' in tool && tool.step > availableStep || (tool.id === 'frame' ? !viewGeo || drawing.length > 0 : !['select', 'pan'].includes(tool.id) && (!canEdit || frameDrawing.length > 0 || drawing.length > 0 && tool.id !== 'area')); return <button key={tool.id} className="map-tool" title={tool.label} aria-label={tool.label} aria-pressed={tool.id === 'stage' ? step === 2 && mode === 'select' : mode === tool.id} disabled={disabled} onClick={() => { if ('step' in tool && !unfinished) { setStep(tool.step); setAvailableStep(v => Math.max(v, tool.step)) }; if (tool.id === 'area') setExtras(true); changeMode(tool.id === 'stage' ? 'select' : tool.id) }}><Icon size={20} aria-hidden="true" /><span>{tool.short}</span></button> })}
        </div>
        <div className="map-canvas-actions"><button className="btn ghost sm" disabled={!canUndo || busy} onClick={() => rewind()} title="Rückgängig (Strg+Z oder ⌘Z)" aria-keyshortcuts="Control+Z Meta+Z" aria-label="Rückgängig"><Undo2 size={16} /></button><button className="btn ghost sm" disabled={!canRedo || busy} onClick={() => rewind(true)} title="Wiederholen (Strg+Y oder ⇧⌘Z)" aria-keyshortcuts="Control+Y Control+Shift+Z Meta+Shift+Z" aria-label="Wiederholen"><Redo2 size={16} /></button>{(mode === 'way' || mode === 'wall') && <button className="btn secondary sm" onClick={() => { setLastNode(null); setActiveWall(null) }}>Neue Linie beginnen</button>}<button className="btn ghost sm" onClick={() => setPreviewOpen(true)}>3D-Vorschau</button><button className="btn ghost sm" aria-expanded={extras} onClick={() => setExtras(v => !v)}>Weitere Flächen</button></div>
        {canEdit && !unfinished && <div className="map-placement-tools">
          {(mode === 'select' || mode === 'poi') && (selectedPoi || selectedArea) && <>
            <strong>{selectedArea?.name || selectedPoi?.name || 'Fläche'}</strong>
            <button className="btn secondary sm" onClick={startPlacement}>Auf Karte platzieren</button>
            <button className="btn ghost sm" onClick={() => showOnMap(selectedArea?.points ?? (selectedPoi ? [selectedPoi] : []))}>Auswahl zeigen</button>
          </>}
          {(mode === 'select' || mode === 'place' || mode === 'poi') && <>
            <label className="row small"><input type="checkbox" checked={align} onChange={e => { setAlign(e.target.checked); setGuides({}) }} /> An Hilfslinien einrasten</label>
            {align && <span className="tiny muted">Alt gedrückt halten für freie Position</span>}
          </>}
          {mode === 'place' && <><span role="status">Neue Position für {selectedArea?.name || selectedPoi?.name} anklicken.</span><button className="btn ghost sm" onClick={() => changeMode('select')}>Abbrechen</button></>}
          {mode !== 'place' && (advanced || availableStep >= 4) && <button className="btn secondary sm" aria-pressed={mode === 'test'} onClick={() => {
            if (mode === 'test') { setFrom(''); setTo(''); changeMode('select') }
            else { changeMode('test'); setFrom(''); setTo('') }
          }}>{mode === 'test' ? 'Routentest beenden' : 'Route testen'}</button>}
          {mode === 'test' && <>
            <span className="grow" role="status">
              {origin && <strong>A · {origin.name} → {destination ? 'B · ' + destination.name : 'B · Ziel auf der Karte wählen'}</strong>}
              {!origin ? 'A · Start auf der Karte wählen' : destination && <span className="map-route-result">{preview ? `${preview.meters} m · ca. ${preview.minutes} Min.` : 'Kein freier Weg. Prüfe Zugänge und Sperren.'}</span>}
            </span>
            {preview && <button className="btn ghost sm" onClick={() => showOnMap(preview.points)}>Ganzen Weg zeigen</button>}
            {from && <button className="btn ghost sm" onClick={() => { setFrom(''); setTo('') }}>Neu wählen</button>}
          </>}
          {broken.length > 0 && <div className="map-broken-links">
            <strong>{broken.length === 1 ? '1 unterbrochene Verbindung' : broken.length + ' unterbrochene Verbindungen'}</strong>
            <select className="field" aria-label="Problemstelle zeigen" value="" onChange={e => {
              const link = broken[Number(e.target.value)]
              if (link) showOnMap([link.obstruction])
            }}>
              <option value="" disabled>Problemstelle zeigen …</option>
              {broken.map((link, index) => <option value={index} key={index}>{link.label}</option>)}
            </select>
          </div>}
        </div>}
        <details className="map-disclosure" open={advanced || undefined}><summary>Kartenunterlage & Ansicht</summary>
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', marginBottom: 10 }}>
          <button className="btn secondary sm" disabled={!viewGeo} onClick={() => { setReference('none'); tiles.enable(!tiles.enabled) }}>{tiles.enabled ? 'Kartenunterlage ausblenden' : 'OpenStreetMap laden'}</button>
          <label className="admin-field map-reference-source"><span>Luftbildquelle</span><select aria-label="Luftbildquelle" className="field" value={providerChoice} onChange={e => { setProviderChoice(e.target.value as 'auto' | AerialSource); setReferenceFailed(false) }}><option value="auto">Automatisch nach Standort</option><option value="tlbg">Thüringen · GDI-Th</option><option value="cuzk">Tschechien · ČÚZK</option></select></label>
          <button className="btn secondary sm" disabled={reference !== 'aerial' && (!viewGeo || !aerialCoverage)} onClick={() => { tiles.enable(false); setReferenceFailed(false); setReference(reference === 'aerial' ? 'none' : 'aerial') }}>{reference === 'aerial' ? 'Luftbild ausblenden' : provider ? `Luftbild ${AERIAL_PROVIDERS[provider].shortLabel} laden` : 'Luftbild laden'}</button>
          <button className="btn ghost sm" onClick={() => referenceFile.current?.click()}>Zeichenhilfe hochladen</button>
          <input ref={referenceFile} hidden type="file" accept="image/png,image/jpeg,image/webp" onChange={async e => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; try { const image = await readSiteMap(file); setReferenceImage(image); setReference('image'); setReferenceFailed(false); tiles.enable(false) } catch (error) { flash('err', errText(error)) } }} />
          {satelliteUrl ? <a className="btn secondary sm" href={satelliteUrl} target="_blank" rel="noopener noreferrer" aria-label="Satellit bei Google Maps (neuer Tab)"><ExternalLink size={16} /> Satellit bei Google Maps</a> : <button className="btn secondary sm" disabled title="Zuerst die Festivalposition übernehmen"><ExternalLink size={16} /> Satellit bei Google Maps</button>}
          <button className="btn ghost sm" onClick={() => fileRef.current?.click()}><ImageUp size={16} /> {data.siteMap ? 'Bildplan ersetzen' : 'Bildplan veröffentlichen'}</button>
          {data.siteMap && <button className="btn ghost sm" onClick={() => update(d => ({ ...d, siteMap: null }))}><X size={16} /> Plan entfernen</button>}
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={async e => { const file = e.target.files?.[0]; e.target.value = ''; if (!file) return; setBusy(true); try { const image = await readSiteMap(file); update(d => ({ ...d, siteMap: image })); tiles.enable(false) } catch (error) { flash('err', errText(error)) } finally { setBusy(false) } }} />
        </div>
        <p className="tiny muted">{viewGeo ? 'Amtliche Luftbilder dienen hier als Zeichenunterlage. Der externe Google-Link dient nur zur Orientierung. Bilder können älter sein als der aktuelle Geländeaufbau.' : 'Zuerst oben ungefähre Koordinaten eingeben und den Standort anzeigen.'}</p>
        <div className="map-editor-toolbar"><label className="row small"><input type="checkbox" checked={showAreas} onChange={e => setShowAreas(e.target.checked)} /> Flächen anzeigen</label><label className="row small"><input type="checkbox" checked={showLabels} onChange={e => setShowLabels(e.target.checked)} /> Beschriftungen anzeigen</label></div>
        {reference !== 'none' && <div className="reference-controls"><label className="admin-field"><span>Deckkraft der Zeichenhilfe · {Math.round(referenceOpacity * 100)} %</span><input type="range" min="0" max="1" step=".05" value={referenceOpacity} onChange={e => setReferenceOpacity(Number(e.target.value))} /></label><button className="btn ghost sm" onClick={() => setReference('none')}>Zeichenhilfe ausblenden</button><p className="tiny muted">Nur im Editor sichtbar. Eigene Bildvorlagen bleiben lokal bis zum Verlassen der Karte; nordorientierten Ausschnitt passend zum Maßstab verwenden. Amtliche Luftbilder sind für Thüringen und Tschechien verfügbar. Am Rand der Abdeckung die Luftbildquelle bei Bedarf selbst wählen. Die Bilder zeigen keine verlässlich aktuellen Festivalaufbauten.</p></div>}
        </details>
        {needsFrame && <p role="status" className="small">Standort als Vorschau angezeigt. Jetzt vier Geländepunkte setzen und mit „Gelände übernehmen“ bestätigen.</p>}
        <svg ref={svg} className="map-editor-canvas" style={{ cursor: mode === 'pan' || mode === 'select' ? 'grab' : 'crosshair' }} viewBox={`${viewport.x} ${viewport.y} ${viewport.width} ${viewport.height}`} aria-label="Karte bearbeiten" tabIndex={0} onKeyDown={drawingKey}
          onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={() => { drag.current = null; cameraDrag.current = null; setGuides({}) }} onPointerCancel={() => { drag.current = null; cameraDrag.current = null; suppressClick.current = true; setGuides({}) }} onPointerLeave={() => { setCursor(null); setGuides({}) }}
          onClick={e => { if (!suppressClick.current && !startedOnPin.current && (e.target === e.currentTarget || (e.target as Element).closest('[data-ground]'))) addAt(toMap(e, false), e.altKey) }}>
          <g data-ground><Ground satellite={false} siteMap={tiles.enabled || reference !== 'none' ? null : data.siteMap} plain={!!viewGeo || plan.boundary.length > 0} background={plan.design?.background} />{tiles.enabled && viewGeo && <MapTiles geo={viewGeo} viewport={viewport} scale={800 / viewport.width} onError={tiles.fail} clipToMap={false} />}
          {reference === 'aerial' && viewGeo && provider && aerialCoverage && <MapReference geo={viewGeo} viewport={viewport} source={provider} opacity={referenceOpacity} status={setReferenceFailed} />}
          {reference === 'image' && referenceImage && <image data-testid="reference-image" href={referenceImage} width={MAP_W} height={MAP_H} opacity={referenceOpacity} preserveAspectRatio="xMidYMid meet" />}
          </g>
          {viewGeo && <rect data-testid="working-frame" width={MAP_W} height={MAP_H} fill="none" stroke="#94a3b8" strokeDasharray="8 6" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
          {showAreas && <DesignAreas plan={plan} labels={showLabels} onSelect={mode === 'select' ? id => { startedOnPin.current = true; select('area:' + id) } : undefined} />}
          {selectedArea && mode === 'select' && <g><polygon points={pointList(selectedArea.points)} fill="none" stroke="#fff" strokeWidth="3" strokeDasharray="6 4" vectorEffect="non-scaling-stroke" pointerEvents="none" />{selectedArea.points.map((p, i) => <g key={i} transform={`translate(${p.x} ${p.y}) scale(${viewport.width / MAP_W})`} className="ed-pin" {...pinProps(`vertex:${selectedArea.id}:${i}`, `Flächenecke ${i + 1}`)}><circle r="9" fill="#fff" stroke="#111827" strokeWidth="3" /></g>)}<g transform={`translate(${selectedArea.label.x} ${selectedArea.label.y}) scale(${viewport.width / MAP_W})`} className="ed-pin" {...pinProps(selected?.startsWith('label:') ? 'label:' + selectedArea.id : 'area:' + selectedArea.id, selected?.startsWith('label:') ? 'Beschriftung' : 'Ganze Fläche')}><circle r="15" fill="#111827" stroke="#fff" strokeWidth="2" /><path d="M-7 0H7M0-7V7" stroke="#fff" strokeWidth="2" /></g></g>}
          {selectedArea && mode === 'select' && <g transform={`translate(${resizeHandle(selectedArea).x} ${resizeHandle(selectedArea).y}) scale(${viewport.width / MAP_W})`} className="ed-pin" {...pinProps('size:' + selectedArea.id, 'Fläche skalieren')}><rect x="-10" y="-10" width="20" height="20" rx="3" fill="#fff" stroke="#7c3aed" strokeWidth="3" /><path d="M-5 5L5-5M-2-5H5V2" fill="none" stroke="#111827" strokeWidth="2" /></g>}
          <PlanGeometry plan={plan} />
          {plan.access.map(access => { const p = points.find(p => p.id === access.poi), n = plan.nodes.find(n => n.id === access.node); return p && n ? <line key={access.poi} x1={p.x} y1={p.y} x2={n.x} y2={n.y} stroke="#facc15" strokeWidth="3" strokeDasharray="5 5" pointerEvents="none" /> : null })}
          <RouteOverlay broken={broken} points={points} from={from} to={to} preview={preview} scale={viewport.width / MAP_W} />
          {points.map(p => { const I = poiIcon(p, plan), style = plan.styles[p.id], color = style?.color ?? (p.cat === 'stage' ? STAGES.find(s => 'stage-' + s.id === p.id)?.color : '#a78bfa'); return <g key={p.id} transform={`translate(${p.x} ${p.y}) scale(${viewport.width / MAP_W})`} className={'ed-pin' + (selected === p.id ? ' on' : '')} {...pinProps(p.id, p.cat === 'stage' ? 'Bühne ' + p.name : p.name)}><circle r="18" fill={color} stroke="#111827" strokeWidth="3" /><I x={-10} y={-10} width={20} height={20} color={pinInk(color ?? '#a78bfa')} /><text y="37" textAnchor="middle" className="ed-label">{p.name}</text></g> })}
          {mode !== 'test' && plan.nodes.map(n => <g key={n.id} transform={`translate(${n.x} ${n.y}) scale(${viewport.width / MAP_W})`} className={'ed-pin' + (selected === 'node:' + n.id ? ' on' : '')} {...pinProps('node:' + n.id, nodeLabel(n.id))}><circle r="22" fill="transparent" /><circle r="10" fill={lastNode === n.id ? '#facc15' : isPassage(n.id) ? '#c4b5fd' : '#2dd4bf'} stroke="#111827" strokeWidth="3" /><text y="-17" textAnchor="middle" className="ed-label">{isPassage(n.id) ? nodeLabel(n.id) : n.id}</text></g>)}
          {mode === 'boundary' && plan.boundary.map((p, i) => <g key={i} transform={`translate(${p.x} ${p.y}) scale(${viewport.width / MAP_W})`} className="ed-pin" {...pinProps('boundary:' + i, 'Geländeecke ' + (i + 1))}><rect x={-8} y={-8} width={16} height={16} fill="#c4b5fd" /></g>)}
          {mode === 'wall' && plan.barriers.flatMap((wall, w) => wall.map((p, i) => <g key={`${w}:${i}`} transform={`translate(${p.x} ${p.y}) scale(${viewport.width / MAP_W})`} className="ed-pin" {...pinProps(`wall:${w}:${i}`, `Wand ${w + 1}, Punkt ${i + 1}`)}><rect x={-7} y={-7} width={14} height={14} fill="#fb7185" /></g>))}
          {frameDrawing.length > 0 && <g pointerEvents="none"><polyline data-testid="terrain-draft" points={pointList(frameDrawing.length === 4 ? [...frameDrawing, frameDrawing[0]] : mode === 'frame' && cursor ? [...frameDrawing, cursor] : frameDrawing)} stroke="#c4b5fd" strokeWidth="3" vectorEffect="non-scaling-stroke" fill={frameDrawing.length === 4 ? 'rgba(167,139,250,.15)' : 'none'} />{frameDrawing.map((p, i) => <g key={i} transform={`translate(${p.x} ${p.y}) scale(${viewport.width / 800})`}><circle r="12" fill="#7c3aed" stroke="#fff" strokeWidth="2" /><text textAnchor="middle" y="4" fontSize="12" fill="#fff">{i + 1}</text></g>)}</g>}
          {drawing.length > 0 && <g><polyline points={pointList(mode === 'area' && cursor ? [...drawing, cursor] : drawing)} stroke="#facc15" strokeWidth="3" vectorEffect="non-scaling-stroke" fill="rgba(250,204,21,.12)" pointerEvents="none" />{drawing.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r={(i === 0 && drawing.length >= 3 ? 11 : 6) * viewport.width / 800} fill="#facc15" stroke="#111827" strokeWidth="2" vectorEffect="non-scaling-stroke" pointerEvents={i === 0 && drawing.length >= 3 && mode === 'area' ? 'auto' : 'none'} role={i === 0 && drawing.length >= 3 && mode === 'area' ? 'button' : undefined} aria-label={i === 0 && drawing.length >= 3 && mode === 'area' ? 'Polygon schließen' : undefined} tabIndex={i === 0 && drawing.length >= 3 && mode === 'area' ? 0 : undefined} onPointerDown={e => e.stopPropagation()} onClick={e => { e.stopPropagation(); if (i === 0 && drawing.length >= 3) createArea(drawing) }} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); createArea(drawing) } }} />)}</g>}
          {mode === 'way' && lastNode && <LinePreview key={lastNode} plan={plan} places={points} from={lastNode} scale={viewport.width / MAP_W} />}
          {mode === 'wall' && activeWall !== null && <LinePreview plan={plan} places={points} from={null} wall={plan.barriers[activeWall]?.at(-1)} scale={viewport.width / MAP_W} />}
          <g pointerEvents="none" stroke="#67e8f9" aria-hidden="true">
            {guides.x !== undefined && <line data-testid="map-align-x" x1={guides.x} x2={guides.x} y1={viewport.y} y2={viewport.y + viewport.height} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />}
            {guides.y !== undefined && <line data-testid="map-align-y" y1={guides.y} y2={guides.y} x1={viewport.x} x2={viewport.x + viewport.width} strokeDasharray="6 4" vectorEffect="non-scaling-stroke" />}
            {(mode === 'place' || mode === 'poi') && cursor && (mode === 'place' && selectedArea
              ? <polygon points={pointList(moveFootprint(selectedArea, cursor).points)} fill={selectedArea.color} fillOpacity=".6" strokeWidth="2" vectorEffect="non-scaling-stroke" />
              : <g data-testid="map-placement-preview" transform={`translate(${cursor.x} ${cursor.y}) scale(${viewport.width / MAP_W})`}>
                <circle r="19" strokeWidth="2" vectorEffect="non-scaling-stroke" fill="#222538" />
                <PlacementIcon x="-11" y="-11" width="22" height="22" color="#67e8f9" />
              </g>)}
          </g>
        </svg>
        {tiles.enabled && <MapAttribution failed={tiles.failed} />}
        {reference === 'aerial' && provider && <AerialCredit source={provider} />}
        {reference === 'aerial' && !aerialCoverage && <p role="status">Dieser Ausschnitt liegt außerhalb der gewählten Luftbildabdeckung. Eine andere Luftbildquelle wählen oder OpenStreetMap laden.</p>}
        {referenceFailed && reference === 'aerial' && aerialCoverage && <p role="status">Luftbild nicht erreichbar. Deine Flächen und Wege bleiben erhalten.</p>}
        <DesignCredit plan={plan} />
        <div className="map-editor-toolbar" style={{ marginTop: 10 }}><button className="btn secondary sm" aria-label="Karte vergrößern" onClick={() => zoom(.7)}><Plus size={16} /></button><button className="btn secondary sm" aria-label="Karte verkleinern" onClick={() => zoom(1.4)}><Minus size={16} /></button>{([[-1, 0, 'Nach links'], [1, 0, 'Nach rechts'], [0, -1, 'Nach oben'], [0, 1, 'Nach unten']] as const).map(([x, y, label]) => <button key={label} className="btn ghost sm" onClick={() => pan(x, y)}>{label}</button>)}<button className="btn ghost sm" onClick={() => { setCursor(null); setViewport(fitCamera(plan.boundary, viewGeo)) }}>Ganzes Gelände</button></div>
        <p className="tiny muted">Lila: Gelände · Rot: Wände/Sperren · Türkis: Wege · Gelb gestrichelt: Zugang zum Ort. Kartenunterlagen werden nur online geladen. Eingezeichnete Geometrie bleibt im Festivaldokument.</p>
      </section>
      <aside className="stack" style={{ gap: 14 }}>
    {(advanced || extras || step === 1) && <section className="card map-location-steps">
      <h3 className="admin-h">Weitere Bereiche einzeichnen</h3><p className="small muted">Festivalgelände, Camping und Grünflächen sind zunächst frei begehbar. Auf diesen Flächen braucht es keine einzelnen Wege. Seen und Sperrflächen bleiben gesperrt.</p>
      <div className="map-editor-toolbar">{AREA_PRESETS.map(preset => <button key={preset.name} className="btn secondary sm" disabled={needsFrame || drawing.length > 0 || frameDrawing.length > 0} onClick={() => { setAreaKind(preset.kind); setAreaPreset(preset); changeMode('area') }}>{preset.name} zeichnen</button>)}</div>
      <p className="tiny muted">Zum Schließen auf den ersten Punkt klicken oder Enter drücken. Den Namen kannst du auch später ändern.</p>
    </section>}
    {(advanced || extras || mode === 'area' || drawing.length > 0) && <section className="card map-design-tools"><div className="row" style={{ gap: 12, flexWrap: 'wrap' }}><label className="admin-field"><span>Neue Fläche</span><select aria-label="Neue Fläche" className="field" value={areaKind} disabled={needsFrame || drawing.length > 0 || frameDrawing.length > 0} onChange={e => { setAreaKind(e.target.value as MapArea['kind']); setAreaPreset(null) }}>{AREA_KINDS.map(k => <option value={k} key={k}>{AREA_LABEL[k]}</option>)}</select></label><button className="btn secondary sm" disabled={needsFrame || drawing.length > 0 || frameDrawing.length > 0} onClick={() => { const x = viewport.x + viewport.width / 2, y = viewport.y + viewport.height / 2; createArea([{ x: x - 60, y: y - 40 }, { x: x + 60, y: y - 40 }, { x: x + 60, y: y + 40 }, { x: x - 60, y: y + 40 }]) }}>Rechteck setzen</button></div>
      {(mode === 'area' || drawing.length > 0) && <div className="map-editor-toolbar" style={{ marginTop: 10 }}><span className="small">{drawing.length} Eckpunkte · zum Zeichnen auf die Karte klicken</span><button className="btn primary sm" disabled={drawing.length < 3} onClick={() => createArea(drawing)}>Fläche abschließen</button><button className="btn ghost sm" disabled={!drawing.length} onClick={() => editPoint()}>Letzten Eckpunkt entfernen</button><button className="btn ghost sm" disabled={!drawing.length} onClick={() => { setDrawing([]); setRemoved([]); setCursor(null) }}>Zeichnung verwerfen</button></div>}
    </section>}
    {(advanced || step === 2) && <details className="map-disclosure" open={advanced || undefined}><summary>Stageformen hinzufügen</summary><StageTemplates disabled={needsFrame || drawing.length > 0 || frameDrawing.length > 0 || design.areas.length >= 60} add={template => { const width = Math.min(120, viewport.width * .6), depth = template.id === 'round' ? width : Math.min(80, viewport.height * .4); createArea(templatePoints(template, { x: viewport.x + viewport.width / 2, y: viewport.y + viewport.height / 2 }, width, depth), template) }} />
    </details>}
    {step === 2 && !advanced && <section className="card"><p className="small">Stage hier wählen und mit „Auf Karte platzieren“ an die richtige Stelle setzen oder das Symbol direkt ziehen. Neue Stages legst du unter „Bühnen“ an.</p><div className="map-editor-toolbar">{STAGES.map(s => <button key={s.id} className="btn secondary sm" onClick={() => { changeMode('select'); select('stage-' + s.id) }}>{s.name}</button>)}{!STAGES.length && <span className="small muted">Noch keine Stages vorhanden. Du kannst diesen Schritt später nachholen.</span>}</div></section>}
    {(step === 6 || advanced) && <section className="card"><h3 className="admin-h">Standtyp</h3><div className="map-editor-toolbar">{Object.entries(CAT_LABEL).map(([id, label]) => <button key={id} className={`btn sm ${poiKind === id ? 'primary' : 'secondary'}`} aria-pressed={poiKind === id} onClick={() => { setPoiKind(id as typeof poiKind); changeMode('poi') }}>{label}</button>)}</div></section>}
        {(advanced || extras) && <section className="card"><h3 className="admin-h">Gestaltung und Ebenen</h3><label className="admin-field"><span>Hintergrundfarbe</span><input className="field" type="color" value={design.background} onChange={e => changePlan(p => ({ ...p, design: { ...(p.design ?? emptyDesign()), background: e.target.value } }), false)} /></label><div className="map-area-list">{[...design.areas].reverse().map(a => <button key={a.id} className="list-item" aria-pressed={selectedArea?.id === a.id} onClick={() => { changeMode('select'); select('area:' + a.id) }}><span className="area-swatch" style={{ background: a.color }} /><span className="grow">{a.name || 'Unbenannte Fläche'}</span><span className="tiny muted">{a.blocked ? 'Gesperrt' : AREA_LABEL[a.kind]}</span></button>)}</div><p className="tiny muted">Obere Einträge liegen vorn. Zeichenhilfen und Luftbilder werden nicht in die gestaltete Besucherkarte übernommen.</p></section>}
        {selectedArea && <AreaInspector area={selectedArea} patch={patchArea} metersPerUnit={plan.geo ? plan.geo.widthMeters / MAP_W : null} keepRatio={keepRatio} setKeepRatio={setKeepRatio} transform={(width, depth, rotation) => { const next = transformArea(selectedArea, width, depth, rotation); if (!next) return flash('err', 'Größe oder Drehung passt nicht in den Kartenausschnitt. Fläche verkleinern oder zur Mitte verschieben.'); patchArea(next) }} index={design.areas.indexOf(selectedArea)} count={design.areas.length} selectLabel={() => select('label:' + selectedArea.id)} remove={() => { changePlan(p => ({ ...p, design: { ...design, areas: design.areas.filter(a => a.id !== selectedArea.id) } })); select(null) }} duplicate={() => { if (design.areas.length >= 60) return flash('err', 'Höchstens 60 Flächen pro Karte'); const id = nextId('area', design.areas.map(a => a.id)); changePlan(p => ({ ...p, design: { ...design, areas: [...design.areas, { ...structuredClone(selectedArea), id, name: (selectedArea.name + ' Kopie').slice(0, 60) }] } })); select('area:' + id) }} reorder={delta => { const areas = [...design.areas], i = areas.indexOf(selectedArea); [areas[i], areas[i + delta]] = [areas[i + delta], areas[i]]; changePlan(p => ({ ...p, design: { ...design, areas } }), false) }} />}

        {advanced && <section className="card"><h3 className="admin-h">Festivalposition · manuelle Anpassung</h3><p className="small muted">Koordinaten des Geländemittelpunkts festlegen. Der Kartenausschnitt bestimmt den Maßstab. Bestehende Punkte danach auf der echten Karte prüfen.</p>
          <label className="admin-field"><span>Koordinaten oder Kartenlink</span><input className="field" value={coordinateInput} placeholder="50.1234, 14.5678" onChange={e => setCoordinateInput(e.target.value)} /></label>
          <button className="btn ghost sm" onClick={() => { const m = coordinateInput.match(/(?:@|map=\d+\/)?(-?\d+(?:\.\d+)?)\s*[,/]\s*(-?\d+(?:\.\d+)?)/); if (!m) return flash('err', 'Bitte Koordinaten oder einen vollständigen Link mit Koordinaten einfügen'); setGeoInput(g => ({ ...g, lat: m[1], lng: m[2] })); setCoordinateInput('') }}>Koordinaten auslesen</button>
          <div className="admin-row"><label className="admin-field"><span>Breitengrad</span><input className="field" inputMode="decimal" value={geoInput.lat} onChange={e => setGeoInput({ ...geoInput, lat: e.target.value })} /></label><label className="admin-field"><span>Längengrad</span><input className="field" inputMode="decimal" value={geoInput.lng} onChange={e => setGeoInput({ ...geoInput, lng: e.target.value })} /></label></div>
          <label className="admin-field"><span>Breite des Kartenausschnitts (m)</span><input className="field" type="number" min="100" max="10000" value={geoInput.width} onChange={e => setGeoInput({ ...geoInput, width: e.target.value })} /></label><button className="btn secondary" disabled={drawing.length > 0 || frameDrawing.length > 0} onClick={applyGeo}>Standort übernehmen</button>
        </section>}
        <section className="card"><h3 className="admin-h">{selectedPoi ? selectedPoi.name : selectedNode ? nodeLabel(selectedNode.id) : 'Auswahl'}</h3>
          {selectedPoi && <>
            {selectedPoi.cat !== 'stage' && <><label className="admin-field"><span>Name</span><input className="field" maxLength={40} value={selectedPoi.name} onChange={e => patchPoi(selectedPoi.id, { name: e.target.value })} /></label><label className="admin-field"><span>Kategorie</span><select aria-label="Kategorie" className="field" value={selectedPoi.cat} onChange={e => patchPoi(selectedPoi.id, { cat: e.target.value as PoiCat })}>{Object.entries(CAT_LABEL).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label><label className="admin-field"><span>Beschreibung</span><input className="field" maxLength={80} value={selectedPoi.detail} onChange={e => patchPoi(selectedPoi.id, { detail: e.target.value })} /></label><label className="admin-field"><span>Status</span><select aria-label="Status" className="field" value={selectedPoi.status ?? ''} onChange={e => patchPoi(selectedPoi.id, { status: (e.target.value || undefined) as Poi['status'] })}><option value="">Ohne</option><option value="open">Offen</option><option value="busy">Voll</option><option value="closed">Geschlossen</option></select></label><label className="row small"><input type="checkbox" checked={!!selectedPoi.important} onChange={e => patchPoi(selectedPoi.id, { important: e.target.checked })} /> Auch in der Übersicht zeigen</label></>}
            <div className="admin-row"><label className="admin-field"><span>Symbol</span><select aria-label="Symbol" className="field" value={plan.styles[selectedPoi.id]?.icon ?? 'default'} onChange={e => changePlan(p => ({ ...p, styles: { ...p.styles, [selectedPoi.id]: { color: p.styles[selectedPoi.id]?.color ?? '#a78bfa', icon: e.target.value as PoiIcon } } }), false)}>{POI_ICONS.map(id => <option key={id} value={id}>{ICON_LABEL[id]}</option>)}</select></label><label className="admin-field"><span>Farbe</span><input className="field" type="color" value={plan.styles[selectedPoi.id]?.color ?? '#a78bfa'} onChange={e => changePlan(p => ({ ...p, styles: { ...p.styles, [selectedPoi.id]: { icon: p.styles[selectedPoi.id]?.icon ?? 'default', color: e.target.value } } }), false)} /></label></div>
            <label className="admin-field"><span>Zugang über Wegpunkt</span><select aria-label="Zugang über Wegpunkt" className="field" value={plan.access.find(a => a.poi === selectedPoi.id)?.node ?? ''} onChange={e => { const node = e.target.value; changePlan(p => ({ ...p, access: [...p.access.filter(a => a.poi !== selectedPoi.id), ...(node ? [{ poi: selectedPoi.id, node }] : [])] })) }}><option value="">Noch nicht verbunden</option>{plan.nodes.map(n => <option key={n.id} value={n.id}>{nodeLabel(n.id)}</option>)}</select></label><p className="tiny muted">Der gelbe Zugang muss ebenfalls frei begehbar sein. Im Weg-Werkzeug verbindet ein Klick auf den Ort seinen Zugang. Durchgänge nahe der gezeichneten Linie rasten ein.</p>
            {selectedPoi.cat !== 'stage' && <button className="btn ghost sm" onClick={() => { update(d => ({ ...d, pois: d.pois.filter(p => p.id !== selectedPoi.id), plan: { ...d.plan, access: d.plan.access.filter(a => a.poi !== selectedPoi.id), styles: Object.fromEntries(Object.entries(d.plan.styles).filter(([id]) => id !== selectedPoi.id)) } })); select(null) }}><Trash2 size={16} /> Ort löschen</button>}
          </>}
          {selectedNode && <><p className="small muted">Verbindungen dieses Wegpunkts:</p>{plan.edges.map((edge, i) => [edge.from, edge.to].includes(selectedNode.id) ? <div className="map-edge-row" key={i}><span>{edge.from} ↔ {edge.to}</span><button className="btn ghost sm" aria-label={`${edge.from} nach ${edge.to}: ${edge.blocked ? 'Weg öffnen' : 'Weg sperren'}`} onClick={() => changePlan(p => ({ ...p, edges: p.edges.map((e, j) => i === j ? { ...e, blocked: !e.blocked } : e) }))}>{edge.blocked ? 'Öffnen' : 'Sperren'}</button><button className="btn ghost sm" aria-label={`${edge.from} nach ${edge.to}: Verbindung löschen`} onClick={() => changePlan(p => ({ ...p, edges: p.edges.filter((_, j) => i !== j) }))}><Trash2 size={14} /></button></div> : null)}<button className="btn ghost sm" onClick={() => { changePlan(p => ({ ...p, nodes: p.nodes.filter(n => n.id !== selectedNode.id), edges: p.edges.filter(e => e.from !== selectedNode.id && e.to !== selectedNode.id), access: p.access.filter(a => a.node !== selectedNode.id) })); select(null); setLastNode(null) }}>Wegpunkt löschen</button></>}
          {selected?.startsWith('vertex:') && selectedArea && <div className="map-editor-toolbar"><button className="btn ghost sm" disabled={selectedArea.points.length <= 3} onClick={() => { const i = Number(selected.split(':')[2]); patchArea({ points: selectedArea.points.filter((_, n) => n !== i) }); select('area:' + selectedArea.id) }}>Flächenecke entfernen</button><button className="btn secondary sm" disabled={selectedArea.points.length >= 60} onClick={() => { const i = Number(selected.split(':')[2]), a = selectedArea.points[i], b = selectedArea.points[(i + 1) % selectedArea.points.length], points = [...selectedArea.points]; points.splice(i + 1, 0, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }); patchArea({ points }); select(`vertex:${selectedArea.id}:${i + 1}`) }}>Ecke danach einfügen</button></div>}
          {selected?.startsWith('boundary:') && <button className="btn ghost sm" onClick={() => { changePlan(p => ({ ...p, boundary: p.boundary.filter((_, i) => i !== Number(selected.slice(9))) })); select(null) }}>Geländeecke entfernen</button>}
          {selected?.startsWith('wall:') && <button className="btn ghost sm" onClick={() => { const index = Number(selected.split(':')[1]); changePlan(p => ({ ...p, barriers: p.barriers.filter((_, i) => i !== index) })); select(null); setActiveWall(null) }}>Wand / Sperre entfernen</button>}
          {!selected && <p className="small muted">Ort, Ecke oder Wegpunkt auf der Karte auswählen. Name und Farbe der Bühnen stehen zusätzlich unter „Bühnen“.</p>}
          {selected && position(selected) && <div className="admin-row">{(['x', 'y'] as const).map(axis => <label className="admin-field" key={axis}><span>Position {axis.toUpperCase()}</span><input className="field" type="number" min="0" max={axis === 'x' ? MAP_W : MAP_H} value={position(selected)![axis]} onChange={e => move(selected, { ...position(selected)!, [axis]: clamp(Number(e.target.value), axis === 'x' ? MAP_W : MAP_H) })} /></label>)}</div>}
        </section>
        {(advanced || [2, 6, 7].includes(step)) && <section className="card"><h3 className="admin-h">Orte und Stände ({points.length})</h3><label className="admin-field"><span>Ort suchen</span><input className="field" value={filter} onChange={e => setFilter(e.target.value)} /></label><div className="map-place-list">{points.filter(p => p.name.toLowerCase().includes(filter.toLowerCase())).map(p => { const I = poiIcon(p, plan); return <button key={p.id} className="list-item" onClick={() => { if (mode === 'test') chooseEndpoint(p.id); else { changeMode('select'); select(p.id) } }}><I size={18} /><span className="grow">{p.name}</span><span className="tiny muted">{inFreeArea(p, plan) ? 'Freifläche' : plan.access.some(a => a.poi === p.id) ? 'Verbunden' : 'Ohne Zugang'}</span></button> })}</div><button className="btn secondary sm" onClick={() => addPoi({ x: MAP_W / 2, y: MAP_H / 2 })}><Plus size={16} /> Punkt in der Mitte setzen</button></section>}
      </aside>
    </div>
    {(advanced || step === 7) && <section className="card"><h3 className="admin-h">Wege prüfen und freigeben</h3><div className="admin-row">{([['Startort', from, setFrom], ['Zielort', to, setTo]] as const).map(([label, value, set]) => <label className="admin-field" key={label}><span>{label}</span><select aria-label={label} className="field" value={value} onChange={e => set(e.target.value)}><option value="">Ort auswählen</option>{points.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>)}</div>
      {from && to && <p role="status">{preview ? `Testweg: ${preview.meters} m · ungefähr ${preview.minutes} Min.` : 'Kein durchgängiger geprüfter Weg zwischen diesen Orten.'}</p>}
      {issues.length > 0 && <div className="map-review-issues"><strong>Vor einer Wegefreigabe offen:</strong><ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul><p className="small">Du kannst die Karte als Entwurf speichern und später weiterbearbeiten.</p></div>}
      <label className="row small" style={{ gap: 10, margin: '14px 0' }}><input type="checkbox" checked={plan.verified} disabled={issues.length > 0 && !plan.verified} onChange={e => changePlan(p => ({ ...p, verified: e.target.checked }), false)} /> Gelände, Zugänge und offene Wege vor Ort oder anhand eines freigegebenen Plans geprüft.</label>
      <p className="small muted">Die Kartenunterlage kennt nicht alle Zäune, Hallenwände oder temporären Sperren. Prüfe jede eingezeichnete Verbindung. Änderungen am Gelände oder den Wegen setzen die Freigabe zurück.</p>
    </section>}
    <section className="card map-savebar">
      <label className="row small"><input type="checkbox" checked={advanced} onChange={e => setAdvanced(e.target.checked)} /> Alle Einstellungen anzeigen</label>
      {advanced && <button className="btn ghost sm" aria-pressed={mode === 'boundary'} onClick={() => changeMode('boundary')}>Gelände umranden</button>}
      {geoPending && <p role="status" className="small">Die geänderten Koordinaten zuerst mit „Standort übernehmen“ anwenden.</p>}
      <button className="btn primary" disabled={!dirty || busy || conflict || draft.state === 'conflict' || unfinished || design.areas.some(a => !a.name.trim() || polygonInvalid(a.points)) || geoPending || !!coordinateInput || data.pois.some(p => !p.name.trim()) || (plan.verified && !!issues.length)} onClick={save}>{busy ? 'Speichere …' : dirty ? 'Karte speichern' : 'Gespeichert'}</button>
    </section>
    {previewOpen && <DesignPreview plan={plan} pois={points} onClose={() => setPreviewOpen(false)} />}
    </div>
  </>
}
