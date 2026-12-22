import { matchesSearchQuery } from '@agent-center/utils/lib/searchText/searchText'
import { apiGet } from '@agent-center/utils/api/api/api'
import {
  type FeatureAgentsResponse,
  type ListedAgentConversationGroup,
  type ListedAgentConversations,
} from '../agentCenterTypes'

export const featureStatusDot = (status: string): string => {
  if (status === 'in_progress') return 'bg-info'
  if (status === 'review') return 'bg-warning'
  if (status === 'ready') return 'bg-review'
  if (status === 'done' || status === 'completed') return 'bg-success'
  return 'bg-muted-foreground/40'
}
export const fetchFeatureAgents = (path: string): Promise<FeatureAgentsResponse> =>
  apiGet<FeatureAgentsResponse>({ path })

export function formatAgentRelative(iso?: string): string {
  if (!iso) return 'No activity'
  const time = Date.parse(iso)
  if (!Number.isFinite(time)) return 'No activity'
  const seconds = Math.max(0, Math.floor((Date.now() - time) / 1000))
  if (seconds < 60) return 'Just now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`
  if (seconds < 86_400) return `${Math.floor(seconds / 3600)}h ago`
  return `${Math.floor(seconds / 86_400)}d ago`
}

export function formatAgentDuration(iso?: string): string {
  if (!iso) return ''
  const seconds = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 1000))
  if (!Number.isFinite(seconds)) return ''
  if (seconds < 60) return `${seconds}s`
  return `${Math.floor(seconds / 60)}m ${String(seconds % 60).padStart(2, '0')}s`
}

export const agentSidebarWidthKey = 'ac:agent-sidebar-width'

export const clampAgentSidebarWidth = (value: number): number => {
  if (typeof window === 'undefined') return Math.max(300, Math.min(640, value))
  return Math.max(300, Math.min(value, Math.min(640, window.innerWidth - 360)))
}

export const filterAgentConversationGroups = (
  data: ListedAgentConversations | null,
  query: string,
  messageMatches: Map<string, string>,
): ListedAgentConversationGroup[] =>
  (data?.groups ?? [])
    .map((group) => ({
      ...group,
      conversations: group.conversations.filter((conversation) =>
        !query
          ? true
          : Boolean(messageMatches.get(`conversation:${conversation.id}`)) ||
            matchesSearchQuery(
              [
                conversation.title ?? 'Untitled conversation',
                conversation.typeName,
                conversation.modelId,
              ].join(' '),
              query,
            ),
      ),
    }))
    .filter((group) => group.conversations.length > 0)
