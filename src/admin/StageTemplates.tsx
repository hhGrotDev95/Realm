import { STAGE_TEMPLATES, type StageTemplate } from '../map/shapes'

export function StageTemplates({ add, disabled }: { add: (template: StageTemplate) => void; disabled: boolean }) {
  return <section className="card"><h3 className="admin-h">Stage-Vorlagen</h3><p className="small muted">Form wählen, auf dem Gelände platzieren und Größe, Drehung und Farbe anpassen. Die Vorlagen erstellen eigene Bühnenflächen; Line-up-Bühnen bleiben separat.</p>
    <div className="stage-template-grid">{STAGE_TEMPLATES.map(template => <button key={template.id} className="stage-template" disabled={disabled} onClick={() => add(template)} aria-label={`${template.name} einsetzen`}>
      <svg viewBox="0 0 120 80" aria-hidden="true"><polygon points={template.points.map(p => `${10 + p.x * 100},${10 + p.y * 60}`).join(' ')} fill={template.color} stroke="#f8fafc" strokeWidth="1.5" /></svg><span>{template.name}</span>
    </button>)}</div>
    <p className="tiny muted">2D bleibt die Standardansicht. Die 3D-Vorschau ist optional; Vorlagen sind schematische Grundrisse.</p>
  </section>
}
