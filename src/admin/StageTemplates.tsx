import { STAGE_TEMPLATES, type StageTemplate } from '../map/shapes'

export function StageTemplates({ add, disabled }: { add: (template: StageTemplate) => void; disabled: boolean }) {
  return <section aria-label="Stage-Vorlagen"><p className="small muted">Wähle die Form und verschiebe sie auf der Karte. Größe, Drehung und Farbe kannst du danach anpassen.</p>
    <div className="stage-template-grid">{STAGE_TEMPLATES.map(template => <button key={template.id} className="stage-template" disabled={disabled} onClick={() => add(template)} aria-label={`${template.name} einsetzen`}>
      <svg viewBox="0 0 120 80" aria-hidden="true"><polygon points={template.points.map(p => `${10 + p.x * 100},${10 + p.y * 60}`).join(' ')} fill={template.color} stroke="#f8fafc" strokeWidth="1.5" /></svg><span>{template.name}</span>
    </button>)}</div>
    <p className="tiny muted">Eine Vorlage zeichnet den Grundriss. Das Bühnensymbol aus dem Line-up bleibt separat. Die 3D-Vorschau ist optional.</p>
  </section>
}
