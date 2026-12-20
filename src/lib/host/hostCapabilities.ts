import { useEffect, useState } from 'react'

import {
  allHostCapabilities,
  hostCapabilitiesSchema,
  type HostCapabilities,
  type HostCapability,
} from '../../schemas/hostCapabilities.schema'
import { desktopBridge } from './host'

const noCapabilities: HostCapabilities = { project: [], personal: [] }

let pending: Promise<HostCapabilities> | undefined

/**
 * What this host lets the UI offer. The desktop app has everything. A browser
 * behind the phone gateway gets what the gateway allowlist forwards. A browser
 * opened on a project server directly has no gateway in front (no JSON answer
 * at `/gateway/capabilities`) and no allowlist, so it has everything too. Any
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
      if (!json) return allHostCapabilities
      if (!response.ok) return noCapabilities
      return hostCapabilitiesSchema.parse(await response.json())
    })
    .catch(() => {
      pending = undefined
      return noCapabilities
    })
  return pending
}

/** Forgets the cached answer, for example after pairing. */
export function resetHostCapabilities(): void {
  pending = undefined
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
    desktopBridge() ? allHostCapabilities : undefined,
  )
  useEffect(() => {
    let active = true
    void readHostCapabilities().then((value) => {
      if (active) setCapabilities(value)
    })
    return () => {
      active = false
    }
  }, [])
  return capabilities
}
