import { useEffect, useState } from 'react'
import { toGeo, type AerialSource, type GeoAnchor } from '../map/plan'
import { orthophotoUrl, withinAerialCoverage } from '../map/reference'
import type { MapViewport } from '../map/tiles'

/** Keep the last image at its original coordinates while the camera moves. */
export function MapReference({ geo, viewport, source, opacity, status }: { geo: GeoAnchor; viewport: MapViewport; source: AerialSource; opacity: number; status: (failed: boolean) => void }) {
  const [image, setImage] = useState<{ geo: GeoAnchor; viewport: MapViewport; source: AerialSource } | null>(null)
  useEffect(() => {
    const timer = window.setTimeout(() => setImage({ geo, viewport, source }), 250)
    return () => window.clearTimeout(timer)
  }, [geo, viewport, source])
  if (!image || image.geo !== geo || image.source !== source) return null
  const center = toGeo({ x: image.viewport.x + image.viewport.width / 2, y: image.viewport.y + image.viewport.height / 2 }, geo)
  if (!withinAerialCoverage(source, center)) return null
  const url = orthophotoUrl(geo, image.viewport, source)
  return <image data-testid="reference-image" key={url} href={url} x={image.viewport.x} y={image.viewport.y} width={image.viewport.width} height={image.viewport.height} opacity={opacity} onError={() => status(true)} onLoad={() => status(false)} />
}
