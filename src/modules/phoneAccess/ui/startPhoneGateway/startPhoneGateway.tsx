import type { ReactNode } from 'react'
import { Smartphone } from 'lucide-react'

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '../../../../components/ui/empty'
import { clearPersistedSwrCache } from '../../../../utils/api/apiCache/persistedSwrCache'
import {
  gatewayApiBase,
  gatewayScope,
  type GatewayScope,
} from '../../../../utils/host/host/gatewayScope'
import { hostKind } from '../../../../utils/host/host/host'
import { clearPhoneCapabilities } from '../../../../utils/host/host/hostCapabilities'
import { setApiBase } from '../../../../utils/api/api/api'
import { legacyPhonePageUrl, phonePageUrl } from '../../core/phoneUrls/phoneUrls'
import { readPhoneNotifications, reportPhonePresence } from '../gatewayApi/gatewayApi'
import {
  rememberPhonePairing,
  setPhoneBadge,
  setPhoneConnected,
  wasPhonePaired,
} from '../phonePwaState/phonePwaState'
import { PhonePairing } from '../PhonePairing/PhonePairing'

export type PhoneGatewayStart =
  /** Not behind the phone gateway: the app starts as usual. */
  | { kind: 'none' }
  /** The gateway needs this screen first (pairing). */
  | { kind: 'screen'; screen: ReactNode }
  /** The page is moving to another URL. */
  | { kind: 'redirect' }
  /** Paired: the app runs against this scope's server. */
  | { kind: 'app'; scope: GatewayScope }

type Session = { paired: boolean; device?: { name: string } }

async function readSession(): Promise<Session | null> {
  try {
    const response = await fetch('/gateway/session', {
      credentials: 'same-origin',
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(4000),
    })
    if (!response.ok) return null
    if (!(response.headers.get('content-type') ?? '').includes('application/json'))
      return null
    const session = (await response.json()) as Partial<Session>
    // Only the gateway answers with a session; any other server has none.
    return typeof session.paired === 'boolean' ? (session as Session) : null
  } catch {
    return null
  }
}

/** Reports whether the app is open in the foreground, so pushes stay quiet meanwhile. */
function trackPresence(): void {
  let syncing = false
  const sync = (): void => {
    const active = document.visibilityState === 'visible'
    reportPhonePresence({ active })
    if (!active || syncing) return
    syncing = true
    void readSession()
      .then((session) => {
        setPhoneConnected({ value: Boolean(session?.paired) })
        if (session && !session.paired) {
          rememberPhonePairing({ paired: false })
          clearPersistedSwrCache()
          clearPhoneCapabilities()
          void setPhoneBadge({ unreadCount: 0 })
          window.location.replace('/')
        } else if (session?.paired && 'setAppBadge' in navigator) {
          // Sync first, so a chat read on the Mac clears the badge without
          // waiting for the Mac's own 30-second poll.
          void readPhoneNotifications({ refresh: 'activity' }).catch(() => undefined)
        }
      })
      .finally(() => {
        syncing = false
      })
  }
  sync()
  window.setInterval(() => {
    if (document.visibilityState === 'visible') sync()
  }, 15_000)
  document.addEventListener('visibilitychange', sync)
  window.addEventListener('online', sync)
  window.addEventListener('offline', () => setPhoneConnected({ value: false }))
  window.addEventListener('focus', sync)
  window.addEventListener('pageshow', sync)
  window.addEventListener('pagehide', () => reportPhonePresence({ active: false }))
}

function installStandaloneApp(): void {
  if ('serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event.data?.type !== 'phone-open-url' || typeof event.data.url !== 'string')
        return
      const target = new URL(event.data.url, window.location.origin)
      if (
        target.origin === window.location.origin &&
        target.href !== window.location.href
      )
        window.location.assign(target.href)
    })
  }
}

const pairCode = (hash: string): string | null =>
  /^#\/pair\/([A-Za-z0-9_-]+)/.exec(hash)?.[1] ?? null

/**
 * Starts the app behind the phone gateway. A browser that is not paired gets
 * the pairing screen; `/` and the phone app's old links move to the page they
 * name; a page under `/p/<id>/` or `/personal/` points the API helpers at that
 * scope. Anywhere else (the desktop app, a project server opened directly)
 * there is no gateway and nothing changes.
 */
export async function startPhoneGateway(): Promise<PhoneGatewayStart> {
  if (hostKind() !== 'web') return { kind: 'none' }
  const scope = gatewayScope()
  if (!scope && window.location.pathname !== '/') return { kind: 'none' }
  const session = !navigator.onLine && wasPhonePaired() ? null : await readSession()
  if (!session && !wasPhonePaired()) return { kind: 'none' }
  setPhoneConnected({ value: Boolean(session?.paired) })
  if (session && !session.paired) {
    rememberPhonePairing({ paired: false })
    void setPhoneBadge({ unreadCount: 0 })
    if ('caches' in window)
      void caches.delete('agent-center-phone-shares-v1').catch(() => undefined)
    clearPersistedSwrCache()
    clearPhoneCapabilities()
    const code = pairCode(window.location.hash)
    return {
      kind: 'screen',
      screen: code ? (
        <PhonePairing
          code={code}
          onPaired={() => window.location.replace(phonePageUrl({ kind: 'projects' }))}
        />
      ) : (
        <Empty className='min-h-dvh'>
          <EmptyHeader>
            <EmptyMedia variant='icon'>
              <Smartphone />
            </EmptyMedia>
            <EmptyTitle>Pair this phone with Agent Center</EmptyTitle>
            <EmptyDescription className='text-pretty'>
              On your Mac, open Agent Center settings, choose Phone Access, and scan the
              QR code with this phone.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ),
    }
  }
  if (session?.paired) rememberPhonePairing({ paired: true })
  if (!scope) {
    window.location.replace(legacyPhonePageUrl(window.location.hash))
    return { kind: 'redirect' }
  }
  setApiBase(gatewayApiBase(scope))
  trackPresence()
  installStandaloneApp()
  return { kind: 'app', scope }
}

/** Storage scope for a gateway page, so each project keeps its own saved state. */
export const gatewayStorageScope = (scope: GatewayScope): string =>
  scope.kind === 'project' ? `phone-project-${scope.projectId}` : 'phone-personal'
