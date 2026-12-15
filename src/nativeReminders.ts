import { registerPlugin, type PluginListenerHandle } from '@capacitor/core'
import { isNativeApp } from './platform'
import { parseReminderAction, reminderInbox, type ReminderAction } from './reminders'

export type NativeReminderEntry = { actId: string; fireAt: number; title: string; body: string }
export type NativeReminderStatus = {
  authorization: 'notDetermined' | 'denied' | 'authorized' | 'provisional' | 'ephemeral' | 'unknown'
  alerts: boolean
  sounds: boolean
  scheduled: { actId: string; fireAt: number }[]
  total: number
  limit: 50
}

interface RealmRemindersPlugin {
  getStatus(options: { festival: string }): Promise<NativeReminderStatus>
  requestPermission(options: { festival: string }): Promise<NativeReminderStatus>
  replace(options: { festival: string; reminders: NativeReminderEntry[] }): Promise<NativeReminderStatus>
  cancel(options: { festival?: string }): Promise<NativeReminderStatus>
  openSettings(): Promise<void>
  consumeAction(): Promise<{ action: ReminderAction | null }>
  removeAllListeners(): Promise<void>
  addListener(event: 'actionAvailable', listener: () => void): Promise<PluginListenerHandle>
  addListener(event: 'statusChanged', listener: () => void): Promise<PluginListenerHandle>
}

const plugin = registerPlugin<RealmRemindersPlugin>('RealmReminders')
const inbox = reminderInbox()
const statusListeners = new Set<() => void>()

/** Typed access to the native reminders plugin. Permission requests are always explicit calls. */
export const nativeReminderAPI = {
  getStatus: (options: { festival: string }) => plugin.getStatus(options),
  requestPermission: (options: { festival: string }) => plugin.requestPermission(options),
  replace: (options: { festival: string; reminders: NativeReminderEntry[] }) => plugin.replace(options),
  cancel: (options?: { festival?: string }) => plugin.cancel(options ?? {}),
  openSettings: () => plugin.openSettings(),
}

export const takeInitialReminder = inbox.take
export const subscribeReminderActions = inbox.subscribe

export function subscribeReminderStatus(listener: () => void): () => void {
  statusListeners.add(listener)
  return () => { statusListeners.delete(listener) }
}

let started: Promise<void> | null = null
export function startNativeReminders(): Promise<void> {
  if (!isNativeApp) return Promise.resolve()
  if (started) return started
  started = (async () => {
    let draining: Promise<void> = Promise.resolve()
    const drain = () => {
      draining = draining.then(async () => {
        const result = await plugin.consumeAction()
        const action = parseReminderAction(result?.action)
        if (action) inbox.push(action)
      }).catch(() => { /* An older shell may not include the reminders bridge. */ })
      return draining
    }
    try {
      // The native plugin survives WebView reloads. Remove callbacks registered by its old page.
      await plugin.removeAllListeners()
      await plugin.addListener('actionAvailable', () => { void drain() })
      await plugin.addListener('statusChanged', () => {
        for (const listener of statusListeners) listener()
      })
      // Register first so a tap during startup is not lost before the native inbox is consumed.
      await drain()
    } catch { /* Missing bridge: normal web and older native startup continue. */ }
  })()
  return started
}
