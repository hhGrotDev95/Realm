export type Invitation = { festival: string; code: string }

const slugPattern = /^[a-z0-9-]{2,40}$/
const codePattern = /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{4}$/

/** Treat OS-delivered URLs as untrusted input. Never navigate to their origin/path. */
export function parseInvitationUrl(value: unknown, publicOrigin: string): Invitation | null {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\u0000-\u001f\u007f#]/.test(value)) return null
  try {
    const url = new URL(value)
    const allowed = new URL(publicOrigin)
    if (allowed.protocol !== 'https:' || url.protocol !== 'https:' || url.origin !== allowed.origin ||
        url.username || url.password || url.pathname !== '/' || value.split('/')[2]?.includes('@')) return null
    const keys = [...url.searchParams.keys()]
    if (keys.length !== 2 || !keys.includes('f') || !keys.includes('join')) return null
    const festival = url.searchParams.get('f')!
    const code = url.searchParams.get('join')!
    return slugPattern.test(festival) && codePattern.test(code) ? { festival, code } : null
  } catch { return null }
}

/** Legacy website links without a festival still work in the already selected festival. */
export function invitationCodeFromSearch(search: string, festival: string): string | null {
  const params = new URLSearchParams(search)
  if (params.getAll('join').length !== 1 || params.getAll('f').length > 1 ||
      (params.has('f') && params.get('f') !== festival) || params.has('preview')) return null
  const code = params.get('join')!
  return codePattern.test(code) ? code : null
}

export function invitationPath(invitation: Invitation): string {
  return `/?${new URLSearchParams({ f: invitation.festival, join: invitation.code })}`
}

/** One inbox across bootstrap and React mounting; latest unhandled user intent wins. */
export function invitationInbox() {
  let pending: Invitation | null = null
  let subscriber: ((invitation: Invitation) => void) | null = null
  return {
    push(invitation: Invitation) {
      if (subscriber) subscriber(invitation)
      else pending = invitation
    },
    take() { const value = pending; pending = null; return value },
    subscribe(handler: (invitation: Invitation) => void) {
      subscriber = handler
      if (pending) { const value = pending; pending = null; handler(value) }
      return () => { if (subscriber === handler) subscriber = null }
    },
  }
}
