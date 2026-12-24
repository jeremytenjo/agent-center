import type { ProviderActivity } from '../../../../schemas/providerEvent.schema'
import type {
  DshJob,
  CodexClient,
  ResolvedConversation,
  PendingQuestion,
} from '../conversationRunnerTypes'
import { createClaudeProcessPool } from '../../claudeProcessPool/createClaudeProcessPool'
import {
  getAgentConversation,
  updateAgentConversation,
} from '../../../../core/agents/agentConversations/agentConversations'
import {
  readAgentModelSettings,
  connectedModelChoice,
  agentModelRuntimeError,
} from '../../../../core/agents/agentModelSettings/agentModelSettings'
import type { AgentModelConfig } from '../../../../schemas/agentModel.schema'
import {
  type ConversationCapabilities,
  resolveConversationCapabilities,
} from '../utils/conversationCapabilities/conversationCapabilities'
import { conversationInstructions } from '../../conversationInstructions/conversationInstructions'
import { createPerTurnConversation } from '../createPerTurnConversation/createPerTurnConversation'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { sendCodexTurn } from '../utils/sendCodexTurn/sendCodexTurn'
import {
  retryOnCheaperModel,
  type FallbackAttempts,
} from '../retryOnCheaperModel/retryOnCheaperModel'

/** After a turn, its file changes and its plan (collapsed in the UI) stay on screen. */
export const keepsAfterTurn = (activity: ProviderActivity): boolean =>
  activity.kind === 'plan' ||
  (activity.kind === 'activity' && activity.type === 'fileChange')

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** A conversation and the enabled model it runs on, recording a fallback model. */
async function resolveConversationModel(props: {
  root: string
  conversationId: string
  enqueueSettle: <T>(operation: () => Promise<T>) => Promise<T>
}): Promise<ResolvedConversation> {
  const { conversationId, enqueueSettle } = props
  const conversation = await getAgentConversation({
    root: props.root,
    id: conversationId,
  })
  const { settings } = await readAgentModelSettings({ root: props.root })
  // A model from a provider the accounts never connected runs on their default.
  const choice = connectedModelChoice({
    settings,
    modelId: conversation.modelId,
    effort: conversation.effort,
  })
  const model = settings.models.find(
    (candidate) => candidate.id === choice.modelId && candidate.enabled,
  )
  if (!model) {
    throw new Error(
      `The model "${choice.modelId}" is not enabled in Agent Center model settings. Choose an enabled model before sending.`,
    )
  }
  const efforts = model.efforts?.length ? model.efforts : ['low', 'medium', 'high']
  if (!efforts.includes(choice.effort)) {
    throw new Error(`This model supports ${efforts.join(', ')} effort.`)
  }
  // Record the fallback so the conversation shows the model it runs on.
  if (choice.modelId !== conversation.modelId || choice.effort !== conversation.effort) {
    const updated = await enqueueSettle(() =>
      updateAgentConversation({ root: props.root, id: conversationId, input: choice }),
    )
    return { conversation: updated, model }
  }
  return { conversation, model }
}

/** The first complete question file a turn wrote to its question folder. */
export async function readQuestion(props2: {
  directory?: string
}): Promise<PendingQuestion | null> {
  if (!props2.directory) return null
  const names = await readdir(props2.directory).catch(() => [])
  for (const name of names
    .filter((item) => /^question-[a-f0-9-]+\.json$/.test(item))
    .sort()) {
    try {
      const question = JSON.parse(
        await readFile(join(props2.directory, name), 'utf8'),
      ) as PendingQuestion
      if (question?.id && Array.isArray(question.questions)) return question
    } catch {
      /* A question may still be written. */
    }
  }
  return null
}

export type ConversationRunnerProps = {
  root: string
  command?: string
  dshCommand?: string
}

/** The processes, clients and helpers one conversation runner shares across its turns. */
export function createConversationRunnerState(props: ConversationRunnerProps) {
  const dshJobs = new Map<string, DshJob>()
  // One warm Claude Code process per conversation, reused across turns.
  const { pool: claudePool } = createClaudeProcessPool()
  const codexClients = new Map<string, CodexClient>()

  // A turn's session, final message, and completion state arrive as separate
  // async events. Serialize every conversation write from this runner so an
  // earlier event cannot be lost by a later read-modify-write.
  let settleQueue: Promise<unknown> = Promise.resolve()
  const enqueueSettle = <T>(operation: () => Promise<T>): Promise<T> => {
    const run = settleQueue.then(operation, operation)
    settleQueue = run.then(
      () => undefined,
      () => undefined,
    )
    return run
  }

  const resolveConversation = (conversationId: string) =>
    resolveConversationModel({ root: props.root, conversationId, enqueueSettle })

  const readinessFor = (model: AgentModelConfig): string | null =>
    agentModelRuntimeError({
      model,
      commandOverride: props.command,
      dshCommandOverride: props.dshCommand,
    })

  const promptFor = (
    conversation: ResolvedConversation['conversation'],
    capabilities: ConversationCapabilities,
  ) =>
    // The snapshot's type, prompt and subject, with current runtime tools.
    conversationInstructions({
      ...conversation,
      root: props.root,
      runtimeGuidance: capabilities.guidance,
    })
  const capabilitiesFor = async (conversation: ResolvedConversation['conversation']) =>
    (await resolveConversationCapabilities({ root: props.root, conversation }))
      .capabilities

  // A turn whose model ran out of credits moves to a cheaper model. It runs
  // after the failed turn settled, so it never waits inside the settle queue.
  const fallbackAttempts: FallbackAttempts = new Map()
  const onTurnFailed = (input: { conversationId: string; failure: string }): void => {
    setImmediate(() => {
      void retryOnCheaperModel(state, input).catch(() => undefined)
    })
  }

  const { sendDsh } = createPerTurnConversation({
    root: props.root,
    dshJobs,
    claudePool,
    enqueueSettle,
    capabilitiesFor,
    promptFor,
    onTurnFailed,
  })

  const base = {
    props,
    fallbackAttempts,
    onTurnFailed,
    dshJobs,
    claudePool,
    codexClients,
    enqueueSettle,
    resolveConversation,
    readinessFor,
    promptFor,
    capabilitiesFor,
    sendDsh,
    readQuestion,
  }
  const sendCodex = (args: Omit<Parameters<typeof sendCodexTurn>[0], 'state'>) =>
    sendCodexTurn({ state: base, ...args })
  const state = { ...base, sendCodex }
  return state
}

export type ConversationRunnerState = ReturnType<typeof createConversationRunnerState>
