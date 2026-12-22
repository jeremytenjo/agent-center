import { projectStorageKey } from '@agent-center/utils/project/projectStorage/projectStorage'
const draftPrefix = 'agent-center:agent-draft:'

export function agentDraftKey(featureId: string, agentId: string): string {
  return projectStorageKey({ key: `${draftPrefix}${featureId}:${agentId}` })
}

export function readAgentDraft(featureId: string, agentId: string): string {
  if (typeof window === 'undefined') return ''
  try {
    return window.localStorage.getItem(agentDraftKey(featureId, agentId)) ?? ''
  } catch {
    return ''
  }
}

export function writeAgentDraft(featureId: string, agentId: string, text: string): void {
  if (typeof window === 'undefined') return
  try {
    if (text.trim()) window.localStorage.setItem(agentDraftKey(featureId, agentId), text)
    else window.localStorage.removeItem(agentDraftKey(featureId, agentId))
    window.dispatchEvent(new Event('agent-drafts-changed'))
  } catch {
    /* Storage can be unavailable; drafts are a convenience. */
  }
}

export function clearAgentDraft(featureId: string, agentId: string): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(agentDraftKey(featureId, agentId))
    window.dispatchEvent(new Event('agent-drafts-changed'))
  } catch {
    /* Storage can be unavailable; drafts are a convenience. */
  }
}
