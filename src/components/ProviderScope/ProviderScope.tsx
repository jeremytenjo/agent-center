import { createContext, useContext } from 'react'

/**
 * Whether the provider settings on screen belong to a project or to the Agent
 * Center global accounts, so the shared provider UI can name its owner.
 */
const ProviderScopeContext = createContext<'project' | 'global'>('project')

export const ProviderScopeProvider = ProviderScopeContext.Provider

export function useProviderScope(): {
  scope: 'project' | 'global'
  /** "this project" or "Agent Center", for sentences about where settings live. */
  owner: string
} {
  const scope = useContext(ProviderScopeContext)
  return { scope, owner: scope === 'global' ? 'Agent Center' : 'this project' }
}
