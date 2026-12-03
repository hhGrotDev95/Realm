import type { FlagReason } from './api'
import { deleteProfiles, DELETION_KEY, DELETION_PENDING_KEY, hasUncertainDeletion } from './profileDeletion'
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode, type SetStateAction } from 'react'
import { mergeConfirmedChat, mergeOutbox } from './outboxMerge'
import { api, ApiError, execute, online, opId, privacyKey, retryable, setToken, type Announcement, type CrewState, type OutboxOp, type RemoteReport, type Session } from './api'
import { lang, t } from './i18n'
import { isNativeApp, publicAppUrl } from './platform'
import { invitationCodeFromSearch, invitationPath, type Invitation } from './invitations'
import { subscribeInvitations } from './nativeInvitations'
import { clearSecureSessions, commitSession, hydrateSession, nativeSessionCredentials, serializeSession } from './secureSession'
import { ageSince } from './aging'
import { pollDelay, POLL_ACTIVE_MS } from './sync'
import { effectiveReminderSelection, normalizeReminderPreferences, nativeReminderPlan, reminderActionFromSearch, reminderPath, reminderPlan, type ReminderAction, type RemindPreferences, type ReminderLeadMinutes } from './reminders'
import { nativeReminderAPI, subscribeReminderActions } from './nativeReminders'
import { reminderError, useNativeReminders } from './useNativeReminders'
import { DEFAULT_FESTIVAL, refetchFestival } from './festival'
import { otherBundleKeys, restore, save } from './persist'
import { reconcilePlan, rekey, type PlanNotice } from './planReconcile'
import { on, ACTS, EARLIER_LINEUPS, fmt, POIS, actById, DAYS, FESTIVAL, applyTimetableChanges, CHAT, DEMO_CHANGES, type TimetableChange, FRIENDS, friendsFor as demoFriendsFor, ME, PHASE_CLOCK, realClock, actTime, DEMO_MS_TO_START, STAGES, UPDATES, type ChatMsg, type FestivalUpdate, type Friend, type Phase, type StageId } from './data'

export interface Meetup {
  id: string
  title: string
  place: string
  poi?: string
  actId?: string
  day: number
  min: number
  note: string
  going: string[]
  createdBy: string
}

export interface Guest {
  id: string
  nickname: string | null
  color: string
  secured: null | 'passkey' | 'code'
  recoveryCode?: string
}

interface Persisted {
  guest: Guest
  phase: Phase
  clockMode: 'demo' | 'real'
  plan: string[]
  attended: Record<string, boolean>
  resolved: Record<string, string>
  reminders: Record<string, boolean>
  reminderPreferences: RemindPreferences
  meetups: Meetup[]
  declined: string[]
  votes: Record<string, 'still' | 'fixed'>
  myUpdates: FestivalUpdate[]
  chat: ChatMsg[]
  shareLocation: boolean
  /** where the visitor said they are (a POI id) – the app never invents a position (audit F04) */
  myPlace: string | null
  stepsOptIn: boolean
  myPins: { id: string; name: string; x: number; y: number }[]
  dismissed: string[]
  /** planned acts the organizer removed or moved to a new slot – shown on Home until dismissed */
  planNotices: PlanNotice[]
  // backend (only used when VITE_API_URL is set)
  session: Pick<Session, 'id' | 'token'> | null
  signedOut: boolean
  sessionRevision: string
  /** `pending`: the join request still waits for the owner (audit F05) */
  crewRef: { id: string; name: string; code: string; pending?: boolean } | null
  remote: { me: string; owner?: string; approveJoins?: boolean; members: CrewState['members'] } | null
  remoteReports: RemoteReport[]
  /** when remoteReports were fetched – their ages are relative to it */
  reportsFetchedAt: number
  pendingJoin: string | null
  outbox: OutboxOp[]
  /** ids of the last writes this device sent (or gave up on) – tells a second tab "sent", not "stale" */
  outboxSent: string[]
  announcements: { items: Announcement[]; fetchedAt: number } | null
  timetableChanges: TimetableChange[] | null
}

/** The crew as the UI sees it – demo friends or live members from the server. */
export interface CrewView {
  live: boolean
  /** owner id ('me' when it is you); the owner moderates the crew */
  owner: string | null
  name: string
  code: string | null
  members: Friend[]
  /** join requests, for the owner only */
  requests: { id: string; name: string; color: string }[]
  approveJoins: boolean
  byId: Record<string, Friend>
  friendsFor: (actId: string) => string[]
  stepsSyncedMin: number | null
}

const COLORS = ['#A58CFF', '#FF8A65', '#4FC3F7', '#FFD54F', '#81C784', '#F06292']
const rid = () => Math.random().toString(36).slice(2, 10)

function initial(): Persisted {
  return {
    guest: { id: 'g_' + rid() + rid(), nickname: null, color: COLORS[Math.floor(Math.random() * COLORS.length)], secured: null },
    phase: 'during',
    clockMode: 'demo',
    plan: ['1-ilka-frost', '1-maduk', '1-satellite-lovers', '1-the-lowlights', '1-arcturus', '1-somna', '1-black-meridian', '0-orra', '0-dana-velk', '0-juno-reyes', '0-unit-47', '2-kairo', '2-grid-theory', '2-sunset-protocol', '2-linnea-vale', '2-vera-strand'],
    attended: { '0-orra': true, '0-dana-velk': true, '0-juno-reyes': false, '0-unit-47': true, '1-ilka-frost': true },
    resolved: {},
    reminders: { '1-maduk': true },
    reminderPreferences: { automatic: false, minutes: 15 },
    meetups: [
      { id: 'm1', title: 'Vor Maduk treffen', place: 'Archive Entrance', poi: 'stage-archive', actId: '1-maduk', day: 1, min: 20 * 60 + 10, note: 'Gemeinsam rüber zum Generator', going: ['f2', 'f5', 'f4', 'f8', 'f1', 'f3', 'f7'], createdBy: 'f2' },
    ],
    declined: [],
    votes: {},
    myUpdates: [],
    chat: CHAT,
    shareLocation: true,
    myPlace: null,
    stepsOptIn: false,
    myPins: [{ id: 'pin1', name: 'Unser Banner', x: 680, y: 230 }],
    dismissed: [],
    planNotices: [],
    session: null,
    signedOut: false,
    sessionRevision: '',
    crewRef: null,
    remote: null,
    remoteReports: [],
    reportsFetchedAt: 0,
    pendingJoin: null,
    outbox: [],
    outboxSent: [],
    announcements: null,
    timetableChanges: null,
  }
}

/** In live mode the demo crew, chat, meetups and plan start empty – every festival starts clean. */
function initialOnline(): Persisted {
  return { ...initial(), plan: [], reminders: {}, meetups: [], chat: [], shareLocation: false, attended: {}, phase: 'during', clockMode: 'real' }
}

// Local state is kept per festival, so plans and crews never mix between tenants.
const LEGACY_KEY = 'realm.v2'
// evaluated lazily: the festival is only known after boot
const storageKey = () => (online ? `realm.v2:${FESTIVAL.slug}` : LEGACY_KEY)
const fresh = () => (online ? initialOnline() : initial())
function load(): Persisted {
  let state = fresh()
  try {
    // the single-festival version stored everything under one key: adopt it for the default festival
    const key = localStorage.getItem(storageKey()) !== null ? storageKey() : online && FESTIVAL.slug === DEFAULT_FESTIVAL ? LEGACY_KEY : storageKey()
    const raw = localStorage.getItem(key)
    if (raw) state = hydrateSession(key, fromStorage(raw, state))
  } catch {}
  // invite links: /?join=ABCD-EFGH
  const join = invitationCodeFromSearch(location.search, FESTIVAL.slug)
  if (join) {
    state.pendingJoin = join
  }
  if (state.session) setToken(state.session.token)
  return state
}

/** Stored state over the defaults; damaged or outdated fields fall back instead of crashing the app. */
function fromStorage(raw: string, base: Persisted): Persisted {
  const state = restore(base, JSON.parse(raw))
  if (typeof state.guest.id !== 'string') state.guest = base.guest
  state.plan = state.plan.filter((id) => typeof id === 'string')
  state.reminderPreferences = normalizeReminderPreferences(state.reminderPreferences)
  if (!Array.isArray(state.outboxSent)) state.outboxSent = []
  state.outboxSent = state.outboxSent.filter((id) => typeof id === 'string')
  state.planNotices = state.planNotices.filter((n) => n && typeof n.id === 'string' && (n.kind === 'gone' || (n.kind === 'moved' && typeof n.to === 'string')))
  return state
}

const storage = (): Storage | null => {
  try {
    return localStorage
  } catch {
    return null
  }
}
/** the state without what the server sends again anyway: older chat (unsent messages stay) and community reports */
const slimmed = (s: Persisted): Persisted => ({ ...s, chat: s.chat.filter((m, i) => m.pending || i >= s.chat.length - 50), remoteReports: [], reportsFetchedAt: 0 })

