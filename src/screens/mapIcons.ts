// Icons per map category – shared by the (lazy) map screen and the place sheet.
import { Beer, Bus, Cross, DoorOpen, Droplet, Info, Music, Tent, Toilet, Utensils, Coffee, Shirt, ShoppingBag, BatteryCharging, ParkingCircle, Accessibility } from 'lucide-react'
import { FESTIVAL, type PoiCat } from '../data'
import type { PoiIcon, MapPlan } from '../map/plan'

export const CAT_ICON: Record<PoiCat, typeof Droplet> = {
  stage: Music,
  water: Droplet,
  wc: Toilet,
  food: Utensils,
  medical: Cross,
  bar: Beer,
  entrance: DoorOpen,
  camping: Tent,
  info: Info,
  shuttle: Bus,
}

export const STYLE_ICON: Record<PoiIcon, typeof Droplet> = { default: Info, food: Utensils, bar: Beer, coffee: Coffee, merch: ShoppingBag, cloakroom: Shirt, charging: BatteryCharging, parking: ParkingCircle, accessible: Accessibility, water: Droplet, wc: Toilet, medical: Cross, info: Info, entrance: DoorOpen, camping: Tent, shuttle: Bus }
export function poiIcon(p: { id: string; cat: PoiCat }, plan: MapPlan | null = FESTIVAL.mapPlan) {
  const icon = plan?.styles[p.id]?.icon
  return icon && icon !== 'default' ? STYLE_ICON[icon] : CAT_ICON[p.cat]
}

/** Choose the higher contrast ink for arbitrary organizer pin colors. */
export function pinInk(color: string) {
  const rgb = color.slice(1).match(/.{2}/g)?.map(v => { const s = parseInt(v, 16) / 255; return s <= .04045 ? s / 12.92 : ((s + .055) / 1.055) ** 2.4 })
  const luminance = rgb && rgb.length === 3 ? .2126 * rgb[0] + .7152 * rgb[1] + .0722 * rgb[2] : 1
  return luminance > .179 ? '#000000' : '#ffffff'
}
