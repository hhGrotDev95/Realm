import type { MapPlan } from './map/plan'
// Thin client for the Realm API (worker/). Without VITE_API_URL the app runs in demo mode.
import type { FestivalBundle, Poi, TimetableChange } from './data'
import { solve } from './pow'
import { REQUEST_TIMEOUT_MS } from './sync'

export const API_URL: string | undefined = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') || undefined
export const online = !!API_URL

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    /** the parsed error body, e.g. the row errors of a refused import (422) */
    public data?: unknown,
  ) {
    super(message)
  }
}

let token: string | null = null
const requests = new Map<AbortController, string>()
export const setToken = (t: string | null) => {
  if (token !== t) for (const [controller, owner] of requests) if (owner === token) controller.abort()
  token = t
}

/** The tenant: every festival-scoped request carries its slug in X-Festival. */
let festival: string | null = null
export const setFestival = (slug: string) => {
  festival = slug
}
const festivalHeader = (): Record<string, string> => (festival ? { 'X-Festival': festival } : {})

async function call<T>(method: string, path: string, body?: unknown, authToken = token): Promise<T> {
  if (!API_URL) throw new ApiError(0, 'Kein Server konfiguriert')
  let res: Response
  const controller = new AbortController()
  let timedOut = false
  const timeout = setTimeout(() => { timedOut = true; controller.abort() }, REQUEST_TIMEOUT_MS)
  if (authToken) requests.set(controller, authToken)
  try {
    res = await fetch(API_URL + path, {
      method,
      headers: { ...festivalHeader(), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(authToken ? { Authorization: 'Bearer ' + authToken } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      // a hanging request gives up and counts as a network error, so it is retried and never blocks the outbox
      signal: controller.signal,
    })
    if (res.status === 204) return undefined as T
    const data = await readJson<T>(res)
    if (controller.signal.aborted) throw new ApiError(0, 'Sitzung gewechselt')
    return data
  } catch (e) {
    if (e instanceof ApiError) throw e
    throw new ApiError(0, timedOut ? 'Server antwortet nicht – wird später erneut versucht' : 'Keine Verbindung – bitte später erneut versuchen')
  } finally {
    clearTimeout(timeout)
    requests.delete(controller)
  }
}

/** A body that cannot be read (e.g. cut off by a lost connection) is a network error, never an empty success. */
async function readJson<T>(res: Response): Promise<T> {
  let data: unknown
  try {
    data = await res.json()
  } catch {
    if (res.ok) throw new ApiError(0, 'Antwort unvollständig – bitte später erneut versuchen')
    data = {}
  }
  if (!res.ok) throw new ApiError(res.status, (data as { error?: string }).error ?? 'Fehler ' + res.status, data)
  return data as T
}

export interface RemoteMember {
  id: string
  nickname: string | null
  color: string
  sharing: boolean
  location: string | null
  locationAt: number | null
  plan: string[]
  steps: { day: number; total: number; syncedAt: number }[]
  /** a join request, visible to the owner only (audit F05) */
  pending?: boolean
}
export interface RemoteMeetup {
  id: string
  createdBy: string
  place: string
  poi: string | null
  actId: string | null
  day: number
  min: number
  note: string
  going: string[]
  declined: string[]
}
export interface RemoteMessage {
  id: string
  from: string
  text: string | null
  at: number
  moderationReason?: string | null
  deleted?: boolean
  hidden?: boolean
  flaggedByMe?: boolean
}
export interface CrewState {
  pending?: false
  crew: { id: string; name: string; code: string; approveJoins: boolean }
  owner: string
  me: string
  serverTime: number
  members: RemoteMember[]
  messages: RemoteMessage[]
  meetups: RemoteMeetup[]
}
export type FlagReason = { category: 'spam' | 'harassment' | 'hate' | 'illegal' | 'other'; detail?: string }
export type ModerationFlag = { category: string; detail: string; at: number }
export interface RemoteReport {
  id: string
  title: string
  place: string | null
  poi: string | null
  severity: 'info' | 'warning'
  /** official only when the organizer verified it (audit F06) */
  source: 'official' | 'confirmed' | 'unconfirmed'
  /** how many people reported it: the reporter plus others who said it is still true */
  confirms: number
  /** others who said it is fixed – shown, but only the reporter, the organizer or time end a report */
  fixedVotes: number
  mine: boolean
  myVote: 'still' | 'fixed' | null
  ageMin: number
  validMin: number
}
export interface Announcement {
  id: string
  title: string
  body: string | null
  place: string | null
  poi: string | null
  severity: 'info' | 'warning' | 'critical'
  ageMin: number
  validMin: number | null
  en?: { title: string; body: string | null }
  /** set when the announcement was prepared from a timetable change of this act */
  actId?: string
}
export interface PublicMessage {
  id: string
  from: string
  name: string
  color: string
  text: string | null
  at: number
  moderationReason?: string | null
  deleted?: boolean
  hidden?: boolean
  flaggedByMe?: boolean
}
export type Session = { id: string; token: string; nickname: string | null; color: string }
/** `pending`: the join request waits for the owner; the code stays hidden until then */
type CrewRef = { id: string; name: string; code: string; pending?: boolean }
/** what a member waiting for approval gets instead of the crew */
export type CrewPending = { pending: true; crew: { id: string; name: string; code: string } }

export const api = {
  festivals: () => call<{ slug: string; name: string; location: string | null }[]>('GET', '/api/festivals'),
  festival: (slug: string) => call<FestivalBundle>('GET', `/api/festivals/${encodeURIComponent(slug)}`),
  /** behind a busy shared network the server asks for a small proof of work first (audit F08) */
  createGuest: async (nickname: string | null, color: string) => {
    try {
      return await call<Session>('POST', '/api/guests', { nickname, color })
    } catch (e) {
      const ch = e instanceof ApiError && e.status === 429 ? (e.data as { challenge?: { id: string; bits: number } } | undefined)?.challenge : undefined
      if (!ch) throw e
      return call<Session>('POST', '/api/guests', { nickname, color, challenge: { id: ch.id, nonce: await solve(ch.id, ch.bits) } })
    }
  },
  me: (authToken?: string) => call<{ id: string; nickname: string | null; color: string; secured: boolean; crews: CrewRef[]; plan: string[] }>('GET', '/api/me', undefined, authToken),
  updateMe: (nickname: string, color: string) => call('PATCH', '/api/me', { nickname, color }),
  deleteMe: (authToken?: string) => call<void>('DELETE', '/api/me', undefined, authToken),
  logout: (authToken: string) => call<void>('POST', '/api/me/logout', undefined, authToken),
  recovery: () => call<{ code: string }>('POST', '/api/me/recovery'),
  restore: (code: string, expectedId?: string) => call<Session>('POST', '/api/restore', { code, expectedId }, null),
  setPlan: (acts: string[]) => call('PUT', '/api/me/plan', { acts }),
  deleteSteps: () => call<void>('DELETE', '/api/me/steps'),
  createCrew: (name: string) => call<CrewRef>('POST', '/api/crews', { name }),
  joinCrew: (code: string) => call<CrewRef>('POST', '/api/crews/join', { code }),
  leaveCrew: (id: string) => call<void>('POST', `/api/crews/${id}/leave`),
  crew: (id: string, since?: number) => call<CrewState | CrewPending>('GET', `/api/crews/${id}${since ? `?since=${since}` : ''}`),
  setLocation: (id: string, share: boolean, location: string | null) => call('PUT', `/api/crews/${id}/location`, { share, location }),
  deleteMessage: (crewId: string, id: string) => call<void>('DELETE', `/api/crews/${crewId}/messages/${id}`),
  flagMessage: (crewId: string, id: string, reason: FlagReason) => call<{ hidden: boolean }>('POST', `/api/crews/${crewId}/messages/${id}/flag`, reason),
  removeMember: (crewId: string, guestId: string) => call<{ code: string }>('DELETE', `/api/crews/${crewId}/members/${guestId}`),
  approveMember: (crewId: string, guestId: string) => call<void>('POST', `/api/crews/${crewId}/members/${guestId}/approve`),
  setApproveJoins: (crewId: string, approveJoins: boolean) => call<{ approveJoins: boolean }>('PATCH', `/api/crews/${crewId}`, { approveJoins }),
  renewCode: (crewId: string) => call<{ code: string }>('POST', `/api/crews/${crewId}/code`),
  sendMessage: (crewId: string, text: string, id?: string) => call<RemoteMessage>('POST', `/api/crews/${crewId}/messages`, { id, text }),
  createMeetup: (crewId: string, m: { id?: string; place: string; poi?: string; actId?: string; day: number; min: number; note: string }) => call<RemoteMeetup>('POST', `/api/crews/${crewId}/meetups`, m),
  rsvp: (id: string, going: boolean) => call('PUT', `/api/meetups/${id}/rsvp`, { going }),
  reports: () => call<RemoteReport[]>('GET', '/api/reports'),
  announcements: () => call<Announcement[]>('GET', '/api/announcements'),
  timetableChanges: () => call<TimetableChange[]>('GET', '/api/timetable/changes'),
  report: (r: { id?: string; title: string; place?: string; poi?: string; severity: 'info' | 'warning' }) => call<RemoteReport>('POST', '/api/reports', r),
  vote: (id: string, kind: 'still' | 'fixed') => call('PUT', `/api/reports/${id}/vote`, { kind }),
  festivalChat: (since?: number) => call<{ serverTime: number; messages: PublicMessage[] }>('GET', '/api/festival-chat' + (since ? `?since=${since}` : '')),
  postFestivalChat: (text: string, id?: string) => call<PublicMessage>('POST', '/api/festival-chat', { id, text }),
  deleteFestivalChat: (id: string) => call<void>('DELETE', `/api/festival-chat/${id}`),
  flagReport: (id: string, reason: FlagReason) => call<void>('POST', `/api/reports/${id}/flag`, reason),
  moderation: () => call<{ kind: string; targetId: string; action: string; reason: string; at: number }[]>('GET', '/api/me/moderation'),
  flagFestivalChat: (id: string, reason: FlagReason) => call<{ hidden: boolean }>('POST', `/api/festival-chat/${id}/flag`, reason),
  /** Anonymous FAQ-bot statistics for the organizer (no session needed). */
  faqEvent: (e: { kind: 'hit'; faqId: string } | { kind: 'miss'; question: string }) => call<void>('POST', '/api/faq/events', e),
}

/** Network trouble (or an overloaded server) is worth retrying; validation errors are not. */
export const retryable = (e: unknown) => e instanceof ApiError && (e.status === 0 || e.status === 429 || e.status >= 500)

export type OutboxOp =
  | { id: string; kind: 'message'; crewId: string; text: string; at: number }
  | { id: string; kind: 'meetup'; crewId: string; data: { place: string; poi?: string; actId?: string; day: number; min: number; note: string } }
  | { id: string; kind: 'rsvp'; meetupId: string; going: boolean }
  | { id: string; kind: 'vote'; reportId: string; vote: 'still' | 'fixed' }
  | { id: string; kind: 'report'; data: { title: string; place?: string; poi?: string; severity: 'info' | 'warning' } }
  // privacy decisions: queued with priority and kept until the server confirms them (audit F02)
  | { id: string; kind: 'location'; crewId: string; share: boolean; location: string | null }
  | { id: string; kind: 'deleteSteps' }

/** Ops that carry a privacy decision; only the newest one per target matters. */
export const privacyKey = (op: OutboxOp) => (op.kind === 'location' ? `location:${op.crewId}` : op.kind === 'deleteSteps' ? 'deleteSteps' : null)

export function execute(op: OutboxOp): Promise<unknown> {
  switch (op.kind) {
    case 'message':
      return api.sendMessage(op.crewId, op.text, op.id)
    case 'meetup':
      return api.createMeetup(op.crewId, { ...op.data, id: op.id })
    case 'rsvp':
      return api.rsvp(op.meetupId, op.going)
    case 'vote':
      return api.vote(op.reportId, op.vote)
    case 'report':
      return api.report({ ...op.data, id: op.id })
    case 'location':
      return api.setLocation(op.crewId, op.share, op.location)
    case 'deleteSteps':
      return api.deleteSteps()
  }
}

const rand = () => Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => (b % 36).toString(36)).join('')
export const opId = (prefix: string) => `${prefix}_${rand()}`

export interface AdminFaq {
  id: string
  question: string
  answer: string
  category: string
  keywords: string
  source: string | null
  status: 'draft' | 'published'
  sort: number
  updatedAt: number
  en?: { question: string; answer: string; keywords?: string }
}

export interface Analytics {
  minGroup: number
  profiles: number
  acts: { id: string; plans: number }[]
  withheldActs: number
  community: { crews: number; members: number; messages: number; meetups: number; reports: number; steps: number }
  faq: { hits: { id: string; question: string; n: number }[]; misses: { question: string; n: number; last: number }[] }
}

export interface PlanImpact {
  minGroup: number
  visitorsLosing: number | null
  visitorsFollowing: number | null
  acts: { id: string; artist: string; day: number; start: number; plans: number; movedTo: string | null }[]
}

export interface ImportResult {
  dryRun: boolean
  mode: 'merge' | 'replace'
  written: boolean
  snapshotId?: string | null
  summary: { rows: number; created: number; updated: number; unchanged: number; removed: number; stagesCreated: number }
  /** replace with removed acts only: synced plans affected; a count of null means 1 to minGroup − 1 */
  plans?: PlanImpact | null
  errors: { row: number; message: string }[]
  warnings: { row: number; message: string }[]
}

export type Readiness = { id: string; ok: boolean; text: string; kind: 'data' | 'confirm' }
export type AdminLogin = { token: string; mfa: 'verify' | 'setup'; name: string; role: 'platform' | 'organizer' }
export type AdminMe = { id: string; name: string; email: string | null; role: 'platform' | 'organizer'; totp: boolean; mfa: boolean; personal: boolean; festivals: string[] }

/** Organizer sign-in (audit F01): password, then the authenticator code; invitations create accounts. */
export const authApi = {
  login: (email: string, password: string) => adminApi('').raw<AdminLogin>('POST', '/api/auth/login', { email, password }),
  totp: (token: string, code: string) => adminApi(token).raw<{ ok: true }>('POST', '/api/auth/totp', { code }),
  accept: (invite: string, name: string, password: string) => adminApi('').raw<AdminLogin>('POST', '/api/auth/accept', { token: invite, name, password }),
}

/** Organizer endpoints; the admin token is passed explicitly and never stored with the guest session. */
export type MapDraft = { revision: string; updatedAt: number; baseRevision: number; content: unknown }
export const adminApi = (adminToken: string) => {
  const req = async <T,>(method: string, path: string, body?: unknown): Promise<T> => {
    if (!API_URL) throw new ApiError(0, 'Kein Server konfiguriert')
    let res: Response
    try {
      res = await fetch(API_URL + path, {
        method,
        headers: { ...festivalHeader(), ...(adminToken ? { Authorization: 'Bearer ' + adminToken } : {}), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
        // imports and images take longer than app requests
        signal: AbortSignal.timeout(4 * REQUEST_TIMEOUT_MS),
      })
    } catch (e) {
      throw new ApiError(0, e instanceof DOMException && e.name === 'TimeoutError' ? 'Server antwortet nicht' : 'Keine Verbindung zum Server')
    }
    if (res.status === 204) return undefined as T
    return readJson<T>(res)
  }
  return {
    raw: req,
    check: () => req<{ ok: true }>('GET', '/api/admin/session'),
    me: () => req<AdminMe>('GET', '/api/admin/me'),
    logout: () => req<void>('POST', '/api/admin/logout'),
    totpSetup: () => req<{ secret: string; uri: string }>('POST', '/api/admin/totp/setup'),
    totpEnable: (code: string) => req<{ ok: true }>('POST', '/api/admin/totp/enable', { code }),
    sessions: () => req<{ id: string; createdAt: number; lastSeen: number; expiresAt: number; agent: string | null; current: boolean }[]>('GET', '/api/admin/sessions'),
    revokeSession: (id: string) => req<void>('DELETE', `/api/admin/sessions/${id}`),
    invite: (email: string, festival: string) => req<{ token: string; email: string; expiresAt: number }>('POST', '/api/admin/invites', { email, festival }),
    accounts: (festival: string) => req<{ id: string; name: string; email: string; role: string; totp: boolean; disabled: boolean }[]>('GET', `/api/admin/accounts?festival=${encodeURIComponent(festival)}`),
    removeAccess: (id: string, festival: string) => req<void>('DELETE', `/api/admin/accounts/${id}/festivals/${festival}`),
    audit: (festival: string) => req<{ by: string; festival: string | null; action: string; status: number; reason: string | null; at: number }[]>('GET', `/api/admin/audit?festival=${encodeURIComponent(festival)}`),
    festivals: () => req<{ slug: string; name: string; status: string }[]>('GET', '/api/admin/festivals'),
    bundle: (slug: string) => req<FestivalBundle>('GET', `/api/festivals/${encodeURIComponent(slug)}?editor=map`),
    // reads go through the admin token too, so drafts work
    announcements: () => req<Announcement[]>('GET', '/api/announcements'),
    timetableChanges: () => req<TimetableChange[]>('GET', '/api/timetable/changes'),
    createFestival: (f: { name: string; slug?: string; location?: string; startDate: string; days: number }) => req<{ slug: string; name: string; status: string }>('POST', '/api/admin/festivals', f),
    setLegal: (slug: string, l: { imprint?: string | null; privacy?: string | null; minAge?: number }) => req<{ imprint: string | null; privacy: string | null; minAge: number }>('PUT', `/api/admin/festivals/${slug}/legal`, l),
    setPlatformLegal: (l: { imprint?: string | null; privacy?: string | null }) => req<{ imprint: string | null; privacy: string | null }>('PUT', '/api/admin/platform/legal', l),
    readiness: (slug: string) => req<{ checks: Readiness[] }>('GET', `/api/admin/festivals/${slug}/readiness`),
    updateFestival: (slug: string, f: { name?: string; location?: string; status?: 'draft' | 'published' | 'archived'; confirm?: string[]; timezone?: string }) => req<{ slug: string; name: string; status: string }>('PATCH', `/api/admin/festivals/${slug}`, f),
    setStages: (slug: string, stages: { id?: string; name: string; color?: string; vibe?: string }[]) => req<{ stages: { id: string; name: string; color: string }[] }>('PUT', `/api/admin/festivals/${slug}/stages`, { stages }),
    importTimetable: (slug: string, body: { mode: 'merge' | 'replace'; dryRun: boolean; rows: unknown[] }) => req<ImportResult>('POST', `/api/admin/festivals/${slug}/import`, body),
    faq: (slug: string) => req<AdminFaq[]>('GET', `/api/admin/festivals/${slug}/faq`),
    saveFaq: (slug: string, f: Omit<AdminFaq, 'updatedAt' | 'source'> & { source?: string }) => req<AdminFaq>('PUT', `/api/admin/festivals/${slug}/faq/${f.id}`, f),
    deleteFaq: (slug: string, id: string) => req<void>('DELETE', `/api/admin/festivals/${slug}/faq/${id}`),
    setModules: (slug: string, modules: Record<string, boolean>) => req<Record<string, boolean>>('PUT', `/api/admin/festivals/${slug}/modules`, modules),
    setTheme: (slug: string, theme: { brand?: string; font?: string; logo?: string }) => req<Record<string, string>>('PUT', `/api/admin/festivals/${slug}/theme`, theme),
    mapDraft: (slug: string) => req<{ enabled: boolean; draft: MapDraft | null }>('GET', `/api/admin/festivals/${slug}/map-draft`),
    saveMapDraft: (slug: string, m: { baseRevision: number; revision: string | null; content: unknown }) => req<Pick<MapDraft, 'revision' | 'updatedAt'>>('PUT', `/api/admin/festivals/${slug}/map-draft`, m),
    deleteMapDraft: (slug: string, revision: string) => req<void>('DELETE', `/api/admin/festivals/${slug}/map-draft`, { revision }),
    saveMap: (slug: string, m: { baseRevision: number; draftRevision?: string; siteMap?: string | null; mapPlan?: MapPlan | null; stages?: { id: string; x: number; y: number }[]; pois?: Poi[] }) => req<{ mapRevision: number; stages: number; pois: number }>('PUT', `/api/admin/festivals/${slug}/map`, m),
    chat: (slug: string, kind: 'festival' | 'crew' = 'festival') => req<{ id: string; kind: 'festival' | 'crew'; reasons: ModerationFlag[]; name: string; text: string; at: number; flags: number; hidden: boolean; restored: boolean }[]>('GET', `/api/admin/festivals/${slug}/chat?kind=${kind}`),
    deleteChat: (slug: string, id: string, reason: string, kind: 'festival' | 'crew' = 'festival') => req<void>('DELETE', `/api/admin/festivals/${slug}/chat/${id}?kind=${kind}`, { reason }),
    restoreChat: (slug: string, id: string, reason: string, kind: 'festival' | 'crew' = 'festival') => req<void>('POST', `/api/admin/festivals/${slug}/chat/${id}/restore?kind=${kind}`, { reason }),
    reports: (slug: string) => req<{ id: string; reasons: ModerationFlag[]; title: string; place: string | null; by: string; at: number; expiresAt: number; verified: boolean; reviewed: boolean; reporters: number; fixedVotes: number }[]>('GET', `/api/admin/festivals/${slug}/reports`),
    verifyReport: (slug: string, id: string, verified: boolean) => req<{ verified: boolean }>('PUT', `/api/admin/festivals/${slug}/reports/${id}`, { verified }),
    reviewReport: (slug: string, id: string, reason: string) => req<void>('POST', `/api/admin/festivals/${slug}/reports/${id}/review`, { reason }),
    endReport: (slug: string, id: string, reason: string) => req<void>('DELETE', `/api/admin/festivals/${slug}/reports/${id}`, { reason }),
    analytics: (slug: string) => req<Analytics>('GET', `/api/admin/festivals/${slug}/analytics`),
    dismissFaqMiss: (slug: string, question: string) => req<void>('DELETE', `/api/admin/festivals/${slug}/analytics/faq-misses`, { question }),
    snapshots: (slug: string) => req<{ id: string; createdAt: number; note: string }[]>('GET', `/api/admin/festivals/${slug}/snapshots`),
    restoreSnapshot: (slug: string, id: string) => req<{ restored: number }>('POST', `/api/admin/festivals/${slug}/snapshots/${id}/restore`),
    announce: (a: { title: string; body?: string; titleEn?: string; bodyEn?: string; place?: string; poi?: string; severity: Announcement['severity']; validMin?: number; actId?: string }) => req<Announcement>('POST', '/api/admin/announcements', a),
    /** changes an active announcement; null clears a field, a left-out field stays as it is (validMin counts from now) */
    updateAnnouncement: (id: string, a: { title?: string; body?: string | null; titleEn?: string | null; bodyEn?: string | null; place?: string | null; poi?: string | null; severity?: Announcement['severity']; validMin?: number | null }) => req<Announcement>('PATCH', `/api/admin/announcements/${id}`, a),
    removeAnnouncement: (id: string) => req<void>('DELETE', `/api/admin/announcements/${id}`),
    setChange: (actId: string, c: { start?: number; end?: number; stage?: string; cancelled?: boolean; note?: string }) => req<TimetableChange>('PUT', `/api/admin/timetable/${actId}`, c),
    revertChange: (actId: string) => req<void>('DELETE', `/api/admin/timetable/${actId}`),
  }
}
