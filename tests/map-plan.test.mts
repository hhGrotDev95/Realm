import assert from 'node:assert/strict'
import { drawNetwork, firstObstruction, nearbyPlace } from '../src/admin/mapNetwork.ts'
import { alignPosition, moveFootprint } from '../src/admin/mapPlacement.ts'
import { freeSegment } from '../src/map/freeRouting.ts'
import type { MapArea } from '../src/map/plan.ts'
import { emptyPlan, parseMapPlan, mapIssues, walkingRoute, inside, segmentInside, fromGeo, toGeo, mercator, mergeMapSources, designSources } from '../src/map/plan.ts'
const pois = [{ id: 'a', x: 100, y: 200 }, { id: 'b', x: 900, y: 200 }]
const plan = emptyPlan()
plan.geo = { lat: 50.1, lng: 14.4, widthMeters: 1000 }
plan.boundary = [{ x: 0, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 940 }, { x: 0, y: 940 }]
plan.barriers = [[{ x: 500, y: 0 }, { x: 500, y: 600 }]]
plan.nodes = [{ id: 'n1', x: 100, y: 200 }, { id: 'n2', x: 100, y: 700 }, { id: 'n3', x: 900, y: 700 }, { id: 'n4', x: 900, y: 200 }]
plan.edges = [{ from: 'n1', to: 'n2', blocked: false }, { from: 'n2', to: 'n3', blocked: false }, { from: 'n3', to: 'n4', blocked: false }]
plan.access = [{ poi: 'a', node: 'n1' }, { poi: 'b', node: 'n4' }]
plan.verified = true
assert.deepEqual(parseMapPlan(plan), plan)
assert.deepEqual(mapIssues(plan, pois), [])
assert.equal(walkingRoute(plan, pois, 'a', 'b')?.meters, 1800)
assert.equal(walkingRoute(plan, pois, 'b', 'a')?.meters, 1800)
assert.equal(walkingRoute(plan, pois, 'a', 'a')?.meters, 0)
assert.equal(walkingRoute({ ...plan, verified: false }, pois, 'a', 'b'), null)
assert.equal(walkingRoute(null, pois, 'a', 'b'), null)
assert.equal(walkingRoute(plan, pois, 'unknown', 'b'), null)
assert.equal(walkingRoute(plan, [{ ...pois[0], status: 'closed' }, pois[1]], 'a', 'b'), null)
const blocked = structuredClone(plan); blocked.edges[1].blocked = true
assert.equal(walkingRoute(blocked, pois, 'a', 'b'), null)
const shortcut = structuredClone(plan); shortcut.edges.push({ from: 'n1', to: 'n4', blocked: false })
assert.match(mapIssues(shortcut, pois).join(' '), /Wand/)
assert.equal(walkingRoute(shortcut, pois, 'a', 'b'), null)
const unsafeAccess = structuredClone(plan); unsafeAccess.access[0].node = 'n4'
assert.match(mapIssues(unsafeAccess, pois).join(' '), /Zugang/)
assert.equal(walkingRoute(unsafeAccess, pois, 'a', 'b'), null)
assert.equal(walkingRoute(plan, [pois[0]], 'a', 'b'), null)
const concave = [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 600 }, { x: 600, y: 600 }, { x: 600, y: 0 }, { x: 1000, y: 0 }, { x: 1000, y: 900 }, { x: 0, y: 900 }]
assert.equal(inside({ x: 200, y: 200 }, concave), true)
assert.equal(segmentInside({ x: 200, y: 200 }, { x: 800, y: 200 }, concave), false)
assert.equal(segmentInside({ x: 200, y: 800 }, { x: 800, y: 800 }, concave), true)
const crossing = structuredClone(plan); crossing.boundary = [{ x: 0, y: 0 }, { x: 900, y: 900 }, { x: 0, y: 900 }, { x: 900, y: 0 }]
assert.match(mapIssues(crossing, pois).join(' '), /überschneidet/)
for (const value of [{ ...plan, version: 2 }, { ...plan, nodes: [{ id: '__proto__', x: 1, y: 1 }] }, { ...plan, geo: { lat: NaN, lng: 14, widthMeters: 1000 } }, { ...plan, nodes: Array(201).fill(plan.nodes[0]) }, { ...plan, edges: [{ from: 'n1', to: 'missing', blocked: false }] }, { ...plan, styles: { a: { icon: 'script', color: '#ffffff' } } }]) assert.throws(() => parseMapPlan(value))
for (const point of [{ x: 0, y: 0 }, { x: 500, y: 470 }, { x: 1000, y: 940 }]) { const geo = toGeo(point, plan.geo); const back = fromGeo(geo.lat, geo.lng, plan.geo); assert.ok(Math.abs(back.x - point.x) < 1e-6 && Math.abs(back.y - point.y) < 1e-6) }
console.log('✓ Map plan: bounded schema, wall detour, blocked/disconnected routes, explicit access, concave boundary and geographic round trips')

