import type { CodexTurnState } from '../codexTurns/codexTurns'
import type { PendingCodexQuestion } from '../codexAppServer/userInputRequest/userInputRequest'
import type { AgentRunnerContext } from './agentRunnerContext/agentRunnerContext'
import type { AgentClients } from './agentClients/agentClients'
import type { StartClient } from './startClient/startClient'
import type { SendDsh } from './sendDsh/sendDsh'
import type { RuntimeActivity } from '../runtimeActivity/runtimeActivity'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import type { antigravityTurn } from '../antigravityTurn/antigravityTurn'
import type { ProviderActivity } from '../../../schemas/providerEvent.schema'
import type { RuntimeTurnEvent } from '../turnEngine/runtimeTurnHandlers/runtimeTurnHandlers'
import type { FeatureAgent } from '../../../schemas/state.schema'
import type { AgentModelConfig } from '../../../schemas/agentModel.schema'
import type { PendingAttachment } from '../attachments/attachments'

type PendingApproval = {
  id: string
  requestId: number | string
  method: string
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

export type Client = CodexTurnState & {
  activity?: RuntimeActivity
  child: ChildProcessWithoutNullStreams
  notify: (method: string, params?: unknown) => void
  progress: string
  busy: boolean
  signature: string
  approvals: PendingApproval[]
  pendingQuestion?: PendingCodexQuestion | null
  stopped?: boolean
}

export type PendingQuestion = { id: string; questions: unknown[]; createdAt?: string }

export type DshJob = {
  antigravity?: ReturnType<typeof antigravityTurn>
  activity: RuntimeActivity
  child: ChildProcessWithoutNullStreams
  busy: boolean
  progress: string
  thinking: string
  providerActivities: ProviderActivity[]
  sequence: number
  patchDirectory?: string
  questionDirectory?: string
  stopped?: boolean
}

export type DshEvent = RuntimeTurnEvent

export type { PendingAttachment }

export type TranscriptRole = 'user' | 'agent' | 'error'

export type ResolvedAgent = {
  agent: FeatureAgent
  model: AgentModelConfig
  agents: FeatureAgent[]
  activeAgentId: string
}

/** Everything the runner's method groups share: state, helpers and turn starters. */
export type AgentRunnerServices = AgentRunnerContext &
  AgentClients & { startClient: StartClient; sendDsh: SendDsh }
