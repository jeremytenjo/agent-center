import useSWR, { type KeyedMutator } from 'swr'
import type { MessageQueueView } from '../useServerMessageQueue/useServerMessageQueue'

import type { AgentRun } from '../../../../schemas/state.schema'
import type { AgentPlanItem } from '../../../../schemas/providerEvent.schema'
import type {
  AgentConversationCta,
  QuestionAnswerRecord,
} from '../../../../schemas/agentType.schema'
import { apiGet } from '../../../../utils/api/api/api'
import {
  IDLE_CONVERSATION_POLL_MS,
  LIVE_CONVERSATION_POLL_MS,
  useRefetchOnApiEvents,
} from '../../../../utils/api/useRefetchOnApiEvents/useRefetchOnApiEvents'
import type { HandoffProvenance } from '../../../handoffs/lib/handoffProvenance/handoffProvenance'

export type ConversationItem = {
  id: string
  type: string
  text?: string
  ctas?: AgentConversationCta[]
  /** Set on the human's answer to the agent's questions. */
  answers?: QuestionAnswerRecord[]
  /** Set on messages Agent Center delivered between conversations for a handoff. */
  provenance?: HandoffProvenance
  /** The message's handoff marker, which links it to the handoff record by id. */
  handoff?: unknown
  path?: string
  url?: string
  savedPath?: string
  result?: { path?: string; url?: string }
  createdAt?: string
  command?: string
  cwd?: string
  status?: string
  aggregatedOutput?: string
  exitCode?: number
  durationMs?: number
  changes?: { path: string; kind?: string; diff?: string }[]
  server?: string
  tool?: string
  arguments?: unknown
  error?: unknown
  query?: string
  phase?: string
  summary?: unknown
  content?: { type: string; text?: string; url?: string; path?: string }[]
  /** Set on `agentPlan` items: the agent's latest checklist for the turn. */
  plan?: AgentPlanItem[]
}

export type ConversationApproval = {
  id: string
  kind: 'command' | 'file' | 'permissions' | 'mcp' | 'other'
  title: string
  createdAt?: string
  command?: string
  cwd?: string
  reason?: string
  /** The MCP server that asks, for an `mcp` approval. */
  server?: string
  /** A page the MCP server asks the person to open. */
  url?: string
}

export type ConversationQuestionItem = {
  id: string
  question: string
  header?: string
  options?: { label: string; description?: string }[]
  multiSelect?: boolean
  detail?: string
}

export type ConversationQuestion = {
  id: string
  questions: ConversationQuestionItem[]
  createdAt?: string
}

export type Conversation = {
  run: AgentRun
  history: { turns?: { items: ConversationItem[] }[] } | null
  progress: string
  busy?: boolean
  approval?: ConversationApproval | null
  question?: ConversationQuestion | null
  historyError: string | null
  runtimeError?: string | null
  model?: string
  runtime?: 'codex' | 'dsh' | 'claude' | 'antigravity'
  agent?: { id: string; name: string }
  /** A chat agent's messages the server sends when it is idle. */
  messageQueue?: MessageQueueView
}

// A feature agent's run state lives in the feature; its chat in conversation files.
const FEATURE_CONVERSATION_EVENTS = ['features-changed', 'agent-conversations-changed']

const fetcher = (path: string): Promise<Conversation> => apiGet<Conversation>({ path })

export function useConversation(props: {
  featureId: string | null
  agentId?: string | null
  runId?: string | null
}): {
  conversation: Conversation | undefined
  conversationError: string | null
  mutateConversation: KeyedMutator<Conversation>
} {
  const path = props.featureId
    ? props.runId
      ? `/api/features/${encodeURIComponent(props.featureId)}/agents/${encodeURIComponent(props.runId)}`
      : props.agentId
        ? `/api/features/${encodeURIComponent(props.featureId)}/chat-agents/${encodeURIComponent(props.agentId)}/conversation`
        : null
    : null
  const { data, error, mutate } = useSWR<Conversation>(path, fetcher, {
    // Fast only while the run works or waits on the person; change events
    // refetch an idle one.
    refreshInterval: (current) =>
      !current ||
      current.busy ||
      current.approval ||
      current.question ||
      (current.messageQueue?.messages.length && !current.messageQueue.paused) ||
      current.run?.status === 'starting' ||
      current.run?.status === 'running'
        ? LIVE_CONVERSATION_POLL_MS
        : IDLE_CONVERSATION_POLL_MS,
    refreshWhenHidden: false,
    revalidateOnFocus: true,
    shouldRetryOnError: false,
    dedupingInterval: 750,
  })
  useRefetchOnApiEvents({
    types: FEATURE_CONVERSATION_EVENTS,
    refetch: () => (path ? mutate() : undefined),
  })
  return {
    conversation: data,
    conversationError: error
      ? error instanceof Error
        ? error.message
        : String(error)
      : null,
    mutateConversation: mutate,
  }
}