const MAX_BACKOFF_MS = 120_000

/** The position the app may use: the place the visitor picked; in the demo a marked demo position. */
export type Here = { x: number; y: number; label: string; demo: boolean }
function hereFor(myPlace: string | null): Here | null {
  if (!online) return { ...ME, label: t('Demo-Standort'), demo: true }
  const p = myPlace ? POIS.find((x) => x.id === myPlace) : undefined
  return p ? { x: p.x, y: p.y, label: p.name, demo: false } : null
}
const nearestStage = (h: Here): StageId => STAGES.reduce((a, b) => (Math.hypot(a.x - h.x, a.y - h.y) < Math.hypot(b.x - h.x, b.y - h.y) ? a : b)).id

function minuteOfDay(ts: number) {
  const d = new Date(ts)
  return d.getHours() * 60 + d.getMinutes()
}

export type Tab = 'home' | 'lineup' | 'map' | 'crew'

export type SheetState =
  | { kind: 'act'; id: string }
  | { kind: 'poi'; id: string }
  | { kind: 'resolver'; ids: string[]; key: string }
  | { kind: 'meetup'; id: string }
  | { kind: 'newMeetup'; actId?: string; poi?: string; place?: string; note?: string }
  | { kind: 'profile' }
  | { kind: 'planReminders' }
  | { kind: 'identity'; reason: string }
  | { kind: 'updates' }
  | { kind: 'report'; poi?: string }
  | { kind: 'secure' }
  | { kind: 'restore' }
  | { kind: 'wrapped' }
  | { kind: 'chat' }
  | { kind: 'shared' }
  | { kind: 'members' }
  | { kind: 'faq'; q?: string }
  | { kind: 'steps' }
  | { kind: 'festivalChat' }
  /** "Where are you?" – `then` routes to that POI once a place is chosen */
  | { kind: 'place'; then?: string }
  /** legal notice / privacy information (Welle 7) */
  | { kind: 'legal'; doc: 'imprint' | 'privacy' }
  | null

interface Ctx extends Persisted {
  tab: Tab
  setTab: (t: Tab) => void
  now: { day: number; min: number }
  sheet: SheetState
  openSheet: (s: SheetState) => void
  closeSheet: () => void
  sheetStack: SheetState[]
  toggleFav: (id: string) => void
  setAttended: (id: string, v: boolean) => void
  resolve: (key: string, keep: string[], all: string[]) => void
  toggleReminder: (id: string) => void
  setReminderPreferences: (automatic: boolean, minutes: ReminderLeadMinutes) => void
  reminderCount: number
  scheduledReminderCount: number
  nativeReminders: ReturnType<typeof useNativeReminders>
  setPhase: (p: Phase) => void
  msToStart: number
  setNickname: (n: string, color: string) => void
  secure: (how: 'passkey' | 'code') => string | undefined | Promise<string | undefined>
  requireIdentity: (reason: string, then: () => void) => void
  /** the visitor's chosen place (null = unknown); never a guessed position */
  here: Here | null
  /** privacy decisions the server has not confirmed yet */
  pendingPrivacy: { location: 'on' | 'off' | null; steps: boolean }
  addMeetup: (m: Omit<Meetup, 'id' | 'going' | 'createdBy'>) => void
  rsvp: (id: string, going: boolean) => void
  vote: (id: string, v: 'still' | 'fixed') => void
  report: (u: Omit<FestivalUpdate, 'id' | 'ageMin' | 'source' | 'phases'>) => void
  sendChat: (text: string) => void
  set: <K extends keyof Persisted>(k: K, v: Persisted[K]) => void
  toast: (msg: string, action?: { label: string; run: () => void }) => void
  toastMsg: { id: number; msg: string; action?: { label: string; run: () => void } } | null
  focusPoi: string | null
  setFocusPoi: (id: string | null) => void
  reset: () => void
  scrollTopSignal: number
  online: boolean
  crew: CrewView
  updates: FestivalUpdate[]
  createCrew: (name: string) => Promise<void>
  joinCrew: (code: string) => Promise<void>
  leaveCrew: () => Promise<void>
  restore: (code: string) => Promise<boolean>
  deleteProfile: () => Promise<void>
  logout: () => Promise<boolean>
  authBusy: boolean
  deletionUncertain: boolean
  clearLocalProfileData: () => Promise<void>
  inviteLink: () => string | null
  netOnline: boolean
  deleteMessage: (id: string) => void
  flagMessage: (id: string, reason: FlagReason) => Promise<void>
  removeMember: (id: string) => void
  approveMember: (id: string) => void
  setApproveJoins: (v: boolean) => void
  renewCode: () => void
}

const C = createContext<Ctx>(null!)
export const useApp = () => useContext(C)

