import { MAP_W, MAP_H, toGeo, mercator, type GeoAnchor } from './plan.ts'

export type MapViewport = { x: number; y: number; width: number; height: number }
export const FULL_MAP: MapViewport = { x: 0, y: 0, width: MAP_W, height: MAP_H }
const CIRCUMFERENCE = 2 * Math.PI * 6378137
/** Only tiles intersecting the visible viewport. No prefetch, bulk download or service-worker cache. */
export function visibleTiles(geo: GeoAnchor, viewport: MapViewport, scale: number, clipToMap = true) {
  const z = Math.max(0, Math.min(19, Math.round(Math.log2(CIRCUMFERENCE * Math.cos(geo.lat * Math.PI / 180) * Math.max(.0000001, scale) / (geo.widthMeters / MAP_W) / 256))))
  const n = 2 ** z, tileMeters = CIRCUMFERENCE / n
  const origin = toGeo({ x: 0, y: 0 }, geo), topLeft = mercator(origin.lat, origin.lng)
  const metersPerUnit = geo.widthMeters / MAP_W / Math.cos(geo.lat * Math.PI / 180)
  const left = clipToMap ? Math.max(0, viewport.x) : viewport.x, right = clipToMap ? Math.min(MAP_W, viewport.x + viewport.width) : viewport.x + viewport.width
  const top = clipToMap ? Math.max(0, viewport.y) : viewport.y, bottom = clipToMap ? Math.min(MAP_H, viewport.y + viewport.height) : viewport.y + viewport.height
  if (left >= right || top >= bottom) return []
  const tx = (x: number) => Math.floor((topLeft.x + x * metersPerUnit + CIRCUMFERENCE / 2) / tileMeters)
  const ty = (y: number) => Math.floor((CIRCUMFERENCE / 2 - topLeft.y + y * metersPerUnit) / tileMeters)
  const tiles = []
  const minX = Math.max(0, tx(left)), maxX = Math.min(n - 1, tx(right)), minY = Math.max(0, ty(top)), maxY = Math.min(n - 1, ty(bottom))
  if ((maxX - minX + 1) * (maxY - minY + 1) > 64) return []
  for (let x = minX; x <= maxX; x++) for (let y = minY; y <= maxY; y++) {
    tiles.push({ key: `${z}/${x}/${y}`, x: (x * tileMeters - CIRCUMFERENCE / 2 - topLeft.x) / metersPerUnit, y: (CIRCUMFERENCE / 2 - y * tileMeters - topLeft.y) / -metersPerUnit, size: tileMeters / metersPerUnit })
  }
  return tiles
}
