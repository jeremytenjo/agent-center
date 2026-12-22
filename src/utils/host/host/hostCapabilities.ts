import { useEffect, useState } from 'react'

import {
  allHostCapabilities,
  hostCapabilitiesSchema,
  type HostCapabilities,
  type HostCapability,
} from '../../../schemas/hostCapabilities.schema'
import { gatewayScope } from './gatewayScope'
import { desktopBridge } from './host'

const noCapabilities: HostCapabilities = { project: [], personal: [] }
const phoneCapabilitiesKey = 'agent-center:phone-capabilities'

function cachedPhoneCapabilities(): HostCapabilities {
  if (!gatewayScope()) return noCapabilities
  try {
    return hostCapabilitiesSchema.parse(
      JSON.parse(localStorage.getItem(phoneCapabilitiesKey) ?? 'null'),
    )
  } catch {
    return noCapabilities
  }
}

let pending: Promise<HostCapabilities> | undefined
/** The answer once it arrived, so components mounted later start with it. */
let resolved: HostCapabilities | undefined

/**
 * What this host lets the UI offer. The desktop app has everything. A browser
 * behind the phone gateway gets what the gateway allowlist forwards. A browser
 * opened on a project server directly has no gateway in front (no JSON answer
 * at `/gateway/capabilities`, or JSON that is not a capabilities answer) and no
 * allowlist, so it has everything too. Any
 * other failure offers nothing; the gateway enforces access either way, and
 * this only decides what the UI shows.
 */
export function readHostCapabilities(): Promise<HostCapabilities> {
  if (desktopBridge()) return Promise.resolve(allHostCapabilities)
  pending ??= fetch('/gateway/capabilities', {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  })
    .then(async (response) => {
      const json = (response.headers.get('content-type') ?? '').includes(
        'application/json',
      )
      if (!json) return gatewayScope() ? cachedPhoneCapabilities() : allHostCapabilities
      if (!response.ok) return noCapabilities
      // The gateway answers with capabilities; any other JSON is a server
      // without a gateway in front (a dev server, a test double).
      const parsed = hostCapabilitiesSchema.safeParse(await response.json())
      if (parsed.success && gatewayScope()) {
        try {
          localStorage.setItem(phoneCapabilitiesKey, JSON.stringify(parsed.data))
        } catch {
          /* storage unavailable */
        }
      }
      return parsed.success
        ? parsed.data
        : gatewayScope()
          ? noCapabilities
          : allHostCapabilities
    })
    .then((capabilities) => {
      resolved = capabilities
      return capabilities
    })
    .catch(() => {
      pending = undefined
      return cachedPhoneCapabilities()
    })
  return pending
}

/** Forgets the cached answer, for example after pairing. */
export function resetHostCapabilities(): void {
  pending = undefined
  resolved = undefined
}

export function clearPhoneCapabilities(): void {
  resetHostCapabilities()
  try {
    localStorage.removeItem(phoneCapabilitiesKey)
  } catch {
    /* storage unavailable */
  }
}

export function hasHostCapability(props: {
  capabilities: HostCapabilities
  scope: keyof HostCapabilities
  capability: HostCapability
}): boolean {
  return props.capabilities[props.scope].includes(props.capability)
}

/** The host's capabilities, or undefined while they load. */
export function useHostCapabilities(): HostCapabilities | undefined {
  const [capabilities, setCapabilities] = useState<HostCapabilities | undefined>(() =>
    desktopBridge() ? allHostCapabilities : resolved,
  )
  useEffect(() => {
    let active = true
    const sync = () =>
      void readHostCapabilities().then((value) => {
        if (active) setCapabilities(value)
      })
    sync()
    if (gatewayScope()) {
      window.addEventListener('online', sync)
      window.addEventListener('agent-center:phone-connection', sync)
    }
    return () => {
      active = false
      window.removeEventListener('online', sync)
      window.removeEventListener('agent-center:phone-connection', sync)
    }
  }, [])
  return capabilities
}

/**
 * Whether this page's server offers a capability: the project's on a project
 * page, the Personal Assistant's on the personal page. False while the
 * capabilities load, so a gated request never goes out before the answer.
 */
export function useHostCapability(capability: HostCapability): boolean {
  const capabilities = useHostCapabilities()
  if (!capabilities) return false
  return hasHostCapability({
    capabilities,
    scope: gatewayScope()?.kind === 'personal' ? 'personal' : 'project',
    capability,
  })
}
