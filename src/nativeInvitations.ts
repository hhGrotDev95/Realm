import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { isNativeApp, publicAppUrl } from './platform'
import { invitationInbox, parseInvitationUrl } from './invitations'

interface NativeAppLinks {
  consumeLink(): Promise<{ url: string | null }>
  removeAllListeners(): Promise<void>
  addListener(event: 'linkAvailable', listener: () => void): Promise<PluginListenerHandle>
}
const plugin = registerPlugin<NativeAppLinks>('RealmAppLinks')
const inbox = invitationInbox()
export const takeInitialInvitation = inbox.take
export const subscribeInvitations = inbox.subscribe

let started: Promise<void> | null = null
export function startNativeInvitations(): Promise<void> {
  if (!isNativeApp) return Promise.resolve()
  if (started) return started
  started = (async () => {
    let draining: Promise<void> = Promise.resolve()
    const drain = () => {
      draining = draining.then(async () => {
        const { url } = await plugin.consumeLink()
        const invitation = parseInvitationUrl(url, publicAppUrl())
        if (invitation) inbox.push(invitation)
      }).catch(() => { /* An older native shell has no link bridge; ordinary startup still works. */ })
      return draining
    }
    try {
      // The native plugin survives a WebView reload on a festival switch. Replace listeners
      // from the previous page; the separate native inbox still retains any unhandled link.
      await plugin.removeAllListeners()
      // Register first, so a link arriving while bootstrap consumes the inbox cannot be lost.
      await plugin.addListener('linkAvailable', () => { void drain() })
      await drain()
    } catch { /* Missing bridge: keep the current festival and all local data. */ }
  })()
  return started
}
