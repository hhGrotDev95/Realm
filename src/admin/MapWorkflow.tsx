import { MapPin, Scan, Music2, DoorOpen, Route, Fence, Store, ClipboardCheck, MousePointer2, Hand, Pentagon } from 'lucide-react'

export const MAP_STEPS = [
  { title: 'Standort', icon: MapPin, hint: 'Koordinaten eingeben und den Standort auf der Karte anzeigen.' },
  { title: 'Gelände', icon: Scan, hint: 'Vier Punkte rund um das gesamte Gelände setzen und übernehmen.' },
  { title: 'Stages', icon: Music2, hint: 'Die vorhandenen Stages auf der Karte an die richtige Stelle ziehen.' },
  { title: 'Durchgänge', icon: DoorOpen, hint: 'Tore und Durchgänge anklicken. Wege rasten später an diesen Punkten ein.' },
  { title: 'Wege', icon: Route, hint: 'Eine Stage anklicken, den Weg Punkt für Punkt zeichnen und die Ziel-Stage anklicken. Durchgänge nahe der Linie werden verbunden.' },
  { title: 'Sperren', icon: Fence, hint: 'Wände und Zäune als Linien zeichnen. An Durchgängen eine echte Lücke lassen.' },
  { title: 'Stände', icon: Store, hint: 'Standtyp auswählen und auf die Karte klicken. Namen und Details rechts bearbeiten.' },
  { title: 'Prüfen & speichern', icon: ClipboardCheck, hint: 'Wege testen und den Plan speichern. Später kannst du jeden Schritt wieder öffnen und weitere Flächen ergänzen.' },
] as const
export type MapTool = 'select' | 'pan' | 'frame' | 'poi' | 'boundary' | 'wall' | 'way' | 'area' | 'gate'
export const MAP_TOOLS = [
  { id: 'select', label: 'Auswählen / Verschieben', short: 'Auswählen', icon: MousePointer2 },
  { id: 'pan', label: 'Karte verschieben', short: 'Karte', icon: Hand },
  { id: 'frame', label: 'Gelände: vier Punkte setzen', short: 'Gelände', icon: Scan, step: 1 },
  { id: 'stage', label: 'Stages platzieren', short: 'Stages', icon: Music2, step: 2 },
  { id: 'gate', label: 'Durchgang setzen', short: 'Durchgang', icon: DoorOpen, step: 3 },
  { id: 'way', label: 'Weg: Punkte verbinden', short: 'Weg', icon: Route, step: 4 },
  { id: 'wall', label: 'Wand / Sperre zeichnen', short: 'Sperre', icon: Fence, step: 5 },
  { id: 'poi', label: 'Ort setzen', short: 'Ort', icon: Store, step: 6 },
  { id: 'area', label: 'Fläche zeichnen', short: 'Fläche', icon: Pentagon },
] as const

export function MapWorkflow({ step, available, locked, choose }: { step: number; available: number; locked: boolean; choose: (step: number) => void }) {
  return <nav className="map-stepper" aria-label="Karte Schritt für Schritt">{MAP_STEPS.map(({ title, icon: Icon }, i) => <button key={title} aria-current={step === i ? 'step' : undefined} disabled={i > available || locked && i !== step} onClick={() => choose(i)}><span className="map-step-number">{i + 1}</span><Icon size={16} aria-hidden="true" /><span>{title}</span></button>)}</nav>
}
