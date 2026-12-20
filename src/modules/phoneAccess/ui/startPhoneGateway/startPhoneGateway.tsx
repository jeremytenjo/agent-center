import type { ReactNode } from 'react'
import { Smartphone } from 'lucide-react'

import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '../../../../components/ui/empty'
import { clearPersistedSwrCache } from '../../../../lib/apiCache/persistedSwrCache'
import {
  gatewayApiBase,
  gatewayScope,
  type GatewayScope,
} from '../../../../lib/host/gatewayScope'
import { hostKind } from '../../../../lib/host/host'
import { setApiBase } from '../../../../utils/api'
import { legacyPhonePageUrl, phonePageUrl } from '../../core'
import { reportPhonePresence } from '../gatewayApi/gatewayApi'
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
  const sync = (): void =>
    reportPhonePresence({ active: document.visibilityState === 'visible' })
  sync()
  window.setInterval(() => {
    if (document.visibilityState === 'visible') reportPhonePresence({ active: true })
  }, 15_000)
  document.addEventListener('visibilitychange', sync)
  window.addEventListener('focus', sync)
  window.addEventListener('pageshow', sync)
  window.addEventListener('pagehide', () => reportPhonePresence({ active: false }))
}

function installStandaloneApp(): void {
  if ('serviceWorker' in navigator)
    void navigator.serviceWorker.register('/sw.js').catch(() => undefined)
  // iOS ignores the viewport's user-scalable=no in a standalone app.
  const preventZoom = (event: Event): void => event.preventDefault()
  document.addEventListener('gesturestart', preventZoom, { passive: false })
  document.addEventListener('gesturechange', preventZoom, { passive: false })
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
  const session = await readSession()
  if (!session) return { kind: 'none' }
  if (!session.paired) {
    clearPersistedSwrCache()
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
