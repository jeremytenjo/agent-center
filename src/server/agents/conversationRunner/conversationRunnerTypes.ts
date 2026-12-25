import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import type { CodexTurnState } from '../codexTurns/codexTurns'

import type { getAgentConversation } from '../../../core/agents/agentConversations/agentConversations'
import type { AgentModelConfig } from '../../../schemas/agentModel.schema'
import type { ProviderActivity } from '../../../schemas/providerEvent.schema'
import type { antigravityTurn } from '../antigravityTurn/antigravityTurn'
import type { FeatureTreeSnapshot } from '../featureWriteGuard/featureWriteGuard'
import type { GitChange } from '../gitChanges/gitChanges'
import type { providerActivityItems } from '../providerEvents/providerEvents'
import type { RuntimeActivity } from '../runtimeActivity/runtimeActivity'
import type { RuntimeTurnEvent } from '../turnEngine/runtimeTurnHandlers/runtimeTurnHandlers'

/** State the conversation runner keeps per running turn. */
export type DshEvent = RuntimeTurnEvent

export type DshJob = {
  runtime: Exclude<AgentModelConfig['runtime'], 'codex'>
  setupConversation: boolean
  activity: RuntimeActivity
  child: ChildProcessWithoutNullStreams
  antigravity?: ReturnType<typeof antigravityTurn>
  busy: boolean
  progress: string
  stopped?: boolean
  finished?: boolean
  runtimeRoot: string
  baseline: GitChange[]
  startRevision: string | null
  /** Where the runtime asks questions this turn. */
  questionDirectory: string
  /** Per-turn files removed when the turn ends. */
  turnDirectories: string[]
  /** Frees a warm Claude process for the next turn. */
  end: () => void
  featureSnapshot: FeatureTreeSnapshot
  featuresPath: string
  activities: ProviderActivity[]
  sequence: number
}

export type PendingApproval = {
  id: string
  requestId: number | string
  kind: 'command' | 'file' | 'permissions' | 'mcp' | 'other'
  title: string
  command?: string
  cwd?: string
  reason?: string
  permissions?: Record<string, unknown>
  server?: string
  url?: string
  /** What an accepted MCP elicitation sends back. */
  content?: Record<string, unknown>
}
export type PendingQuestion = { id: string; questions: unknown[]; createdAt?: string }

export type CodexClient = CodexTurnState & {
  activity?: RuntimeActivity
  child: ChildProcessWithoutNullStreams
  busy: boolean
  progress: string
  approvals: PendingApproval[]
  activities: ProviderActivity[]
  /** Images Codex generated and saved during the current turn. */
  generatedImages: string[]
  stopped?: boolean
  threadId?: string
  /** The conversation-specific MCP servers the app server was started with. */
  capabilityKey?: string
  runtimeRoot: string
  baseline: GitChange[]
  startRevision: string | null
  notify: (method: string, params?: unknown) => void
}

export type ResolvedConversation = {
  conversation: Awaited<ReturnType<typeof getAgentConversation>>
  model: AgentModelConfig
}

export type ConversationInspection = {
  conversation: Awaited<ReturnType<typeof getAgentConversation>>
  busy: boolean
  progress: string
  runtimeError: string | null
  waitingReason?: string | null
  waitingOnConversationId?: string | null
  queuedCount?: number
  approval: PendingApproval | null
  question: PendingQuestion | null
  model: string
  runtime: AgentModelConfig['runtime'] | null
  activities: ReturnType<typeof providerActivityItems>['items']
}
