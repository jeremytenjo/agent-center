/**
 * Which provider accounts API requests manage. The Agent Center settings page
 * switches to the global accounts while it is open, in any window.
 */
let activeProviderScope: 'project' | 'global' = 'project'

export function getActiveProviderScope(): 'project' | 'global' {
  return activeProviderScope
}

export function setActiveProviderScope(scope: 'project' | 'global'): void {
  activeProviderScope = scope
}
