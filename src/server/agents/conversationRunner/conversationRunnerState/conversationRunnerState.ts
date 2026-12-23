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
  updateAgentConversationRuntime,
} from '../../../../core/agents/agentConversations/agentConversations'
import {
  readAgentModelSettings,
  connectedModelChoice,
  agentModelRuntimeError,
  type AgentModelConnection,
} from '../../../../core/agents/agentModelSettings/agentModelSettings'
import type { AgentModelConfig } from '../../../../schemas/agentModel.schema'
import {
  type ConversationCapabilities,
  resolveConversationCapabilities,
} from '../utils/conversationCapabilities/conversationCapabilities'
import { conversationInstructions } from '../../conversationInstructions/conversationInstructions'
import { createPerTurnConversation } from '../createPerTurnConversation/createPerTurnConversation'
import type { RuntimeActivity } from '../../runtimeActivity/runtimeActivity'
import { ensureAgentWorktree } from '../../../../core/agents/agentWorktrees/agentWorktrees'
import { startCodexClient } from '../utils/startCodexClient/startCodexClient'
import { readGitChanges, readGitRevision } from '../../gitChanges/gitChanges'
import { startCodexTurn } from '../../codexTurns/codexTurns'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

/** After a turn, its file changes and its plan (collapsed in the UI) stay on screen. */
export const keepsAfterTurn = (activity: ProviderActivity): boolean =>
  activity.kind === 'plan' ||
  (activity.kind === 'activity' && activity.type === 'fileChange')

export const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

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

  const resolveConversation = async (
    conversationId: string,
  ): Promise<ResolvedConversation> => {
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
    if (
      choice.modelId !== conversation.modelId ||
      choice.effort !== conversation.effort
    ) {
      const updated = await enqueueSettle(() =>
        updateAgentConversation({ root: props.root, id: conversationId, input: choice }),
      )
      return { conversation: updated, model }
    }
    return { conversation, model }
  }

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

  const { sendDsh } = createPerTurnConversation({
    root: props.root,
    dshJobs,
    claudePool,
    enqueueSettle,
    capabilitiesFor,
    promptFor,
  })

  const sendCodex = async (args: {
    activity: RuntimeActivity
    conversation: ResolvedConversation['conversation']
    model: AgentModelConfig
    message: string
    connection: AgentModelConnection
  }): Promise<{ delivered: boolean }> => {
    const runtimeRoot =
      args.conversation.agentWorktree !== false
        ? (
            await ensureAgentWorktree({
              root: props.root,
              featureId: 'conversations',
              agentId: args.conversation.id,
            })
          ).path
        : props.root
    const capabilities = await capabilitiesFor(args.conversation)
    const capabilityKey = JSON.stringify(capabilities.servers)
    const previous = codexClients.get(args.conversation.id)
    // The app server keeps its MCP servers for its lifetime; restart it when they change.
    if (previous && !previous.busy && previous.capabilityKey !== capabilityKey) {
      codexClients.delete(args.conversation.id)
      previous.child.kill()
    }
    const existing = codexClients.get(args.conversation.id)
    const client =
      existing ??
      (await startCodexClient({
        root: props.root,
        conversationId: args.conversation.id,
        typeName: args.conversation.typeName,
        connection: args.connection,
        runtimeRoot,
        additionalServers: capabilities.servers,
        codexClients,
        enqueueSettle,
      }))
    client.capabilityKey = capabilityKey
    try {
      if (args.conversation.threadId) {
        await client.call('thread/resume', {
          threadId: args.conversation.threadId,
          cwd: runtimeRoot,
          approvalPolicy: 'never',
        })
        client.threadId = args.conversation.threadId
      } else {
        const result = await client.call('thread/start', {
          cwd: runtimeRoot,
          model: args.model.model,
          approvalPolicy: 'never',
          developerInstructions: await promptFor(args.conversation, capabilities),
        })
        const threadId = result?.thread?.id
        if (typeof threadId !== 'string' || !threadId)
          throw new Error('Codex did not return a thread ID.')
        await enqueueSettle(() =>
          updateAgentConversationRuntime({
            root: props.root,
            id: args.conversation.id,
            patch: { threadId },
          }),
        )
        client.threadId = threadId
      }
      client.activity = args.activity
      args.activity.setNativeSession({
        id: client.threadId!,
        resumed: Boolean(args.conversation.threadId),
      })
      client.runtimeRoot = runtimeRoot
      client.baseline = await readGitChanges({ root: runtimeRoot })
      client.startRevision = await readGitRevision({ root: runtimeRoot })
      client.busy = true
      client.progress = ''
      client.activities = []
      client.stopped = false
      await startCodexTurn({
        client,
        params: {
          threadId: client.threadId,
          model: args.model.model,
          effort: args.conversation.effort,
          input: [
            {
              type: 'text',
              // A resumed thread keeps the instructions it started with, so current
              // handoff guidance rides along with each message instead.
              text:
                args.conversation.threadId && capabilities.guidance
                  ? `${capabilities.guidance}\n\n${args.message}`
                  : args.message,
              text_elements: [],
            },
          ],
        },
      })
      return { delivered: true }
    } catch (error) {
      client.busy = false
      throw error
    }
  }

  const readQuestion = async (props2: {
    directory?: string
  }): Promise<PendingQuestion | null> => {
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

  return {
    props,
    dshJobs,
    claudePool,
    codexClients,
    enqueueSettle,
    resolveConversation,
    readinessFor,
    promptFor,
    capabilitiesFor,
    sendDsh,
    sendCodex,
    readQuestion,
  }
}

export type ConversationRunnerState = ReturnType<typeof createConversationRunnerState>
