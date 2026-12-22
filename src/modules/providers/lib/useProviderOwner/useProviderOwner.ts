import useSWR from 'swr'
import { useHostCapability } from '../../../../utils/host/host/hostCapabilities'

import { useProviderScope } from '../../../../components/ProviderScope/ProviderScope'
import { apiGet } from '../../../../utils/api/api/api'

/**
 * Who a provider connection made here is saved for. A project on the Agent
 * Center accounts saves it there, so every project using them gets it; the
 * copy must say so instead of naming the project.
 */
export function useProviderOwner(): {
  /** The connection lands on the Agent Center accounts. */
  shared: boolean
  /** "Agent Center" or "this project", for sentences. */
  owner: string
  /** "Agent Center" or "project", before "default". */
  target: string
} {
  const { scope } = useProviderScope()
  const accounts = useHostCapability('providerAccounts')
  const { data } = useSWR<{ usesGlobal: boolean }>(
    scope === 'project' && accounts ? '/api/provider-source' : null,
    (path: string) => apiGet<{ usesGlobal: boolean }>({ path }),
  )
  const shared = scope === 'global' || data?.usesGlobal === true
  return {
    shared,
    owner: shared ? 'Agent Center' : 'this project',
    target: shared ? 'Agent Center' : 'project',
  }
}
