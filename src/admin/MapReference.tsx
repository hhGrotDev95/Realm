import { useEffect, useState } from 'react'
import { toGeo, type GeoAnchor } from '../map/plan'
import { orthophotoUrl, withinCzechCoverage } from '../map/reference'
import type { MapViewport } from '../map/tiles'

/** Keep the last image at its original coordinates while the camera moves. */
export function MapReference({ geo, viewport, opacity, failed }: { geo: GeoAnchor; viewport: MapViewport; opacity: number; failed: () => void }) {
  const [image, setImage] = useState<{ geo: GeoAnchor; viewport: MapViewport } | null>(null)
  useEffect(() => {
    const timer = window.setTimeout(() => setImage({ geo, viewport }), 250)
    return () => window.clearTimeout(timer)
  }, [geo, viewport])
  if (!image || image.geo !== geo) return null
  const center = toGeo({ x: image.viewport.x + image.viewport.width / 2, y: image.viewport.y + image.viewport.height / 2 }, geo)
  if (!withinCzechCoverage({ ...geo, ...center })) return null
  return <image data-testid="reference-image" key={orthophotoUrl(geo, image.viewport)} href={orthophotoUrl(geo, image.viewport)} x={image.viewport.x} y={image.viewport.y} width={image.viewport.width} height={image.viewport.height} opacity={opacity} onError={failed} />
}
