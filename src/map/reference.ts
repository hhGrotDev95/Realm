import { mercator, toGeo, type AerialSource, type GeoAnchor } from './plan.ts'
import { FULL_MAP, type MapViewport } from './tiles.ts'

export const CUZK_WMS = 'https://ags.cuzk.gov.cz/arcgis1/services/ORTOFOTO/MapServer/WMSServer'
export const TLBG_WMS = 'https://www.geoproxy.geoportal-th.de/geoproxy/services/DOP20'
export const AERIAL_PROVIDERS = {
  cuzk: { url: CUZK_WMS, layer: '0', shortLabel: 'ČR', credit: 'ČÚZK · Ortofoto ČR', creditUrl: 'https://geoportal.cuzk.gov.cz/Default.aspx?mode=TextMeta&metadataID=CZ-CUZK-ORTOFOTO-R&side=ortofoto', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/', bounds: [12, 48.5, 18.9, 51.1] },
  tlbg: { url: TLBG_WMS, layer: 'th_dop', shortLabel: 'Thüringen', credit: 'GDI-Th', creditUrl: 'https://geoportal.thueringen.de/gdi-th', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/legalcode.de', bounds: [9.85484026, 50.15442687, 12.71188404, 51.66367013] },
} as const
/** Approximate service extents, not administrative borders or a guarantee of imagery. */
export function withinAerialCoverage(source: AerialSource, geo: Pick<GeoAnchor, 'lat' | 'lng'>) {
  const [west, south, east, north] = AERIAL_PROVIDERS[source].bounds
  return geo.lat >= south && geo.lat <= north && geo.lng >= west && geo.lng <= east
}
export const aerialProviderAt = (geo: Pick<GeoAnchor, 'lat' | 'lng'>): AerialSource | null => withinAerialCoverage('tlbg', geo) ? 'tlbg' : withinAerialCoverage('cuzk', geo) ? 'cuzk' : null
/** One viewport image in Web Mercator; no national tile-grid assumption or bulk download. */
export function orthophotoUrl(geo: GeoAnchor, viewport: MapViewport = FULL_MAP, source: AerialSource = 'cuzk') {
  const provider = AERIAL_PROVIDERS[source]
  const nw = toGeo({ x: viewport.x, y: viewport.y }, geo)
  const se = toGeo({ x: viewport.x + viewport.width, y: viewport.y + viewport.height }, geo)
  const a = mercator(nw.lat, nw.lng), b = mercator(se.lat, se.lng)
  const params = new URLSearchParams({ SERVICE: 'WMS', VERSION: '1.1.1', REQUEST: 'GetMap', LAYERS: provider.layer, STYLES: '', SRS: 'EPSG:3857', BBOX: [a.x, b.y, b.x, a.y].join(','), WIDTH: '1200', HEIGHT: String(Math.round(1200 * viewport.height / viewport.width)), FORMAT: 'image/jpeg' })
  return `${provider.url}?${params}`
}