export function AppProvider({ children }: { children: ReactNode }) {
  const [s, setState] = useState<Persisted>(load)
  const [deletionUncertain, setDeletionUncertain] = useState(() => { try { return hasUncertainDeletion(localStorage) } catch { return true } })
  const authLock = useRef(false)
  const authEpoch = useRef(0)
  // Ordinary effects cannot mutate the state while its identity is being committed.
  const setS = (update: SetStateAction<Persisted>) => {
    const epoch = authEpoch.current
    if (authLock.current) return
    setState(p => authLock.current || authEpoch.current !== epoch ? p : typeof update === 'function' ? update(p) : update)
  }
  const [authBusy, setAuthBusy] = useState(false)
  const [sessionFailure, setSessionFailure] = useState(false)
  const failedSession = useRef(false)
  const beginAuth = () => {
    if (authLock.current) throw new Error(t('Sitzungswechsel läuft bereits'))
    authLock.current = true
    authEpoch.current++
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    setAuthBusy(true)
  }
  const endAuth = () => { authLock.current = false; setAuthBusy(false) }
  const persistIdentity = async (next: Persisted) => {
    try { await commitSession(storageKey(), next) }
    catch (e) {
      if (isNativeApp) { failedSession.current = true; setToken(null); setSessionFailure(true) }
      throw e
    }
  }
  const [tab, setTabRaw] = useState<Tab>(() => s.pendingJoin && on('crew') ? 'crew' : 'home')
  const [incomingInvitation, setIncomingInvitation] = useState<Invitation | null>(null)
  const [incomingReminder, setIncomingReminder] = useState<ReminderAction | null>(() => reminderActionFromSearch(location.search, FESTIVAL.slug))
  useEffect(() => {
    return subscribeReminderActions(action => {
      pending.current = null
      identityActionRevision.current++
      setIncomingReminder(action)
    })
  }, [])
  useEffect(() => {
    return subscribeInvitations(invitation => {
      // Cancel consent attached to the superseded invitation, even during an async identity save.
      pending.current = null
      identityActionRevision.current++
      setIncomingInvitation(invitation)
    })
  }, [])
  const [stack, setStack] = useState<SheetState[]>([])
  const [toastMsg, setToast] = useState<Ctx['toastMsg']>(null)
  const [focusPoi, setFocusPoi] = useState<string | null>(null)
  const [scrollTopSignal, setScrollTop] = useState(0)
  const [tick, setTick] = useState(() => Date.now())
  // fresher festival data was loaded after the first render (see main.tsx)
  useEffect(() => {
    const h = () => setTick(Date.now())
    window.addEventListener('realm:festival-updated', h)
    return () => window.removeEventListener('realm:festival-updated', h)
  }, [])
  // the real clock ticks every 30 s
  useEffect(() => {
    if (s.clockMode !== 'real') return
    const id = window.setInterval(() => setTick(Date.now()), 30_000)
    return () => window.clearInterval(id)
  }, [s.clockMode])
  const pending = useRef<(() => void) | null>(null)
  const identityActionRevision = useRef(0)
  const toastTimer = useRef<number>(0)

  const toast: Ctx['toast'] = useCallback((msg, action) => {
    window.clearTimeout(toastTimer.current)
    setToast({ id: Date.now(), msg, action: action && { label: action.label, run: () => (action.run(), setToast(null)) } })
    toastTimer.current = window.setTimeout(() => setToast(null), 3800)
  }, [])

  // every change is saved at once; a full device storage first gives up re-fetchable caches,
  // and if even that fails the visitor is told instead of losing the plan silently on the next start
  const written = useRef<string | null>(null)
  const saveWarned = useRef(false)
  useEffect(() => {
    if (authLock.current || sessionFailure) return
    const value = serializeSession(s)
    if (value === written.current) return
    const ls = storage()
    const res = ls ? save(ls, storageKey(), value, { evictable: () => otherBundleKeys(ls, FESTIVAL.slug), slim: () => serializeSession(slimmed(s)) }) : 'failed'
    if (res !== 'failed') {
      written.current = value
      saveWarned.current = false
      // Keep the festival selector; remove the invitation only after it has been saved.
      if (s.pendingJoin && invitationCodeFromSearch(location.search, FESTIVAL.slug) === s.pendingJoin) {
        const url = new URL(location.href)
        url.searchParams.delete('join')
        history.replaceState(null, '', url.pathname + url.search + url.hash)
      }
    }
    else if (!saveWarned.current) {
      saveWarned.current = true
      toast(t('Speicher des Geräts voll oder gesperrt – Änderungen gehen beim Schließen verloren'))
    }
  }, [s, toast, authBusy, sessionFailure])
  /** writes queued in this tab, and whether the other tab's saves have shown them yet (src/outboxMerge.ts) */
  const queuedHere = useRef(new Map<string, boolean>())
  // a second tab of the app saves its own changes: adopt them, so neither tab overwrites the other's plan
  useEffect(() => {
    const h = (e: StorageEvent) => {
      if (isNativeApp || authLock.current || e.key !== storageKey() || !e.newValue || e.storageArea !== storage()) return
      try {
        const adopted = fromStorage(e.newValue, fresh())
        const current = sRef.current
        const sameOwner = current.session?.id === adopted.session?.id
        // writes queued here survive a save the other tab made before it saw them
        const outbox = mergeOutbox(current.outbox, adopted.outbox, queuedHere.current, { key: privacyKey, sentThere: adopted.outboxSent, sentHere: current.outboxSent, sameOwner })
        const chat = sameOwner && current.crewRef?.id === adopted.crewRef?.id ? mergeConfirmedChat(current.chat, adopted.chat, current.outboxSent) : adopted.chat
        const kept = outbox.filter((o) => !adopted.outbox.some((a) => a.id === o.id) && 'crewId' in o && o.crewId === adopted.crewRef?.id)
        const next = {
          ...adopted,
          outbox,
          outboxSent: sameOwner ? [...new Set([...adopted.outboxSent, ...current.outboxSent])].slice(-50) : adopted.outboxSent,
          // … and stay visible as pending in the chat and the meetup list
          chat: [...chat, ...kept.flatMap((o) => (o.kind === 'message' && !chat.some((m) => m.id === o.id) ? [{ id: o.id, from: 'me', text: o.text, min: minuteOfDay(o.at), pending: true }] : []))],
          meetups: [...adopted.meetups, ...kept.flatMap((o) => (o.kind === 'meetup' && !adopted.meetups.some((m) => m.id === o.id) ? [{ id: o.id, title: o.data.note || 'Meetup', ...o.data, going: ['me'], createdBy: 'me' }] : []))],
        }
        written.current = JSON.stringify(adopted) // a healed outbox differs, so it is saved again
        if (!sameOwner) {
          confirmations.current.clear()
          cursor.current = { crewId: '', at: 0, polls: 0 }
        }
        if (next.session?.token !== current.session?.token) setToken(next.session?.token ?? null)
        sRef.current = next // in-flight sends must see identity changes before React renders
        setS(next)
      } catch {}
    }
    window.addEventListener('storage', h)
    return () => window.removeEventListener('storage', h)
  }, [])

  const setTab = useCallback(
    (t: Tab) => {
      setTabRaw((cur) => {
        if (cur === t) setScrollTop((n) => n + 1)
        return t
      })
      setStack([])
    },
    [],
  )

  const fail = useCallback((e: unknown) => toast(e instanceof ApiError ? e.message : t('Etwas ist schiefgelaufen')), [toast])

  /** Maps a server crew snapshot onto the local view model ('me' stands for the current guest). */
  const applyCrew = useCallback((cs: CrewState, incremental = false) => {
    const me = (id: string) => (id === cs.me ? 'me' : id)
    setS((p) => {
      // queued writes stay visible until the server has them
      const known = new Set([...cs.messages.map((m) => m.id), ...(incremental ? p.chat.filter((m) => !m.pending).map((m) => m.id) : []), ...cs.meetups.map((m) => m.id)])
      const queued = p.outbox.filter((o) => !known.has(o.id))
      const rsvps = new Map(queued.flatMap((o) => (o.kind === 'rsvp' ? [[o.meetupId, o.going] as const] : [])))
      return {
        ...p,
        crewRef: { id: cs.crew.id, name: cs.crew.name, code: cs.crew.code },
        remote: { me: cs.me, owner: cs.owner, approveJoins: cs.crew.approveJoins, members: cs.members },
        chat: [
          // incremental polls only carry new messages: keep the ones we already have
          ...(incremental && p.crewRef?.id === cs.crew.id ? p.chat.filter((m) => !m.pending && !cs.messages.some((n) => n.id === m.id)) : []),
          ...cs.messages.map((m) => ({ id: m.id, from: me(m.from), text: m.text ?? '', min: minuteOfDay(m.at), at: m.at, deleted: m.deleted, moderationReason: m.moderationReason, hidden: m.hidden, flaggedByMe: m.flaggedByMe })),
          ...queued.flatMap((o) => (o.kind === 'message' && o.crewId === cs.crew.id ? [{ id: o.id, from: 'me', text: o.text, min: minuteOfDay(o.at), pending: true }] : [])),
        ],
        meetups: [
          ...cs.meetups.map((m) => {
            const going = m.going.map(me).filter((g) => g !== 'me' || rsvps.get(m.id) !== false)
            if (rsvps.get(m.id) && !going.includes('me')) going.push('me')
            return { id: m.id, title: m.note || 'Meetup', place: m.place, poi: m.poi ?? undefined, actId: m.actId ?? undefined, day: m.day, min: m.min, note: m.note, going, createdBy: me(m.createdBy) }
          }),
          ...queued.flatMap((o) => (o.kind === 'meetup' && o.crewId === cs.crew.id ? [{ id: o.id, title: o.data.note || 'Meetup', ...o.data, going: ['me'], createdBy: 'me' }] : [])),
        ],
        declined: cs.meetups.filter((m) => (rsvps.has(m.id) ? rsvps.get(m.id) === false : m.declined.includes(cs.me))).map((m) => m.id),
      }
    })
  }, [])

  // chat cursor: after the first full snapshot only newer messages are fetched; every 15th poll reconciles fully
  const cursor = useRef({ crewId: '', at: 0, polls: 0 })

  /** One sync round. Returns false when the network or server failed (caller backs off). */
  const refresh = useCallback(async (): Promise<boolean> => {
    if (!online || authLock.current || !sRef.current.session) return true
    const session = sRef.current.session
    const crewId = sRef.current.crewRef?.id
    const sameContext = () => !authLock.current && sRef.current.session?.id === session.id && sRef.current.session?.token === session.token && sRef.current.crewRef?.id === crewId
    if (cursor.current.crewId !== (crewId ?? '')) cursor.current = { crewId: crewId ?? '', at: 0, polls: 0 }
    const c = cursor.current
    const incremental = c.at > 0 && c.polls % 15 !== 0
    try {
      const [cs, reports] = await Promise.all([crewId && on('crew') ? api.crew(crewId, incremental ? c.at - 1 : undefined) : null, on('reports') ? api.reports() : []])
      if (!sameContext()) return true
      if (cs?.pending) {
        // still waiting for the owner: nothing of the crew is shown yet
        setS((p) => ({ ...p, crewRef: { ...cs.crew, pending: true }, remote: null }))
      } else if (cs) {
        // just approved: the next round fetches everything
        if (sRef.current.crewRef?.pending) toast(t('Du bist jetzt in „{name}“', { name: cs.crew.name }))
        applyCrew(cs, incremental)
        c.at = Math.max(incremental ? c.at : 0, ...cs.messages.map((m) => m.at))
        c.polls++
      }
      setS((p) => ({ ...p, remoteReports: reports, reportsFetchedAt: Date.now(), votes: { ...p.votes, ...Object.fromEntries(reports.filter((r) => r.myVote).map((r) => [r.id, r.myVote!])) } }))
      return true
    } catch (e) {
      if (!sameContext()) return true
      if (e instanceof ApiError && e.status === 401) await expireSession(session.token)
      if (e instanceof ApiError && e.status === 404 && crewId) {
        setS((p) => ({ ...p, crewRef: null, remote: null, chat: [], meetups: [], declined: [] }))
        toast(t('Du bist nicht mehr Mitglied dieser Crew'))
      }
      return !retryable(e)
    }
  }, [applyCrew, toast])

  const sRef = useRef(s)
  sRef.current = s
  // Apply current public changes before deriving the native schedule or rendering act details.
  applyTimetableChanges(online ? (s.timetableChanges ?? []) : DEMO_CHANGES)
  const selectedReminders = (state: Persisted) => effectiveReminderSelection(state.plan, state.reminders, state.reminderPreferences.automatic)
  const reminderEntries = (state: Persisted) => nativeReminderPlan(
    Object.keys(selectedReminders(state)),
    id => actById[id] && { ...actById[id], cancelled: actById[id].change?.cancelled }, actTime, Date.now(), state.reminderPreferences.minutes,
  ).map(r => ({ actId: r.id, fireAt: r.when, title: t('Gleich geht’s los'), body: `${FESTIVAL.name} · ${t('{artist} beginnt um {time}', { artist: r.artist, time: fmt(r.start) })}` }))
  const saveReminderState = (next: Persisted) => {
    if (authLock.current || failedSession.current) return false
    const value = serializeSession(next)
    const ls = storage()
    const result = ls ? save(ls, storageKey(), value, { evictable: () => otherBundleKeys(ls, FESTIVAL.slug), slim: () => serializeSession(slimmed(next)) }) : 'failed'
    if (result === 'failed') return false
    written.current = value
    saveWarned.current = false
    return true
  }
  const persistReminderState = (next: Persisted) => {
    if (!saveReminderState(next)) return false
    sRef.current = next
    setS(next)
    return true
  }
  const changeReminderPreferences = (preferences: RemindPreferences) => {
    const current = sRef.current
    // Entering/leaving plan automation resets individual choices. Changing only the
    // lead time preserves exclusions, so a muted act stays muted after rescheduling.
    return persistReminderState({
      ...current, reminderPreferences: preferences,
      reminders: current.reminderPreferences.automatic === preferences.automatic ? current.reminders : {},
    })
  }
  const reminderRequests = reminderEntries(s)
  const nativeReminders = useNativeReminders({
    festival: FESTIVAL.slug,
    entries: reminderRequests,
    enabled: s.clockMode === 'real' && !new URLSearchParams(location.search).has('preview'),
    paused: authBusy || sessionFailure,
    selected: selectedReminders(s),
    preferences: s.reminderPreferences,
    persisted: () => {
      if (authLock.current || failedSession.current || sRef.current !== s) return false
      // A retry can recover a favorite change after storage becomes available again.
      // Only persistence of this exact render may authorize its native request payload.
      return written.current === serializeSession(s) || saveReminderState(s)
    },
    guard: () => {
      const epoch = authEpoch.current
      return () => !authLock.current && !failedSession.current && epoch === authEpoch.current
    },
    candidate: id => (!sRef.current.reminderPreferences.automatic || sRef.current.plan.includes(id)) && nativeReminderPlan(
      [id], key => actById[key] && { ...actById[key], cancelled: actById[key].change?.cancelled }, actTime, Date.now(), sRef.current.reminderPreferences.minutes,
    ).length === 1,
    commit: (id, selected) => persistReminderState({ ...sRef.current, reminders: { ...sRef.current.reminders, [id]: selected } }),
    changePreferences: changeReminderPreferences,
    toast,
  })
  const cancelNativeReminders = async (all = false) => {
    if (isNativeApp) {
      try { await nativeReminderAPI.cancel(all ? {} : { festival: FESTIVAL.slug }) }
      catch (e) { throw new Error(reminderError(e)) }
    }
  }
  useEffect(() => {
    if (!incomingReminder) return
    if (sessionFailure) { location.assign(reminderPath(incomingReminder)); return }
    if (authBusy || authLock.current) return
    if (incomingReminder.festival !== FESTIVAL.slug) {
      const ls = storage()
      const current = sRef.current
      const result = ls ? save(ls, storageKey(), serializeSession(current), { evictable: () => otherBundleKeys(ls, FESTIVAL.slug), slim: () => serializeSession(slimmed(current)) }) : 'failed'
      if (result === 'failed') {
        toast(t('Festivalwechsel nicht möglich: Deine Änderungen konnten nicht gespeichert werden. Öffne die Erinnerung später erneut.'))
        setIncomingReminder(null)
        return
      }
      location.assign(reminderPath(incomingReminder))
      return
    }
    setTabRaw('lineup')
    if (actById[incomingReminder.actId]) setStack([{ kind: 'act', id: incomingReminder.actId }])
    else { setStack([]); toast(t('Dieser Auftritt ist nicht mehr im Line-up.')) }
    if (reminderActionFromSearch(location.search, FESTIVAL.slug)) {
      const url = new URL(location.href)
      url.searchParams.delete('reminder')
      history.replaceState(null, '', url.pathname + url.search + url.hash)
    }
    setIncomingReminder(null)
  }, [incomingReminder, authBusy, sessionFailure, toast])
  useEffect(() => {
    if (!incomingInvitation) return
    if (sessionFailure) {
      // Reboot the fail-closed session screen with the latest URL intact for a later retry.
      location.assign(invitationPath(incomingInvitation))
      return
    }
    if (authBusy || authLock.current) return
    if (incomingInvitation.festival === FESTIVAL.slug) {
      setS(p => ({ ...p, pendingJoin: incomingInvitation.code }))
      setTabRaw(on('crew') ? 'crew' : 'home')
      setStack([])
      setIncomingInvitation(null)
      return
    }
    // A tenant switch reloads the bundled app. Persist the current tenant first, including
    // its outbox, but never move its credentials or state to the invited festival.
    const ls = storage()
    const value = serializeSession(sRef.current)
    const result = ls ? save(ls, storageKey(), value, { evictable: () => otherBundleKeys(ls, FESTIVAL.slug), slim: () => serializeSession(slimmed(sRef.current)) }) : 'failed'
    if (result === 'failed') {
      toast(t('Festivalwechsel nicht möglich: Deine Änderungen konnten nicht gespeichert werden. Öffne den Einladungslink später erneut.'))
      setIncomingInvitation(null)
      return
    }
    location.assign(invitationPath(incomingInvitation))
  }, [incomingInvitation, authBusy, sessionFailure, toast])

  const [netOnline, setNetOnline] = useState(() => navigator.onLine)
  const flushing = useRef(false)
  /** confirmation texts for queued writes, shown once the server accepted them (audit D04) */
  const confirmations = useRef(new Map<string, string>())

  /** Sends queued writes in order; stops at the first one that should be retried later. */
  const flush = useCallback(async () => {
    if (!online || authLock.current || flushing.current || !sRef.current.session) return
    const session = sRef.current.session
    const sameSession = () => !authLock.current && sRef.current.session?.id === session.id && sRef.current.session?.token === session.token
    flushing.current = true
    let sent = 0
    try {
      for (const op of sRef.current.outbox) {
        if (!sameSession()) break
        try {
          await execute(op)
          if (!sameSession()) break
          sent++
          const msg = confirmations.current.get(op.id)
          if (msg) toast(msg)
        } catch (e) {
          if (!sameSession()) break
          if (e instanceof ApiError && e.status === 401) { await expireSession(session.token); break }
          if (retryable(e)) break
          sent++
          toast(e instanceof ApiError ? t('Nicht gesendet: {error}', { error: e.message }) : t('Nicht gesendet'))
        }
        const done = op.id
        confirmations.current.delete(done)
        queuedHere.current.delete(done)
        setS((p) => ({ ...p, outbox: p.outbox.filter((o) => o.id !== done), outboxSent: [...p.outboxSent.filter((id) => id !== done), done].slice(-50) }))
        sRef.current = { ...sRef.current, outbox: sRef.current.outbox.filter((o) => o.id !== done), outboxSent: [...sRef.current.outboxSent.filter((id) => id !== done), done].slice(-50) }
      }
    } finally {
      flushing.current = false
    }
    if (sent && sameSession()) await refresh()
  }, [toast]) // refresh is stable enough via its own deps; see below

  useEffect(() => {
    const up = () => {
      setNetOnline(true)
      flush()
    }
    const down = () => setNetOnline(false)
    window.addEventListener('online', up)
    window.addEventListener('offline', down)
    return () => {
      window.removeEventListener('online', up)
      window.removeEventListener('offline', down)
    }
  }, [flush])

  // A late response must never clear or decorate a newer profile/token.
  useEffect(() => {
    if (!online || !s.session || authBusy) return
    const token = s.session.token
    api.me(token).then(me => {
      if (authLock.current || sRef.current.session?.token !== token) return
      setS(p => p.session?.token !== token ? p : ({ ...p, crewRef: p.crewRef ?? me.crews[0] ?? null, guest: { ...p.guest, nickname: me.nickname, color: me.color, secured: me.secured ? p.guest.secured ?? 'code' : null } }))
    }).catch(e => { if (e instanceof ApiError && e.status === 401) void expireSession(token) })
  }, [s.session?.token, authBusy])

  // polling while visible: every ~8 s while in use, rarer when untouched (audit F17), backing off
  // exponentially (up to 2 min) while requests fail; hidden tabs do not poll at all
  useEffect(() => {
    if (!online || !s.session) return
    let timer = 0
    let failing = 0
    let stopped = false
    let lastInput = Date.now()
    const tick = async () => {
      if (stopped) return
      if (document.visibilityState === 'visible') {
        await flush()
        failing = (await refresh()) ? 0 : failing + 1
      }
      const delay = failing ? Math.min(POLL_ACTIVE_MS * 2 ** failing, MAX_BACKOFF_MS) : pollDelay(Date.now() - lastInput)
      if (!stopped) timer = window.setTimeout(tick, delay)
    }
    const wake = () => {
      // coming back (tab visible or network up) syncs immediately and resets the backoff
      if (document.visibilityState !== 'visible') return
      window.clearTimeout(timer)
      failing = 0
      lastInput = Date.now()
      tick()
    }
    const input = () => {
      const wasIdle = Date.now() - lastInput > 2 * 60_000
      lastInput = Date.now()
      // picking the phone up again after a while: fetch now instead of waiting out the long interval
      if (wasIdle && !failing) wake()
    }
    tick()
    document.addEventListener('visibilitychange', wake)
    window.addEventListener('online', wake)
    window.addEventListener('pointerdown', input)
    window.addEventListener('keydown', input)
    return () => {
      stopped = true
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', wake)
      window.removeEventListener('online', wake)
      window.removeEventListener('pointerdown', input)
      window.removeEventListener('keydown', input)
    }
  }, [s.session?.id, s.crewRef?.id, refresh, flush])

  // reminders (audit F15): armed for every set in the plan of reminders – any day, festival time zone, live changes
  // included – re-armed after a reload or a timetable change, and really cancelled when switched off
  const reminderKey = Object.keys(selectedReminders(s)).sort().join(',')
  const actKey = JSON.stringify(s.timetableChanges)
  useEffect(() => {
    if (isNativeApp || s.clockMode !== 'real' || !reminderKey || !('Notification' in window)) return
    const plan = reminderPlan(reminderKey.split(','), (id) => actById[id] && { ...actById[id], cancelled: actById[id].change?.cancelled }, actTime, Date.now(), s.reminderPreferences.minutes)
    const handles = plan.map((r) =>
      window.setTimeout(async () => {
        if (Notification.permission !== 'granted') return
        const body = t('{artist} beginnt um {time}', { artist: r.artist, time: fmt(r.start) })
        const reg = await navigator.serviceWorker?.getRegistration()
        if (reg) reg.showNotification(t('Gleich geht’s los'), { body, icon: '/icon.svg', tag: r.id })
        else new Notification(t('Gleich geht’s los'), { body, icon: '/icon.svg', tag: r.id })
      }, r.delay),
    )
    return () => handles.forEach((h) => window.clearTimeout(h))
  }, [reminderKey, s.clockMode, actKey, s.reminderPreferences.minutes])

  // official announcements are public: fetched for everyone, cached for offline use
  useEffect(() => {
    if (!online) return
    const load = () => {
      api
        .announcements()
        .then((items) => setS((p) => ({ ...p, announcements: { items, fetchedAt: Date.now() } })))
        .catch(() => {})
      api
        .timetableChanges()
        .then((timetableChanges) => setS((p) => ({ ...p, timetableChanges })))
        .catch(() => {})
    }
    load()
    const id = window.setInterval(() => document.visibilityState === 'visible' && load(), 60_000)
    return () => window.clearInterval(id)
  }, [])

  // plan sync (debounced); a failed upload is retried with backoff and again when the network
  // returns – otherwise the crew and a later restore would see a stale plan until the next edit
  useEffect(() => {
    if (!online || !s.session || !netOnline || authBusy) return
    const token = s.session.token
    let stopped = false
    const plan = s.plan
    let delay = 15_000
    let t = 0
    const send = () => {
      if (stopped || authLock.current || sRef.current.session?.token !== token) return
      api.setPlan(plan).catch((e) => {
        if (stopped || authLock.current || sRef.current.session?.token !== token || !retryable(e)) return
        t = window.setTimeout(send, delay)
        delay = Math.min(delay * 2, 120_000)
      })
    }
    t = window.setTimeout(send, 800)
    return () => { stopped = true; window.clearTimeout(t) }
  }, [s.plan, s.session?.token, netOnline, authBusy])

  // planned acts the line-up no longer has (the organizer removed them or re-imported the
  // programme): checked against a copy fetched right now – an older cache, e.g. in a second tab,
  // must never drop an act planned elsewhere. Moved acts follow, gone ones are named on Home.
  const reconciling = useRef<{ key: string; at: number } | null>(null)
  useEffect(() => {
    if (!online || !netOnline || !ACTS.length) return
    const unknown = s.plan.filter((id) => !actById[id])
    if (!unknown.length) return
    const key = unknown.join(',')
    const last = reconciling.current
    if (last && last.key === key && Date.now() - last.at < 5 * 60_000) return
    reconciling.current = { key, at: Date.now() }
    void refetchFestival().then((ok) => {
      if (!ok) return
      const known = Object.fromEntries(ACTS.map((a) => [a.id, a]))
      setS((p) => {
        const { plan, notices } = reconcilePlan(p.plan, known, EARLIER_LINEUPS)
        if (!notices.length) return p
        return {
          ...p,
          plan,
          attended: rekey(p.attended, notices),
          reminders: rekey(p.reminders, notices),
          planNotices: [...p.planNotices.filter((n) => !notices.some((m) => m.id === n.id)), ...notices],
        }
      })
    })
  }, [s.plan, netOnline, tick])

  /**
   * Privacy decisions go through the outbox with priority: a newer decision replaces an older
   * one for the same target, and the op stays queued (visible as pending) until the server
   * confirmed it – also across offline periods and reloads (audit F02).
   */
  const enqueuePrivacy = useCallback(
    (op: OutboxOp) => {
      if (authLock.current || !sRef.current.session) return
      const key = privacyKey(op)
      const next = (list: OutboxOp[]) => [op, ...list.filter((o) => privacyKey(o) !== key)]
      setS((p) => ({ ...p, outbox: next(p.outbox) }))
      sRef.current = { ...sRef.current, outbox: next(sRef.current.outbox) }
      queuedHere.current.set(op.id, false)
      void flush()
    },
    [flush],
  )

  const sharedBefore = useRef(s.shareLocation)
  // coarse location sync: only the nearest stage area, only while sharing; while sharing the
  // app re-confirms every 30 min, because the server ends a share 2 h after the last confirmation
  useEffect(() => {
    if (!online || authBusy || !s.session || !s.crewRef) return
    const crewId = s.crewRef.id
    const was = sharedBefore.current
    sharedBefore.current = s.shareLocation
    const send = () => enqueuePrivacy({ id: opId('loc'), kind: 'location', crewId, share: s.shareLocation, location: s.shareLocation && hereFor(s.myPlace) ? nearestStage(hereFor(s.myPlace)!) : null })
    // sharing: (re)confirm now; not sharing: only a real change is a withdrawal worth sending
    // (an unsent withdrawal survives reloads in the persisted outbox)
    if (s.shareLocation || was) send()
    if (!s.shareLocation) return
    const timer = window.setInterval(send, 30 * 60_000)
    return () => window.clearInterval(timer)
  }, [s.shareLocation, s.crewRef?.id, s.session?.token, s.myPlace, authBusy])

  // a switched-off module ends the local share as well (the server already ended it)
  useEffect(() => {
    if (s.shareLocation && !on('location')) setS((p) => ({ ...p, shareLocation: false }))
  }, [s.shareLocation])

  // leaving the step challenge deletes the synced totals – also when the module is off by now
  const stepsBefore = useRef(s.stepsOptIn)
  useEffect(() => {
    if (authBusy) return
    const was = stepsBefore.current
    stepsBefore.current = s.stepsOptIn
    if (online && s.session && was && !s.stepsOptIn) enqueuePrivacy({ id: opId('st'), kind: 'deleteSteps' })
  }, [s.stepsOptIn, s.session?.token, authBusy])

  const expireSession = async (token: string) => {
    if (authLock.current || sRef.current.session?.token !== token) return
    beginAuth()
    setToken(null)
    try {
      await cancelNativeReminders()
      const next = { ...sRef.current, reminders: isNativeApp || sRef.current.reminderPreferences.automatic ? {} : sRef.current.reminders, reminderPreferences: { ...sRef.current.reminderPreferences, automatic: false }, session: null, signedOut: true, remote: null }
      await persistIdentity(next)
      sRef.current = next
      setState(next)
    } catch { setSessionFailure(true) }
    finally { endAuth() }
  }

  const creatingSession = useRef<Promise<void> | null>(null)
  const ensureSession = useCallback(async (nickname: string | null, color: string) => {
    if (sRef.current.session) return
    if (sRef.current.signedOut) throw new Error(t('Stelle dein Profil mit dem Wiederherstellungscode wieder her'))
    if (creatingSession.current) return creatingSession.current
    beginAuth()
    creatingSession.current = (async () => {
      try {
        const g = await api.createGuest(nickname, color)
        const next = { ...sRef.current, session: { id: g.id, token: g.token }, signedOut: false, guest: { ...sRef.current.guest, id: g.id } }
        await persistIdentity(next)
        setToken(g.token)
        sRef.current = next
        setState(next)
      } finally { creatingSession.current = null; endAuth() }
    })()
    return creatingSession.current
  }, [])

  // opening the sheet that is already on top (a double tap, a deep link handled twice) must not
  // stack a copy – otherwise Back/Escape seems to do nothing the first time
  const openSheet = useCallback((sh: SheetState) => setStack((st) => (!sh || JSON.stringify(st[st.length - 1]) === JSON.stringify(sh) ? st : [...st, sh])), [])
  const closeSheet = useCallback(() => {
    // Cancelling identity must also cancel the action it was requested for.
    if (stack[stack.length - 1]?.kind === 'identity') {
      pending.current = null
      identityActionRevision.current++
    }
    setStack((st) => st.slice(0, -1))
  }, [stack])

  const value = useMemo<Ctx>(() => {
    const real = s.clockMode === 'real' ? realClock(new Date(tick)) : null
    const phase = real ? real.phase : s.phase
    const now = real ? { day: real.day, min: real.min } : PHASE_CLOCK[s.phase]
    const msToStart = real ? real.msToStart : DEMO_MS_TO_START
    const set: Ctx['set'] = (k, v) => setS((p) => ({ ...p, [k]: v }))
    const requireIdentity: Ctx['requireIdentity'] = (reason, then) => {
      if (authLock.current) return
      if (s.signedOut) { openSheet({ kind: 'restore' }); return }
      if (s.guest.nickname && (!online || s.session)) return then()
      identityActionRevision.current++
      pending.current = then
      setStack((st) => [...st, { kind: 'identity', reason }])
    }
    const crewId = s.crewRef?.id
    const live = online && !!s.remote
    const crew: CrewView = !on('crew')
      ? { live: false, owner: null, name: '', code: null, members: [], requests: [], approveJoins: false, byId: {}, friendsFor: () => [], stepsSyncedMin: null }
      : live
      ? (() => {
          const members: Friend[] = s.remote!.members
            .filter((m) => m.id !== s.remote!.me && !m.pending)
            .map((m) => ({
              id: m.id,
              name: m.nickname ?? 'Gast',
              color: m.color,
              at: (m.location as Friend['at']) ?? null,
              seen: m.locationAt ? Math.max(0, Math.round((Date.now() - m.locationAt) / 60000)) : 0,
              steps: m.steps.find((x) => x.day === Math.max(0, Math.min(DAYS.length - 1, now.day)))?.total ?? 0,
            }))
          const plans = Object.fromEntries(s.remote!.members.map((m) => [m.id, m.plan]))
          const synced = s.remote!.members.flatMap((m) => m.steps.map((x) => x.syncedAt))
          return {
            live: true,
            owner: s.remote!.owner === s.remote!.me ? 'me' : (s.remote!.owner ?? null),
            name: s.crewRef!.name,
            code: s.crewRef!.code,
            members,
            requests: s.remote!.members.filter((m) => m.pending).map((m) => ({ id: m.id, name: m.nickname ?? 'Gast', color: m.color })),
            approveJoins: !!s.remote!.approveJoins,
            byId: Object.fromEntries(members.map((m) => [m.id, m])),
            friendsFor: (actId: string) => members.filter((m) => plans[m.id]?.includes(actId)).map((m) => m.id),
            stepsSyncedMin: synced.length ? Math.round((Date.now() - Math.max(...synced)) / 60000) : null,
          }
        })()
      : {
          live: false,
          owner: online ? null : 'me', // the demo crew is yours to try moderation
          name: online ? t('Noch keine Crew') : t('Demo-Crew'),
          code: null,
          members: online ? [] : FRIENDS,
          requests: [],
          approveJoins: false,
          byId: online ? {} : Object.fromEntries(FRIENDS.map((f) => [f.id, f])),
          friendsFor: online ? () => [] : demoFriendsFor,
          stepsSyncedMin: online ? null : 4,
        }

    // official and app notices come from the festival; community reports from the server when online
    // both kinds of server notices age from their fetch time and expire offline too (audit F10)
    const remoteUpdates: FestivalUpdate[] = ageSince(s.remoteReports, s.reportsFetchedAt, Date.now()).map((r) => ({
      id: r.id,
      source: r.source,
      title: r.title,
      place: r.place ?? undefined,
      poi: r.poi ?? undefined,
      ageMin: r.ageMin,
      validMin: r.validMin,
      severity: r.severity,
      confirms: r.confirms - (r.myVote === 'still' && !r.mine ? 1 : 0),
      fixedVotes: r.fixedVotes,
      mine: r.mine,
      phases: ['before', 'arrival', 'during', 'departure'],
    }))
    const official: FestivalUpdate[] = ageSince(s.announcements?.items ?? [], s.announcements?.fetchedAt ?? Date.now(), Date.now())
      .map((a) => ({
        id: a.id,
        source: 'official' as const,
        // the organizer's English version for English visitors, if there is one
        title: lang === 'en' && a.en ? a.en.title : a.title,
        body: (lang === 'en' && a.en ? a.en.body : a.body) ?? undefined,
        place: a.place ?? undefined,
        poi: a.poi ?? undefined,
        severity: a.severity,
        ageMin: a.ageMin,
        validMin: a.validMin ?? undefined,
        ...(a.actId ? { actId: a.actId } : {}),
        phases: ['before', 'arrival', 'during', 'departure', 'after'] as Phase[],
      }))
    const updates = online ? [...official, ...remoteUpdates, ...UPDATES.filter((u) => u.source === 'app')] : [...s.myUpdates, ...UPDATES]

    /** Queue a write locally first; it is sent now or as soon as the network is back. */
    const enqueue = (op: OutboxOp, sentMsg?: string) => {
      setS((p) => ({ ...p, outbox: [...p.outbox, op] }))
      sRef.current = { ...sRef.current, outbox: [...sRef.current.outbox, op] }
      queuedHere.current.set(op.id, false)
      // the success message waits for the server; until then the item shows as pending
      if (sentMsg) confirmations.current.set(op.id, sentMsg)
      if (!navigator.onLine) toast(t('Offline – wird gesendet, sobald du wieder Netz hast'))
      void flush()
    }

    const locOp = s.outbox.find((o) => o.kind === 'location')
    const pendingPrivacy = { location: locOp && locOp.kind === 'location' ? (locOp.share ? ('on' as const) : ('off' as const)) : null, steps: s.outbox.some((o) => o.kind === 'deleteSteps') }

    return {
      ...s,
      reminders: selectedReminders(s),
      reminderCount: reminderRequests.length,
      scheduledReminderCount: nativeReminders.status?.scheduled.filter(actual => reminderRequests.some(wanted => actual.actId === wanted.actId && actual.fireAt === wanted.fireAt)).length ?? 0,
      authBusy,
      deletionUncertain,
      here: hereFor(s.myPlace),
      pendingPrivacy,
      phase,
      msToStart,
      online,
      netOnline,
      crew,
      updates,
      // the link names the festival, so it opens the right one on any phone (audit F11)
      inviteLink: () => (s.crewRef && !s.crewRef.pending && s.crewRef.code ? `${publicAppUrl()}/?f=${encodeURIComponent(FESTIVAL.slug)}&join=${s.crewRef.code}` : null),
      deleteMessage: (id) => {
        const mark = () => setS((p) => ({ ...p, chat: p.chat.map((m) => (m.id === id ? { ...m, deleted: true, text: '' } : m)) }))
        if (!online) return mark()
        if (!crewId) return
        api.deleteMessage(crewId, id).then(() => (mark(), refresh()), fail)
      },
      flagMessage: async (id, reason) => {
        const mark = (hidden: boolean) => setS((p) => ({ ...p, chat: p.chat.map((m) => (m.id === id ? { ...m, flaggedByMe: true, hidden: m.hidden || hidden } : m)) }))
        if (!online) { mark(true); return }
        if (!crewId) throw new Error(t('Etwas ist schiefgelaufen'))
        const r = await api.flagMessage(crewId, id, reason)
        mark(r.hidden)
      },
      removeMember: (id) => {
        if (!online || !crewId) return toast(t('Im Demo-Modus können keine Mitglieder entfernt werden'))
        api.removeMember(crewId, id).then(({ code }) => {
          // the old invite link no longer works – also not for a new profile of the same person (audit F05)
          setS((p) => ({ ...p, crewRef: p.crewRef && { ...p.crewRef, code } }))
          toast(t('Entfernt · neuer Einladungscode {code}', { code }))
          refresh()
        }, fail)
      },
      approveMember: (id) => {
        if (!crewId) return
        api.approveMember(crewId, id).then(() => {
          toast(t('Beitritt freigegeben'))
          refresh()
        }, fail)
      },
      setApproveJoins: (v) => {
        if (!crewId) return
        api.setApproveJoins(crewId, v).then(() => {
          setS((p) => ({ ...p, remote: p.remote && { ...p.remote, approveJoins: v } }))
          toast(v ? t('Neue Mitglieder brauchen jetzt deine Freigabe') : t('Mit dem Code kann jetzt jede:r direkt beitreten'))
        }, fail)
      },
      renewCode: () => {
        if (!crewId) return
        api.renewCode(crewId).then(({ code }) => {
          setS((p) => ({ ...p, crewRef: p.crewRef && { ...p.crewRef, code } }))
          toast(t('Neuer Code {code} · der alte Link gilt nicht mehr', { code }))
        }, fail)
      },
      createCrew: async (name) => {
        try {
          const c = await api.createCrew(name)
          setS((p) => ({ ...p, crewRef: c }))
          sRef.current = { ...sRef.current, crewRef: c }
          await refresh()
          toast(t('Crew „{name}“ gegründet', { name: c.name }))
        } catch (e) {
          fail(e)
        }
      },
      joinCrew: async (code) => {
        const ownerToken = sRef.current.session?.token
        const epoch = authEpoch.current
        try {
          const c = await api.joinCrew(code)
          if (authLock.current || authEpoch.current !== epoch || sRef.current.session?.token !== ownerToken) return
          setS((p) => ({ ...p, crewRef: c, pendingJoin: p.pendingJoin === code ? null : p.pendingJoin }))
          sRef.current = { ...sRef.current, crewRef: c, pendingJoin: sRef.current.pendingJoin === code ? null : sRef.current.pendingJoin }
          await refresh()
          toast(c.pending ? t('Anfrage gesendet – wer „{name}“ verantwortet, gibt dich frei', { name: c.name }) : t('Willkommen bei „{name}“', { name: c.name }))
        } catch (e) {
          fail(e)
        }
      },
      leaveCrew: async () => {
        if (!crewId) return
        try {
          await api.leaveCrew(crewId)
          setS((p) => ({ ...p, crewRef: null, remote: null, chat: [], meetups: [], declined: [] }))
          toast(t('Crew verlassen'))
        } catch (e) {
          fail(e)
        }
      },
      restore: async (code) => {
        if (authLock.current) return false
        beginAuth()
        setToken(null)
        try {
          const g = await api.restore(code, sRef.current.outbox.length ? sRef.current.guest.id : undefined)
          // read the restored profile before switching sessions: switching starts the plan upload,
          // which would otherwise overwrite the saved plan with this device's (often empty) one
          // Use this request's token without changing the token of an active outbox flush.
          const me = await api.me(g.token)
          const p = sRef.current
          const sameOwner = p.guest.id === g.id
          const crewRef = (sameOwner && me.crews.find((c) => c.id === p.crewRef?.id)) || me.crews[0] || null
          const sameCrew = sameOwner && p.crewRef?.id === crewRef?.id
          const next = {
            ...(sameOwner ? p : fresh()),
            signedOut: false,
            session: { id: g.id, token: g.token },
            crewRef,
            remote: null,
            outbox: sameOwner ? p.outbox : [],
            outboxSent: sameOwner ? p.outboxSent : [],
            chat: sameCrew ? p.chat : [],
            meetups: sameCrew ? p.meetups : [],
            declined: sameCrew ? p.declined : [],
            plan: sameOwner ? p.plan : me.plan,
            guest: { id: g.id, nickname: g.nickname, color: g.color, secured: 'code' as const, recoveryCode: code.trim().toUpperCase() },
          }
          if (!sameOwner) await cancelNativeReminders()
          await persistIdentity(next)
          if (!sameOwner) {
            sharedBefore.current = next.shareLocation
            stepsBefore.current = next.stepsOptIn
            queuedHere.current.clear()
            confirmations.current.clear()
          }
          cursor.current = { crewId: '', at: 0, polls: 0 }
          setToken(g.token)
          sRef.current = next
          setState(next)
          toast(t('Profil wiederhergestellt'))
          return true
        } catch (e) {
          if (!failedSession.current) setToken(sRef.current.session?.token ?? null) // the restore did not complete: keep the current profile
          fail(e)
          return false
        } finally { endAuth() }
      },
      logout: async () => {
        const p = sRef.current
        if (authLock.current || !p.session) return false
        if (!p.guest.secured) { toast(t('Sichere zuerst dein Profil mit einem Wiederherstellungscode')); return false }
        if (p.outbox.length) { toast(t('Sende zuerst die wartenden Änderungen')); return false }
        beginAuth()
        const token = p.session.token
        setToken(null)
        try {
          await cancelNativeReminders()
          const next = { ...p, reminders: isNativeApp || p.reminderPreferences.automatic ? {} : p.reminders, reminderPreferences: { ...p.reminderPreferences, automatic: false }, session: null, signedOut: true, remote: null, guest: { ...p.guest, recoveryCode: undefined } }
          await persistIdentity(next)
          sRef.current = next
          setState(next)
          pending.current = null
          queuedHere.current.clear()
          confirmations.current.clear()
          setStack([])
          setTabRaw('home')
          try {
            await api.logout(token)
            toast(t('Abgemeldet'))
          } catch (e) {
            toast(e instanceof ApiError && e.status === 401 ? t('Abgemeldet') : t('Auf diesem Gerät abgemeldet. Die Serversitzung konnte nicht widerrufen werden; eine Wiederherstellung mit Code ersetzt sie.'))
          }
          return true
        } catch (e) { if (!failedSession.current) setToken(sRef.current.session?.token ?? null); fail(e); return false }
        finally { endAuth() }
      },
      deleteProfile: async () => {
        if (authLock.current) return
        beginAuth()
        setToken(null)
        try {
          // every local copy of an identity goes: the state of each festival this browser visited, and the
          // server profile behind each session found there (audit F12)
          const keys = Object.keys(localStorage).filter((k) => k === LEGACY_KEY || k.startsWith(LEGACY_KEY + ':'))
          const profiles = keys.flatMap(k => {
            const state = JSON.parse(localStorage.getItem(k) ?? '{}') as Partial<Persisted>
            return state.guest?.id && (state.session || state.signedOut) ? [{ id: state.guest.id, token: state.session?.token }] : []
          })
          // Native credentials and the current session override stale legacy aliases by ID.
          profiles.push(...nativeSessionCredentials())
          if (sRef.current.session) profiles.push(sRef.current.session)
          else if (sRef.current.signedOut) profiles.push({ id: sRef.current.guest.id, token: undefined })
          await cancelNativeReminders(true)
          await deleteProfiles(localStorage, profiles, token => api.deleteMe(token))
          await clearSecureSessions()
          setToken(null)
          for (const k of keys) localStorage.removeItem(k)
          localStorage.removeItem(DELETION_KEY)
          localStorage.removeItem(DELETION_PENDING_KEY)
          setDeletionUncertain(false)
          const next = fresh()
          sharedBefore.current = next.shareLocation
          stepsBefore.current = next.stepsOptIn
          queuedHere.current.clear()
          confirmations.current.clear()
          sRef.current = next
          setState(next)
          setStack([])
          setTabRaw('home')
          toast(t('Profil und alle Daten gelöscht'))
        } catch (e) {
          setToken(sRef.current.session?.token ?? null)
          if (e instanceof Error && e.message === 'Restore required before deletion') toast(t('Stelle dein Profil mit dem Wiederherstellungscode wieder her'))
          else fail(e)
          try { setDeletionUncertain(hasUncertainDeletion(localStorage)) } catch { setDeletionUncertain(true) }
        } finally { endAuth() }
      },
      clearLocalProfileData: async () => {
        if (authLock.current || !deletionUncertain) return
        beginAuth()
        setToken(null)
        try {
          await cancelNativeReminders(true)
          await clearSecureSessions()
          for (const key of Object.keys(localStorage)) {
            if (key === LEGACY_KEY || key.startsWith(LEGACY_KEY + ':') || key.startsWith('realm.session.pending:')) localStorage.removeItem(key)
          }
          localStorage.removeItem(DELETION_KEY)
          localStorage.removeItem(DELETION_PENDING_KEY)
          setDeletionUncertain(false)
          const next = fresh()
          sharedBefore.current = next.shareLocation
          stepsBefore.current = next.stepsOptIn
          queuedHere.current.clear()
          confirmations.current.clear()
          pending.current = null
          sRef.current = next
          setState(next)
          setStack([])
          setTabRaw('home')
          toast(t('Gerätedaten entfernt; Serverlöschung bleibt unbestätigt'))
        } catch { setSessionFailure(true) }
        finally { endAuth() }
      },
      tab,
      setTab,
      now,
      sheet: stack[stack.length - 1] ?? null,
      sheetStack: stack,
      openSheet,
      closeSheet,
      toast,
      toastMsg,
      focusPoi,
      setFocusPoi,
      scrollTopSignal,
      set,
      toggleFav: (id) => {
        const inPlan = s.plan.includes(id)
        setS((p) => ({ ...p, plan: inPlan ? p.plan.filter((x) => x !== id) : [...p.plan, id] }))
        toast(inPlan ? t('{artist} aus deinem Plan entfernt', { artist: actById[id].artist }) : t('{artist} ist in deinem Plan', { artist: actById[id].artist }), {
          label: t('Rückgängig'),
          run: () => setS((p) => ({ ...p, plan: inPlan ? [...p.plan, id] : p.plan.filter((x) => x !== id) })),
        })
      },
      setAttended: (id, v) => setS((p) => ({ ...p, attended: { ...p.attended, [id]: v } })),
      resolve: (key, keep, all) => {
        setS((p) => ({
          ...p,
          plan: p.plan.filter((x) => !all.includes(x) || keep.includes(x)),
          resolved: { ...p.resolved, [key]: keep.join(',') },
        }))
        toast(keep.length > 1 ? 'Hopping geplant – beide bleiben im Plan' : t('Entschieden: {artist}', { artist: actById[keep[0]].artist }))
      },
      toggleReminder: (id) => {
        if (sRef.current.reminderPreferences.automatic && !sRef.current.plan.includes(id)) {
          toast(t('Füge diesen Act deinem Plan hinzu, um ihn automatisch erinnern zu lassen.'))
          return
        }
        if (isNativeApp) { void nativeReminders.toggle(id); return }
        // the latest state, not this render's: two quick taps must switch on and off again
        const on = !selectedReminders(sRef.current)[id]
        sRef.current = { ...sRef.current, reminders: { ...sRef.current.reminders, [id]: on } }
        setS((p) => ({ ...p, reminders: { ...p.reminders, [id]: on } }))
        if (on && 'Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {})
        toast(on ? t('Erinnerung {minutes} Min. vorher · nur solange Realm geöffnet ist', { minutes: sRef.current.reminderPreferences.minutes }) : t('Erinnerung entfernt'))
      },
      setReminderPreferences: (automatic, minutes) => {
        const preferences = normalizeReminderPreferences({ automatic, minutes })
        if (isNativeApp) { void nativeReminders.configure(preferences); return }
        if (!changeReminderPreferences(preferences)) {
          toast(t('Erinnerung nicht gespeichert: Speicher des Geräts voll oder gesperrt.'))
          return
        }
        if (automatic && 'Notification' in window && Notification.permission === 'default') {
          void Notification.requestPermission().catch(() => {})
        }
      },
      nativeReminders,
      setPhase: (phase) => setS((p) => ({ ...p, phase, clockMode: 'demo' })),
      setNickname: async (nickname, color) => {
        const actionRevision = identityActionRevision.current
        const action = pending.current
        if (online) {
          try {
            if (s.session) await api.updateMe(nickname, color)
            else await ensureSession(nickname, color)
          } catch (e) {
            return fail(e)
          }
        }
        setS((p) => ({ ...p, guest: { ...p.guest, nickname, color } }))
        if (actionRevision !== identityActionRevision.current) return
        pending.current = null
        setStack((st) => st.filter((x) => x?.kind !== 'identity'))
        if (action) {
          const token = sRef.current.session?.token
          setTimeout(() => {
            if (identityActionRevision.current === actionRevision && !authLock.current && !sRef.current.signedOut && sRef.current.session?.token === token) action()
          }, 280)
        }
      },
      secure: async (how) => {
        if (authLock.current) return undefined
        beginAuth()
        try {
          const code = online && how === 'code' ? (await api.recovery()).code : how === 'code' ? Array.from({ length: 4 }, () => rid().slice(0, 4).toUpperCase()).join('-') : undefined
          const next = { ...sRef.current, guest: { ...sRef.current.guest, secured: how, recoveryCode: code } }
          await persistIdentity(next)
          sRef.current = next
          setState(next)
          return code
        } catch (e) { fail(e); return undefined }
        finally { endAuth() }
      },
      requireIdentity,
      addMeetup: (m) => {
        if (online) {
          if (!crewId) return toast(t('Gründe zuerst eine Crew oder tritt einer bei'))
          const op: OutboxOp = { id: opId('mt'), kind: 'meetup', crewId, data: { place: m.place, poi: m.poi, actId: m.actId, day: m.day, min: m.min, note: m.note } }
          setS((p) => ({ ...p, meetups: [...p.meetups, { ...m, id: op.id, going: ['me'], createdBy: 'me' }] }))
          return enqueue(op, t('Meetup erstellt – deine Crew sieht es gleich'))
        }
        const id = 'm' + rid()
        setS((p) => ({ ...p, meetups: [...p.meetups, { ...m, id, going: ['me'], createdBy: 'me' }] }))
        toast(t('Meetup erstellt – deine Crew wurde benachrichtigt'))
      },
      rsvp: (id, going) =>
        requireIdentity(t('Damit deine Crew sieht, wer kommt.'), () => {
          if (online) enqueue({ id: opId('rs'), kind: 'rsvp', meetupId: id, going })
          setS((p) => ({
            ...p,
            meetups: p.meetups.map((m) => (m.id === id ? { ...m, going: going ? [...new Set([...m.going, 'me'])] : m.going.filter((x) => x !== 'me') } : m)),
            declined: going ? p.declined.filter((x) => x !== id) : [...new Set([...p.declined, id])],
          }))
          toast(going ? t('Du bist dabei') : t('Abgesagt'))
        }),
      vote: (id, v) =>
        requireIdentity(t('Bestätigungen helfen allen – dafür brauchst du nur einen Namen.'), () => {
          if (online && s.remoteReports.some((r) => r.id === id)) enqueue({ id: opId('vo'), kind: 'vote', reportId: id, vote: v })
          setS((p) => ({ ...p, votes: { ...p.votes, [id]: v } }))
          toast(v === 'still' ? t('Danke – als weiterhin gültig bestätigt') : t('Danke – als behoben gemeldet'))
        }),
      report: (u) => {
        if (online) {
          return enqueue({ id: opId('r'), kind: 'report', data: { title: u.title, place: u.place, poi: u.poi, severity: u.severity === 'critical' ? 'warning' : u.severity } }, t('Meldung veröffentlicht · läuft in 60 Min. ab'))
        }
        const nu: FestivalUpdate = { ...u, id: 'r' + rid(), ageMin: 0, source: 'unconfirmed', phases: ['before', 'arrival', 'during', 'departure'], validMin: 60, confirms: 1 }
        setS((p) => ({ ...p, myUpdates: [nu, ...p.myUpdates] }))
        toast(t('Meldung veröffentlicht · läuft in 60 Min. ab'))
      },
      sendChat: (text) => {
        if (online) {
          if (!crewId) return toast(t('Gründe zuerst eine Crew oder tritt einer bei'))
          const op: OutboxOp = { id: opId('m'), kind: 'message', crewId, text, at: Date.now() }
          setS((p) => ({ ...p, chat: [...p.chat, { id: op.id, from: 'me', text, min: minuteOfDay(op.at), pending: true }] }))
          return enqueue(op)
        }
        setS((p) => ({ ...p, chat: [...p.chat, { id: 'c' + rid(), from: 'me', text, min: now.min }] }))
      },
      reset: () => {
        if (authLock.current) return
        beginAuth()
        void cancelNativeReminders().then(() => {
          localStorage.removeItem(storageKey())
          const next = fresh()
          sRef.current = next
          setState(next)
          setStack([])
          setTabRaw('home')
        }).catch(fail).finally(endAuth)
      },
    }
  }, [s, tick, tab, stack, toastMsg, focusPoi, scrollTopSignal, openSheet, closeSheet, setTab, toast, fail, refresh, ensureSession, flush, netOnline, authBusy, deletionUncertain, nativeReminders])

  if (sessionFailure) return <div className="stagewrap"><div className="card" role="alert"><h1>{t('Sitzung nicht verfügbar')}</h1><p>{t('Entsperre dein iPhone und versuche es erneut. Deine gespeicherten Daten werden nicht zurückgesetzt.')}</p><button className="btn primary" onClick={() => location.reload()}>{t('Erneut versuchen')}</button></div></div>
  return <C.Provider value={value}><div style={{ display: 'contents' }} inert={authBusy || undefined}>{children}</div>{authBusy && <div role="status" aria-live="polite" style={{ position: 'fixed', inset: 0, zIndex: 10000, display: 'grid', placeItems: 'center', background: '#0a0a0dee' }}><p>{t('Sitzung wird gesichert …')}</p></div>}</C.Provider>
}

/** Groups overlapping planned acts per day into conflict clusters. */
export function conflictClusters(plan: string[], day: number, resolved: Record<string, string>) {
  const acts = plan.map((id) => actById[id]).filter((a) => a && a.day === day && !a.change?.cancelled).sort((a, b) => a.start - b.start)
  const clusters: (typeof ACTS)[] = []
  let cur: typeof ACTS = []
  let curEnd = -1
  for (const a of acts) {
    // an act joins a cluster only if it overlaps every act in it (tolerating 10 min of walking time)
    if (cur.length && a.start < curEnd - 10) {
      cur.push(a)
      curEnd = Math.min(curEnd, a.end)
    } else {
      if (cur.length > 1) clusters.push(cur)
      cur = [a]
      curEnd = a.end
    }
  }
  if (cur.length > 1) clusters.push(cur)
  return clusters
    .map((c) => ({ key: c.map((a) => a.id).sort().join('|'), acts: c, start: Math.min(...c.map((a) => a.start)), end: Math.max(...c.map((a) => a.end)) }))
    .filter((c) => !resolved[c.key])
}

/** Meetups disappear 30 minutes after they started. */
export function isMeetupActive(m: Meetup, now: { day: number; min: number }) {
  return m.day > now.day || (m.day === now.day && m.min + 30 >= now.min)
}
