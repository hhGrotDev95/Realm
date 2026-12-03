import { mercator, toGeo, type GeoAnchor } from './plan.ts'
import { FULL_MAP, type MapViewport } from './tiles.ts'

export const CUZK_WMS = 'https://ags.cuzk.gov.cz/arcgis1/services/ORTOFOTO/MapServer/WMSServer'
/** One viewport image in Web Mercator; no national tile-grid assumption or bulk download. */
export function orthophotoUrl(geo: GeoAnchor, viewport: MapViewport = FULL_MAP) {
  const nw = toGeo({ x: viewport.x, y: viewport.y }, geo)
  const se = toGeo({ x: viewport.x + viewport.width, y: viewport.y + viewport.height }, geo)
  const a = mercator(nw.lat, nw.lng), b = mercator(se.lat, se.lng)
  const params = new URLSearchParams({ SERVICE: 'WMS', VERSION: '1.1.1', REQUEST: 'GetMap', LAYERS: '0', STYLES: '', SRS: 'EPSG:3857', BBOX: [a.x, b.y, b.x, a.y].join(','), WIDTH: '1200', HEIGHT: String(Math.round(1200 * viewport.height / viewport.width)), FORMAT: 'image/jpeg' })
  return `${CUZK_WMS}?${params}`
}
export const withinCzechCoverage = (geo: GeoAnchor) => geo.lat >= 48.5 && geo.lat <= 51.1 && geo.lng >= 12 && geo.lng <= 18.9
