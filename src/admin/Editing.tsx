import { createContext, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'

type Draft = { label: string; dirty: boolean; busy: boolean }
type Editing = { update: (id: string, draft: Draft | null) => void; leave: (action: () => void) => void; canLeave: () => boolean }
const Context = createContext<Editing | null>(null)

/** Drafts stay in memory. No admin text or credentials are copied to browser storage. */
export function AdminEditing({ children }: { children: ReactNode }) {
  const drafts = useRef(new Map<string, Draft>())
  const [state, setState] = useState({ labels: [] as string[], busy: false })
  const update = useCallback((id: string, draft: Draft | null) => {
    if (draft) drafts.current.set(id, draft)
    else drafts.current.delete(id)
    const values = [...drafts.current.values()]
    setState({ labels: [...new Set(values.filter(d => d.dirty).map(d => d.label))], busy: values.some(d => d.busy) })
  }, [])
  const canLeave = useCallback(() => {
    const values = [...drafts.current.values()]
    if (values.some(d => d.busy)) return false
    return !values.some(d => d.dirty) || window.confirm('Ungespeicherte Änderungen verwerfen und diesen Bereich verlassen?')
  }, [])
  const leave = useCallback((action: () => void) => { if (canLeave()) action() }, [canLeave])
  useEffect(() => {
    if (!state.busy && !state.labels.length) return
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = '' }
    window.addEventListener('beforeunload', warn)
    return () => { window.removeEventListener('beforeunload', warn) }
  }, [state.busy, state.labels.length])
  const value = useMemo(() => ({ update, leave, canLeave }), [update, leave, canLeave])
  return <Context.Provider value={value}>
    {(state.busy || state.labels.length > 0) && <div className="admin-edit-status" role="status">
      <strong>{state.busy ? 'Vorgang läuft …' : 'Ungespeicherte Änderungen'}</strong>
      <span>{state.busy ? 'Bitte warte auf die Bestätigung. Deine Eingaben bleiben bis dahin gesperrt.' : `${state.labels.join(', ')} · Erst speichern oder beim Verlassen bewusst verwerfen.`}</span>
    </div>}
    <fieldset className="admin-edit-boundary" disabled={state.busy} inert={state.busy} aria-busy={state.busy}>
      {children}
    </fieldset>
  </Context.Provider>
}

export function useAdminEditing() {
  const editing = useContext(Context)
  if (!editing) throw new Error('Admin editing context is missing')
  return editing
}

export function useAdminDraft(label: string, dirty: boolean, busy = false) {
  const { update } = useAdminEditing()
  const id = useId()
  useLayoutEffect(() => { update(id, { label, dirty, busy }) }, [id, label, dirty, busy, update])
  useLayoutEffect(() => { return () => { update(id, null) } }, [id, update])
}

/** Compare controlled form values with the last acknowledged save, including undo-to-original. */
export function useAdminForm(label: string, value: unknown, busy = false) {
  const serialized = JSON.stringify(value)
  const [saved, setSaved] = useState(serialized)
  useAdminDraft(label, serialized !== saved, busy)
  return { saved: () => setSaved(serialized) }
}