// Tile origins align with standard slippy-map coordinates; off-canvas regions load nothing.
const { visibleTiles, FULL_MAP } = await import('../src/map/tiles.ts')
for (const lat of [-80, -45, 0, 50.1, 80]) {
  const geo = { lat, lng: 14.4, widthMeters: 1000 }, tiles = visibleTiles(geo, FULL_MAP, 1)
  assert.ok(tiles.length > 0 && tiles.length < 50)
  const centerTile = tiles.find(t => t.x <= 500 && t.y <= 470 && t.x + t.size > 500 && t.y + t.size > 470)!
  const [z, x, y] = centerTile.key.split('/').map(Number), n = 2 ** z, rad = lat * Math.PI / 180
  assert.equal(x, Math.floor((geo.lng + 180) / 360 * n))
  assert.equal(y, Math.floor((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2 * n))
  for (const p of [{ x: 1, y: 1 }, { x: 999, y: 939 }, { x: 500, y: 470 }]) assert.ok(tiles.some(t => p.x >= t.x && p.x <= t.x + t.size && p.y >= t.y && p.y <= t.y + t.size))
}
assert.deepEqual(visibleTiles(plan.geo, { x: 1100, y: 0, width: 100, height: 100 }, 2), [])
console.log('✓ Visible OSM tiles: geographic alignment, viewport coverage and off-canvas exclusion')

// Editable vector areas remain optional for legacy plans; blocked areas are routing obstacles.
const designPlan = structuredClone(plan)
designPlan.design = { background: '#171b23', source: 'cuzk', areas: [{ id: 'hall', name: 'Hall', kind: 'building', points: [{ x: 400, y: 650 }, { x: 600, y: 650 }, { x: 600, y: 750 }, { x: 400, y: 750 }], color: '#334155', height: 12, blocked: true, label: { x: 500, y: 700 }, labelSize: 24, labelAngle: -30 }] }
assert.deepEqual(parseMapPlan(designPlan), designPlan)
assert.equal(walkingRoute(designPlan, pois, 'a', 'b'), null, 'route cannot cross a blocked building footprint')
designPlan.design.areas[0].blocked = false
assert.equal(walkingRoute(designPlan, pois, 'a', 'b')?.meters, 1800, 'decorative areas do not block paths')
for (const patch of [{ height: Infinity }, { height: 61 }, { labelSize: 0 }, { color: 'url(javascript:bad)' }, { name: '' }, { points: [{ x: 1, y: 1 }, { x: 3, y: 3 }, { x: 1, y: 3 }, { x: 3, y: 1 }] }]) {
  const invalid = structuredClone(designPlan); Object.assign(invalid.design!.areas[0], patch); assert.throws(() => parseMapPlan(invalid))
}
assert.equal(Object.hasOwn(parseMapPlan(plan), 'design'), false, 'old plans keep their shape')
const { orthophotoUrl, aerialProviderAt, withinAerialCoverage } = await import('../src/map/reference.ts')
const orthophoto = new URL(orthophotoUrl(plan.geo!))
assert.equal(orthophoto.hostname, 'ags.cuzk.gov.cz')
assert.equal(orthophoto.searchParams.get('SRS'), 'EPSG:3857')
const [west, south, east, north] = orthophoto.searchParams.get('BBOX')!.split(',').map(Number)
assert.ok(west < east && south < north)
assert.ok(Math.abs((north - south) / (east - west) - .94) < 1e-8, 'north-up image matches the map aspect ratio')
console.log('✓ Vector design schema, building obstacles, legacy plans and orthophoto alignment')

const thuringia = { lat: 50.4464, lng: 10.7353, widthMeters: 2000 }
assert.equal(aerialProviderAt(thuringia), 'tlbg')
assert.equal(aerialProviderAt(plan.geo!), 'cuzk')
assert.equal(aerialProviderAt({ lat: 52.52, lng: 13.405 }), null, 'Thüringen does not imply all Germany')
assert.equal(withinAerialCoverage('cuzk', thuringia), false)
for (const viewport of [FULL_MAP, { x: -300, y: 170, width: 400, height: 376 }, { x: 900, y: -700, width: 4000, height: 3760 }]) {
  const url = new URL(orthophotoUrl(thuringia, viewport, 'tlbg'))
  assert.equal(url.hostname, 'www.geoproxy.geoportal-th.de')
  assert.equal(url.pathname, '/geoproxy/services/DOP20')
  assert.equal(url.searchParams.get('LAYERS'), 'th_dop', 'true-colour 20cm product, not infrared or DOP200')
  assert.equal(url.searchParams.get('VERSION'), '1.1.1')
  assert.equal(url.searchParams.get('SRS'), 'EPSG:3857')
  const bounds = url.searchParams.get('BBOX')!.split(',').map(Number)
  // Recover geographic positions at image corners and interior pixels after pan/zoom.
  for (const [u, v] of [[0, 0], [.23, .71], [1, 1]]) {
    const world = toGeo({ x: viewport.x + u * viewport.width, y: viewport.y + v * viewport.height }, thuringia)
    const projected = mercator(world.lat, world.lng)
    assert.ok(Math.abs(projected.x - (bounds[0] + u * (bounds[2] - bounds[0]))) < 1e-6)
    assert.ok(Math.abs(projected.y - (bounds[3] - v * (bounds[3] - bounds[1]))) < 1e-6)
  }
}
for (const source of ['own', 'cuzk', 'tlbg', 'cuzk-tlbg'] as const) assert.equal(parseMapPlan({ ...designPlan, design: { ...designPlan.design, source } }).design?.source, source)
assert.throws(() => parseMapPlan({ ...designPlan, design: { ...designPlan.design, source: 'unknown' } }))
assert.equal(mergeMapSources('own', 'tlbg', 'own'), 'tlbg')
assert.equal(mergeMapSources('cuzk', 'tlbg'), 'cuzk-tlbg')
assert.deepEqual(designSources(mergeMapSources('tlbg', 'cuzk-tlbg', 'own')), ['cuzk', 'tlbg'])
console.log('✓ Thüringen provider, source persistence and geographic image alignment after pan/zoom')

const { STAGE_TEMPLATES, templatePoints, templateLabel, areaFrame, transformArea, resizeHandle, resizeFromHandle } = await import('../src/map/shapes.ts')
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`)
for (const template of STAGE_TEMPLATES) {
  const area = { ...designPlan.design!.areas[0], points: templatePoints(template, { x: 500, y: 450 }, 120, 80), label: { x: 500, y: 450 }, labelAngle: 0 }
  assert.doesNotThrow(() => parseMapPlan({ ...designPlan, design: { ...designPlan.design, areas: [area] } }), template.name)
  assert.ok(inside(templateLabel(template, { x: 500, y: 450 }, 80), area.points), 'default stage label is inside its footprint')
  for (const rotation of [-180, -90, -35, 0, 45, 90, 180]) {
    const changed = transformArea(area, 60, 30, rotation)!
    assert.ok(changed, template.name)
    const frame = areaFrame(changed); close(frame.width, 60); close(frame.depth, 30); close(frame.center.x, 500); close(frame.center.y, 450)
    const restored = transformArea(changed, 120, 80, 0)!
    restored.points.forEach((p, i) => { close(p.x, area.points[i].x); close(p.y, area.points[i].y) })
    assert.doesNotThrow(() => parseMapPlan({ ...designPlan, design: { ...designPlan.design, areas: [changed] } }))
  }
  assert.equal(transformArea(area, 2000, 2000, 0), null, 'oversize rejected instead of distorting/clipping the footprint')
  assert.equal(transformArea(area, NaN, 30, 0), null)
  const handle = resizeHandle(area), resized = resizeFromHandle(area, { x: handle.x + 30, y: handle.y + 20 }, true)!
  close(areaFrame(resized).width / areaFrame(resized).depth, 1.5)
  const invalid = { ...area, rotation: 181 }
  assert.throws(() => parseMapPlan({ ...designPlan, design: { ...designPlan.design, areas: [invalid] } }))
}
console.log('✓ Stage templates, rotated dimension round trips, proportional resizing and bounds')

const { readCoordinates, limitCamera, zoomCamera, cameraAt, frameWorkspace } = await import('../src/map/workspace.ts')
assert.deepEqual(readCoordinates('50.55, 13.65'), { lat: 50.55, lng: 13.65 })
assert.deepEqual(readCoordinates('https://www.google.com/maps/@50.55,13.65,16z'), { lat: 50.55, lng: 13.65 })
assert.deepEqual(readCoordinates('https://www.openstreetmap.org/#map=16/50.55/13.65'), { lat: 50.55, lng: 13.65 })
assert.throws(() => readCoordinates('https://maps.app.goo.gl/short'))
assert.throws(() => readCoordinates('90, 0'))
const cameraGeo = { lat: 50.55, lng: 13.65, widthMeters: 2000 }
const focal = { x: .2, y: .7 }, camera = { x: -300, y: -200, width: 2000, height: 1880 }
const zoomed = zoomCamera(camera, .5, focal, cameraGeo)
close(zoomed.x + zoomed.width * focal.x, camera.x + camera.width * focal.x)
close(zoomed.y + zoomed.height * focal.y, camera.y + camera.height * focal.y)
assert.ok(limitCamera(camera, cameraGeo).x < 0, 'geographic camera can pan outside document')
const farCamera = cameraAt(48.2, 16.4, cameraGeo)
const farCenter = toGeo({ x: farCamera.x + farCamera.width / 2, y: farCamera.y + farCamera.height / 2 }, cameraGeo)
close(farCenter.lat, 48.2); close(farCenter.lng, 16.4)
for (const width of [10, 1000, 100000, 1e12]) {
  const view = limitCamera({ x: -width / 2, y: -width / 2, width, height: width * .94 }, cameraGeo)
  const tiles = visibleTiles(cameraGeo, view, 800 / view.width, false)
  assert.ok(tiles.length > 0 && tiles.length <= 64, 'world/close zoom uses a bounded tile set')
}
assert.ok(visibleTiles(cameraGeo, { x: 1200, y: 1200, width: 500, height: 470 }, 1.6, false).length > 0, 'admin renders beyond old document')
const oldLayout = { plan: structuredClone(designPlan), stages: { main: { x: 300, y: 200 } }, pois: [{ id: 'keep', x: 900, y: 700, name: 'Keep' }], siteMap: null }
const oldSnapshot = JSON.stringify(oldLayout)
const corners = [{ x: -100, y: -200 }, { x: 1200, y: -180 }, { x: 1250, y: 1000 }, { x: -150, y: 1050 }]
const reframed = frameWorkspace(oldLayout, corners, oldLayout.plan.geo!)
const sameLocation = (before: { x: number; y: number }, after: { x: number; y: number }) => {
  const a = toGeo(before, oldLayout.plan.geo!), b = toGeo(after, reframed.plan.geo!)
  close(a.lat, b.lat); close(a.lng, b.lng)
}
sameLocation(oldLayout.stages.main, reframed.stages.main)
sameLocation(oldLayout.pois[0], reframed.pois[0])
oldLayout.plan.nodes.forEach((p, i) => sameLocation(p, reframed.plan.nodes[i]))
oldLayout.plan.barriers.forEach((w, j) => w.forEach((p, i) => sameLocation(p, reframed.plan.barriers[j][i])))
oldLayout.plan.design!.areas[0].points.forEach((p, i) => sameLocation(p, reframed.plan.design!.areas[0].points[i]))
sameLocation(oldLayout.plan.design!.areas[0].label, reframed.plan.design!.areas[0].label)
corners.forEach((p, i) => sameLocation(p, reframed.plan.boundary[i]))
assert.equal(reframed.plan.verified, false)
assert.equal(reframed.pois[0].name, 'Keep')
assert.deepEqual(reframed.plan.edges, oldLayout.plan.edges)
assert.deepEqual(reframed.plan.access, oldLayout.plan.access)
assert.equal(JSON.stringify(oldLayout), oldSnapshot, 'reframing never mutates the source')
assert.throws(() => frameWorkspace({ ...oldLayout, siteMap: 'data:image/png;base64,test' }, corners, oldLayout.plan.geo!), /Bildplan/)
assert.throws(() => frameWorkspace(oldLayout, [corners[0], corners[2], corners[1], corners[3]], oldLayout.plan.geo!), /Vier Eckpunkte/)
assert.throws(() => frameWorkspace(oldLayout, corners.map(p => ({ x: p.x * 100, y: p.y * 100 })), oldLayout.plan.geo!), /10 km/)
const firstFrame = frameWorkspace({ ...oldLayout, plan: { ...oldLayout.plan, geo: null } }, corners, cameraGeo)
assert.deepEqual(firstFrame.stages, oldLayout.stages, 'initial georeferencing retains legacy normalized layout')
assert.deepEqual(firstFrame.pois, oldLayout.pois)
console.log('✓ Free/focal camera, bounded world tiles, four-corner frame and geographic object preservation')

// Guided editor connections survive a normal version-1 save/reload.
const network = { ...emptyPlan(), geo: plan.geo, boundary: plan.boundary }
const gate = drawNetwork(network, { x: 500, y: 200 }, 15, { passage: true })
const startPath = drawNetwork(gate.plan, pois[0], 15, { poi: 'a' })
const endPath = drawNetwork(startPath.plan, pois[1], 15, { from: startPath.node, poi: 'b' })
assert.deepEqual(endPath.trace.map(p => p.x), [100, 500, 900], 'the preview follows the actual passage chain')
assert.equal(nearbyPlace(pois, { x: 889, y: 200 }, 12)?.id, 'b')
assert.equal(nearbyPlace(pois, { x: 889, y: 200 }, 10), undefined)
assert.equal(nearbyPlace(pois, { x: 500, y: 200 }, 400)?.id, 'a', 'tie keeps the first visible pin')
assert.match(startPath.node, /^w\d+$/, 'POI metadata cannot override a new network node identity')
assert.deepEqual(Object.keys(endPath.plan.nodes.find(n => n.id === startPath.node)!).sort(), ['id', 'x', 'y'])
assert.deepEqual(endPath.plan.edges.map(e => [e.from, e.to]), [[startPath.node, gate.node], [gate.node, endPath.node]], 'line snaps through the passage')
assert.equal(walkingRoute({ ...parseMapPlan(endPath.plan), verified: true }, pois, 'a', 'b')?.meters, 800)
const split = drawNetwork(endPath.plan, { x: 300, y: 205 }, 15, { passage: true })
assert.equal(split.plan.nodes.find(n => n.id === split.node)?.y, 200, 'a new passage splits the nearby existing path')
assert.equal(split.plan.edges.length, 3)
const closedPath = structuredClone(startPath.plan)
closedPath.barriers = [[{ x: 400, y: 0 }, { x: 400, y: 940 }]]
const beforeRejected = JSON.stringify(closedPath)
const hit = firstObstruction(pois[0], pois[1], closedPath)
assert.ok(Math.abs(hit.x - 400) < .05 && hit.y === 200, 'mark the fence, not the midpoint of the entire blocked path')
const hitBack = firstObstruction(pois[1], pois[0], closedPath)
assert.ok(Math.abs(hitBack.x - 400) < .05, 'locate a fence in either direction')
assert.throws(() => drawNetwork(closedPath, pois[1], 15, { from: startPath.node, poi: 'b' }), /Sperre/)
assert.equal(JSON.stringify(closedPath), beforeRejected, 'rejected path leaves no partial writes')
assert.throws(() => drawNetwork(network, { x: -1, y: 200 }, 15, { passage: true }), /innerhalb/)
console.log('✓ Passage snapping, existing-path junctions, automatic stage access, round trips and atomic rejection')

const meadow = (id: string, points: { x: number; y: number }[]): MapArea => ({ id, name: id, kind: 'camping', points, walkable: true, blocked: false, height: 0, color: '#84cc16', label: points[0], labelSize: 20, labelAngle: 0 })
const rectangle = (x1: number, y1: number, x2: number, y2: number) => [{ x: x1, y: y1 }, { x: x2, y: y1 }, { x: x2, y: y2 }, { x: x1, y: y2 }]
const free = { ...network, verified: true, design: { background: '#171b23', source: 'own' as const, areas: [meadow('meadow', rectangle(0, 0, 1000, 940))] } }
const plot = meadow('plot', rectangle(210, 250, 380, 420))
plot.label = { x: 331, y: 300 }
const moved = moveFootprint(plot, { x: 998, y: 5 })
assert.deepEqual(moved.points, rectangle(830, 0, 1000, 170))
assert.deepEqual(moved.label, { x: 951, y: 50 })
assert.deepEqual(plot.points, rectangle(210, 250, 380, 420))
assert.deepEqual(alignPosition({ x: 212, y: 423 }, plot.points, 2), { point: { x: 210, y: 423 }, guides: { x: 210 } })
console.log('✓ Editor placement, independent guides, clamped footprints and fence markers')
assert.deepEqual(mapIssues(free, pois), [])
assert.equal(walkingRoute(parseMapPlan(free), pois, 'a', 'b')?.meters, 800, 'open meadow needs no invented paths or access links')
assert.equal(walkingRoute({ ...free, verified: false }, pois, 'a', 'b'), null, 'free areas still require review')
const legacyFree = structuredClone(free); delete legacyFree.design.areas[0].walkable
assert.equal(walkingRoute(legacyFree, pois, 'a', 'b'), null, 'old decorative camping areas never become routable implicitly')
const fenced = structuredClone(free); fenced.barriers = [[{ x: 500, y: 0 }, { x: 500, y: 600 }]]
const detour = walkingRoute(fenced, pois, 'a', 'b')
assert.ok(detour && detour.meters > 1100, 'route goes around the fence end')
assert.ok(detour.points.slice(1).every((p, i) => freeSegment(detour.points[i], p, fenced)))
fenced.barriers[0][1].y = 940
assert.equal(walkingRoute(fenced, pois, 'a', 'b'), null, 'closed fence cannot be crossed')
fenced.nodes = [{ id: 'gate1', x: 500, y: 200 }]
assert.equal(walkingRoute(fenced, pois, 'a', 'b'), null, 'a passage marker alone does not punch a hole in a fence')
fenced.barriers = [[{ x: 500, y: 0 }, { x: 500, y: 150 }], [{ x: 500, y: 250 }, { x: 500, y: 940 }]]
assert.equal(walkingRoute(fenced, pois, 'a', 'b')?.meters, 800, 'route passes through an actual open gate')
const mixed = structuredClone(free)
mixed.design.areas = [meadow('west', rectangle(0, 0, 300, 940)), meadow('east', rectangle(700, 0, 1000, 940))]
assert.equal(walkingRoute(mixed, pois, 'a', 'b'), null, 'no shortcut over unmarked ground between two meadows')
mixed.nodes = [{ id: 'gate1', x: 300, y: 700 }, { id: 'gate2', x: 700, y: 700 }]
mixed.edges = [{ from: 'gate1', to: 'gate2', blocked: false }]
const combined = walkingRoute(mixed, pois, 'a', 'b')
assert.ok(combined && combined.points.some(p => p.x === 300 && p.y === 700) && combined.points.some(p => p.x === 700 && p.y === 700), 'meadow → road → entrance → meadow')
mixed.edges[0].blocked = true
assert.equal(walkingRoute(mixed, pois, 'a', 'b'), null)
const lake = structuredClone(free); lake.design.areas.push({ ...meadow('lake', rectangle(400, 100, 600, 300)), kind: 'water', walkable: false, blocked: true })
const aroundLake = walkingRoute(lake, pois, 'a', 'b')
assert.ok(aroundLake && aroundLake.meters > 800)
assert.ok(aroundLake.points.slice(1).every((p, i) => freeSegment(aroundLake.points[i], p, lake)))
assert.equal(freeSegment({ x: 100, y: 100 }, { x: 900, y: 100 }, { ...free, design: { ...free.design, areas: [meadow('concave', concave)] } }), false)
assert.throws(() => parseMapPlan({ ...free, design: { ...free.design, areas: [{ ...free.design.areas[0], blocked: true }] } }), /gesperrte/)
console.log('✓ Free meadows, road/gate transitions, fence detours, closed gates, lakes, concave areas and legacy opt-in')

const outsideSamePlace = [...pois, { id: 'outside1', x: 500, y: 400 }, { id: 'outside2', x: 500, y: 400 }]
assert.equal(walkingRoute(mixed, outsideSamePlace, 'outside1', 'outside2'), null, 'coincident unconnected places outside free areas are not routable')
