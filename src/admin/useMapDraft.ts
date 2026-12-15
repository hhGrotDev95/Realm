import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ApiError, type adminApi, type MapDraft } from '../api'
import { readSketch, type MapSketch } from './mapSketch'

type Client = ReturnType<typeof adminApi>
type Saved = { revision: string; updatedAt: number; signature: string }
type State = 'loading' | 'off' | 'ready' | 'unavailable' | 'conflict' | 'published'
const signatureOf = ({ data, drawing, frameDrawing, geoInput }: MapSketch) =>
  JSON.stringify({ data, drawing, frameDrawing, geoInput })

export function useMapDraft(admin: Client, slug: string, base: number | undefined, sketch: MapSketch, changed: boolean, busy: boolean) {
  const [state, setState] = useState<State>('loading')
  const [candidate, setCandidate] = useState<MapDraft | null>(null)
  const [saved, setSaved] = useState<Saved | null>(null)
  const [error, setError] = useState('')
  const [writing, setWriting] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const pending = useRef<Promise<void> | null>(null)
  const current = useRef(sketch)
  const acknowledged = useRef<Saved | null>(null)
  const timer = useRef<number | undefined>(undefined)
  const conflict = useRef(false)
  const signature = useMemo(() => changed ? signatureOf(sketch) : '',
    [changed, sketch.data, sketch.drawing, sketch.frameDrawing, sketch.geoInput])
  useLayoutEffect(() => { current.current = sketch })

  useEffect(() => {
    let active = true
    admin.mapDraft(slug).then(result => {
      if (!active) return
      setCandidate(result.draft)
      setState(result.enabled ? 'ready' : 'off')
    }, () => { if (active) setState('unavailable') })
    return () => { active = false }
  }, [admin, slug, attempt])

  const remember = (value: Saved | null) => {
    acknowledged.current = value
    setSaved(value)
    setError('')
  }
  const report = (e: unknown) => {
    if (e instanceof ApiError && e.status === 409) {
      conflict.current = true
      setState('conflict')
    }
    setError(e instanceof Error ? e.message : 'Zwischenstand konnte nicht gesichert werden.')
  }
  const synced = (saved?.signature ?? '') === signature && !writing
  const save = async () => {
    if (pending.current || base === undefined || candidate || state !== 'ready') return
    const snapshot = current.current
    const previous = acknowledged.current
    if (changed && !readSketch(snapshot, snapshot.data.stages)) {
      setError('Bitte zuerst die unvollständigen Kartenangaben korrigieren.')
      return
    }
    setWriting(true)
    try {
      if (changed) {
        const result = await admin.saveMapDraft(slug, { baseRevision: base, revision: previous?.revision ?? null, content: snapshot })
        remember({ ...result, signature: signatureOf(snapshot) })
      } else if (previous) {
        await admin.deleteMapDraft(slug, previous.revision)
        remember(null)
      }
    } catch (e) { report(e) }
    finally { setWriting(false) }
  }
  const start = () => {
    window.clearTimeout(timer.current)
    if (!pending.current) pending.current = save().finally(() => { pending.current = null })
  }
  useEffect(() => {
    if (state !== 'ready' || candidate || busy || writing || synced || error || base === undefined) return
    timer.current = window.setTimeout(start, 1800)
    return () => window.clearTimeout(timer.current)
  }, [signature, state, candidate, busy, writing, synced, error, base])
  useEffect(() => { setError('') }, [signature])

  return {
    state, candidate, saved, error, synced, writing, start,
    retry: () => { setState('loading'); setAttempt(n => n + 1) },
    resume: (draft: MapDraft, value: MapSketch) => {
      remember({ revision: draft.revision, updatedAt: draft.updatedAt, signature: signatureOf(value) })
      setCandidate(null)
    },
    skip: () => { setCandidate(null); setState('off') },
    discard: async () => {
      if (!candidate) return
      try {
        await admin.deleteMapDraft(slug, candidate.revision)
        setCandidate(null)
        setState('ready')
        remember(null)
      } catch (e) { report(e) }
    },
    beforePublish: async () => {
      window.clearTimeout(timer.current)
      await pending.current
      return { revision: acknowledged.current?.revision, conflict: conflict.current }
    },
    published: () => { setState('published'); remember(null) },
  }
}
