import type { AgentRun } from '../../schemas/state.schema'

export type ListedRun = AgentRun & {
  featureId: string
  featureTitle: string
  taskTitle: string
}
export type ListedAgent = {
  id: string
  name: string
  goal?: string
  reasoningEffort?: string
  modelId: string
  startedAt?: string
  threadId?: string
  createdAt: string
  messageCount?: number
  lastActivityAt?: string
  lastAgentActivityAt?: string
  lastReadAt?: string
  pinnedAt?: string
  archivedAt?: string
  workingSince?: string
  worktreeBranch?: string
  lastError?: string
  status: 'working' | 'failed' | 'finished' | 'idle'
  unread: boolean
  busy: boolean
  active: boolean
}
export type ListedAgentConversation = {
  id: string
  typeId: string
  typeName: string
  title?: string
  modelId: string
  effort: string
  workspaceId?: string
  workspaceBranch?: string
  /** What the conversation belongs to, such as a post or a nightly routine run. */
  subject?: { kind: string; scheduled?: boolean }
  messageCount: number
  /** Messages waiting to send until the shared checkout is free. */
  queuedCount?: number
  workingSince?: string
  lastError?: string
  lastActivityAt?: string
  unread?: boolean
  pinnedAt?: string
  archivedAt?: string
  createdAt: string
  updatedAt: string
}
export type ListedAgentConversationGroup = {
  typeId: string
  typeName: string
  archived: boolean
  conversations: ListedAgentConversation[]
}
export type ListedAgentConversations = {
  groups: ListedAgentConversationGroup[]
  conversationErrors: { file: string; message: string }[]
  typesError: string | null
}
export type ListedFeature = {
  id: string
  title: string
  description: string
  status: string
  tags: string[]
  taskProgress: { total: number; verified: number }
  blockerCount: number
  pinnedAt?: string
  agentCount: number
  activeAgentName: string | null
  activeAgentId?: string
  agents: ListedAgent[]
  updatedAt: string
}

export type MergeReviewView = {
  id: string
  featureId: string
  featureTitle: string
  targetBranch: string
  planVersion: string
  revisionKey: string
  revisions: { taskId: string; revision: string }[]
  agentId: string
  notificationId: string
  status: 'awaiting-approval' | 'approved' | 'merged' | 'blocked' | 'superseded'
  summary: string
  createdAt: string
  updatedAt: string
  approval?: {
    approvedBy: string
    approvedAt: string
    planVersion: string
    revisionKey: string
  }
  mergedAt?: string
  mergedRevision?: string
  blockedReason?: string
}

export type MergeReviewActionResponse = {
  status: 'approved' | 'merged' | 'blocked'
  review: MergeReviewView
  reason?: string
}

export type FeatureAgentSummary = {
  id: string
  name: string
  modelId: string
  reasoningEffort?: string
  threadId?: string
  workingSince?: string
  worktreeBranch?: string
  createdAt: string
}
export type FeatureAgentsResponse = {
  agents: FeatureAgentSummary[]
  activeAgentId: string
}
