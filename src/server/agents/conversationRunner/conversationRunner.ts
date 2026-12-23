import { startCodexTurn } from '../codexTurns/codexTurns'
import {
  createRuntimeActivity,
  type RuntimeActivity,
} from '../runtimeActivity/runtimeActivity'
import { providerActivityItems } from '../providerEvents/providerEvents'
import { readGitChanges, readGitRevision } from '../gitChanges/gitChanges'
import { SETUP_ASSISTANT_AGENT_TYPE_PROMPT } from '../../../schemas/agentType.schema'
import { providerSetupMessage } from '../../../modules/projectSetup/core/providerSetupSteps/providerSetupSteps'
import type { ProviderActivity } from '../../../schemas/providerEvent.schema'
import {
  ensureAgentWorktree,
  removeAgentWorktree,
  featureAgentWorktreeBranch,
} from '../../../core/agents/agentWorktrees/agentWorktrees'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  deleteAgentConversation,
  getAgentConversation,
  updateAgentConversation,
  updateAgentConversationInbox,
  updateAgentConversationRuntime,
  type AgentConversationInboxAction,
} from '../../../core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../../../core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { createClaudeProcessPool } from '../claudeProcessPool/createClaudeProcessPool'
import { conversationInstructions } from '../conversationInstructions/conversationInstructions'
import { deriveConversationTitle } from '../../../modules/conversations/core/conversationTitle/conversationTitle'
import { refineConversationTitle } from './utils/refineConversationTitle'
import {
  CodexSignInRequiredError,
  startCodexClient,
} from './utils/startCodexClient/startCodexClient'
import { decodeAttachments } from '../attachments/attachments'
import {
  agentModelRuntimeError,
  createAgentModelConnection,
  connectedModelChoice,
  readAgentModelSettings,
  type AgentModelConnection,
} from '../../../core/agents/agentModelSettings/agentModelSettings'
import type { AgentModelConfig } from '../../../schemas/agentModel.schema'
import type { ConversationHandoffMarker } from '../../../schemas/handoff.schema'
import {
  resolveConversationCapabilities,
  type ConversationCapabilities,
} from './utils/conversationCapabilities/conversationCapabilities'
import {
  type CodexClient,
  type ConversationInspection,
  type DshJob,
  type PendingQuestion,
  type ResolvedConversation,
} from './conversationRunnerTypes'
import {
  answerPendingQuestion,
  type AnswerQuestionArgs,
} from './utils/answerPendingQuestion/answerPendingQuestion'
import { isSetupConversation } from './utils/isSetupConversation/isSetupConversation'

import { createPerTurnConversation } from './createPerTurnConversation/createPerTurnConversation'

/** After a turn, its file changes and its plan (collapsed in the UI) stay on screen. */
const keepsAfterTurn = (activity: ProviderActivity): boolean =>
  activity.kind === 'plan' ||
  (activity.kind === 'activity' && activity.type === 'fileChange')

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/**
 * Runs a generic agent conversation at the repository root with the snapshot
 * prompt, model, and effort. It has no feature briefing, Agent Center CLI, or
 * approval surface: a custom prompt is configuration, not a permission boundary.
 */
export function createConversationRunner(props: {
  root: string
  command?: string
  dshCommand?: string
}) {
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
    rename: async (args: { conversationId: string; title: string }) => {
      const conversation = await enqueueSettle(() =>
        updateAgentConversation({
          root: props.root,
          id: args.conversationId,
          input: { title: args.title },
        }),
      )
      return { conversation }
    },
    /**
     * Names an untitled conversation from a first message the server is holding
     * (for example while another agent uses the shared checkout), so it does not
     * read as untitled until the message is delivered.
     */
    nameFromHeldMessage: async (args: {
      conversationId: string
      message: string
      attachments?: { name: string }[]
    }): Promise<void> => {
      const message = args.message.trim()
      const placeholder = deriveConversationTitle({
        message,
        ...(args.attachments ? { attachments: args.attachments } : {}),
      })
      if (!placeholder) return
      const named = await enqueueSettle(async () => {
        const conversation = await getAgentConversation({
          root: props.root,
          id: args.conversationId,
        })
        if (conversation.title || conversation.messages.some((m) => m.role === 'user'))
          return false
        await updateAgentConversation({
          root: props.root,
          id: args.conversationId,
          input: { title: placeholder },
        })
        return true
      })
      if (named)
        void refineConversationTitle({
          root: props.root,
          conversationId: args.conversationId,
          placeholder,
          message,
          ...(args.attachments ? { attachments: args.attachments } : {}),
          settle: enqueueSettle,
        })
    },
    inbox: async (args: {
      conversationId: string
      action: AgentConversationInboxAction
    }) => {
      const conversation = await enqueueSettle(() =>
        updateAgentConversationInbox({
          root: props.root,
          id: args.conversationId,
          action: args.action,
        }),
      )
      return { conversation }
    },
    remove: async (args: { conversationId: string }) => {
      if (
        dshJobs.get(args.conversationId)?.busy ||
        codexClients.get(args.conversationId)?.busy
      ) {
        throw new Error('This conversation is still responding. Stop it before deleting.')
      }
      claudePool.stop({ key: args.conversationId })
      const removed = await enqueueSettle(() =>
        deleteAgentConversation({ root: props.root, id: args.conversationId }),
      )
      await removeAgentWorktree({
        root: props.root,
        featureId: 'conversations',
        agentId: args.conversationId,
        branch: featureAgentWorktreeBranch({
          featureId: 'conversations',
          agentId: args.conversationId,
        }),
        force: true,
      })
      dshJobs.delete(args.conversationId)
      codexClients.delete(args.conversationId)
      return removed
    },
    inspect: async (args: {
      conversationId: string
    }): Promise<ConversationInspection> => {
      let conversation = await getAgentConversation({
        root: props.root,
        id: args.conversationId,
      })
      const job = dshJobs.get(args.conversationId)
      const client = codexClients.get(args.conversationId)
      const busy = Boolean(job?.busy || client?.busy)
      const progress = job?.busy ? job.progress : client?.busy ? client.progress : ''
      let runtimeError: string | null = null
      let runtime: AgentModelConfig['runtime'] | null = null
      try {
        const resolved = await resolveConversation(args.conversationId)
        conversation = {
          ...conversation,
          modelId: resolved.conversation.modelId,
          effort: resolved.conversation.effort,
        }
        runtime = resolved.model.runtime
        runtimeError = readinessFor(resolved.model)
      } catch (error) {
        runtimeError = errorMessage(error)
      }
      // A working state with no live job means the previous server stopped
      // mid-turn. Surface it as idle instead of leaving the UI spinning.
      if (!busy && conversation.workingSince) {
        conversation = await enqueueSettle(() =>
          updateAgentConversationRuntime({
            root: props.root,
            id: args.conversationId,
            patch: { workingSince: null },
          }),
        )
      }
      return {
        conversation,
        busy,
        progress,
        runtimeError,
        approval: job?.antigravity?.approval().approval ?? client?.approvals[0] ?? null,
        question: await readQuestion({ directory: job?.questionDirectory }),
        model: conversation.modelId,
        runtime,
        activities: providerActivityItems({
          activities: job
            ? job.busy
              ? job.activities
              : job.activities.filter(keepsAfterTurn)
            : client
              ? client.busy
                ? client.activities
                : client.activities.filter(keepsAfterTurn)
              : [],
        }).items,
      }
    },

    send: async (args: {
      conversationId: string
      message: string
      attachments?: { name: string; data: string }[]
      /** Marks a message Agent Center delivered for a handoff, so it is never shown as typed by the human. */
      handoff?: ConversationHandoffMarker
    }): Promise<{ delivered: boolean }> => {
      const message = args.message.trim()
      if (!message && !args.attachments?.length)
        throw new Error('Write a message or attach a file before sending.')
      const resolved = await resolveConversation(args.conversationId)
      const readiness = readinessFor(resolved.model)
      const setupConversation = isSetupConversation(resolved.conversation)
      if (readiness && !setupConversation) throw new Error(readiness)
      // A new project has no provider yet. The setup assistant answers with the
      // steps to connect one instead of failing with a runtime error.
      const replyWithProviderSteps = async (): Promise<{ delivered: boolean }> => {
        await enqueueSettle(() =>
          appendAgentConversationMessages({
            root: props.root,
            id: args.conversationId,
            messages: [
              ...(readiness ? [{ role: 'user' as const, text: message }] : []),
              {
                role: 'agent' as const,
                text: providerSetupMessage.text,
                ctas: providerSetupMessage.ctas,
              },
            ],
          }),
        )
        return { delivered: false }
      }
      if (readiness && setupConversation) {
        if (!message) throw new Error('Write a message before sending.')
        return replyWithProviderSteps()
      }
      const firstUserMessage =
        !resolved.conversation.title &&
        !resolved.conversation.messages.some((item) => item.role === 'user')
      const derivedTitle = firstUserMessage
        ? deriveConversationTitle({ message, attachments: args.attachments })
        : undefined
      if (
        dshJobs.get(args.conversationId)?.busy ||
        codexClients.get(args.conversationId)?.busy
      ) {
        throw new Error(
          'This conversation is still responding. Try again when it finishes.',
        )
      }
      const activity = createRuntimeActivity({
        root: props.root,
        model: resolved.model,
        identity: {
          agentId: resolved.conversation.id,
          conversationId: resolved.conversation.id,
          agentTypeId: resolved.conversation.typeId,
          workspaceId:
            resolved.conversation.workspaceBranch ?? resolved.conversation.workspaceId,
        },
      })
      const attachments: { id: string; name: string; path: string }[] = []
      const { files: decoded } = decodeAttachments({
        attachments: args.attachments ?? [],
      })
      const directory = join(
        props.root,
        '.agent-center',
        'conversation-attachments',
        args.conversationId,
      )
      try {
        if (decoded.length) await mkdir(directory, { recursive: true, mode: 0o700 })
        for (const file of decoded) {
          const id = randomUUID()
          const path = join(directory, id)
          await writeFile(path, file.data, { mode: 0o600, flag: 'wx' })
          attachments.push({ id, name: file.name, path })
        }
        await enqueueSettle(async () => {
          if (derivedTitle)
            await updateAgentConversation({
              root: props.root,
              id: args.conversationId,
              input: { title: derivedTitle },
            })
          await appendAgentConversationMessages({
            root: props.root,
            id: args.conversationId,
            activitySession: activity.session(),
            messages: [
              {
                role: 'user',
                text: message,
                attachments: attachments.map(({ id, name }) => ({ id, name })),
                ...(args.handoff ? { handoff: args.handoff } : {}),
              },
            ],
          })
        })
      } catch (error) {
        await Promise.all(attachments.map((file) => rm(file.path, { force: true })))
        throw error
      }
      // The first line is a placeholder until a model names the conversation.
      if (derivedTitle)
        void refineConversationTitle({
          root: props.root,
          conversationId: args.conversationId,
          placeholder: derivedTitle,
          message,
          ...(args.attachments ? { attachments: args.attachments } : {}),
          settle: enqueueSettle,
        })
      const legacySetupConversation =
        resolved.conversation.typeId === 'task' &&
        resolved.conversation.title === 'Project setup'
      const agentMessage = [
        // Older setup conversations used the Task type and snapshot the task
        // prompt, so keep the setup guidance for them. The built-in setup type
        // carries this prompt in its own system prompt.
        ...(legacySetupConversation ? [SETUP_ASSISTANT_AGENT_TYPE_PROMPT] : []),
        message,
        ...attachments.map((file) => `Attached file ${file.name}: ${file.path}`),
      ]
        .filter(Boolean)
        .join('\n')
      try {
        const connection = createAgentModelConnection({
          model: resolved.model,
          commandOverride: props.command,
          dshCommandOverride: props.dshCommand,
        })
        if (resolved.model.runtime !== 'codex') {
          return await sendDsh({
            activity,
            conversation: resolved.conversation,
            model: resolved.model,
            message: agentMessage,
            connection,
            attachmentDirectory: attachments.length ? directory : undefined,
          })
        }
        return await sendCodex({
          activity,
          conversation: resolved.conversation,
          model: resolved.model,
          message: agentMessage,
          connection,
        })
      } catch (error) {
        activity.finish({ status: 'failed' })
        if (setupConversation && error instanceof CodexSignInRequiredError)
          return replyWithProviderSteps()
        await enqueueSettle(() =>
          appendAgentConversationMessages({
            root: props.root,
            id: args.conversationId,
            messages: [{ role: 'error', text: errorMessage(error) }],
          }),
        ).catch(() => undefined)
        throw error
      }
    },

    respondToApproval: async (args: {
      conversationId: string
      approvalId: string
      decision: 'accept' | 'acceptForSession' | 'decline'
    }) => {
      const job = dshJobs.get(args.conversationId)
      if (
        job?.busy &&
        job.antigravity?.respondToApproval({
          id: args.approvalId,
          decision: args.decision,
        }).answered
      ) {
        job.activity.resolveApproval({ id: args.approvalId, decision: args.decision })
        return { ok: true }
      }
      const client = codexClients.get(args.conversationId)
      const approval = client?.approvals.find((item) => item.id === args.approvalId)
      if (!client || !approval) throw new Error('This approval is no longer pending.')
      const result =
        approval.kind === 'permissions'
          ? args.decision === 'decline'
            ? { permissions: {}, scope: 'turn' }
            : {
                permissions: approval.permissions ?? {},
                scope: args.decision === 'acceptForSession' ? 'session' : 'turn',
              }
          : { decision: args.decision }
      client.child.stdin.write(`${JSON.stringify({ id: approval.requestId, result })}\n`)
      client.approvals = client.approvals.filter((item) => item.id !== args.approvalId)
      client.activity?.resolveApproval({ id: approval.id, decision: args.decision })
      return { ok: true }
    },
    answerQuestion: async (args: AnswerQuestionArgs) => {
      const job = dshJobs.get(args.conversationId)
      return answerPendingQuestion({
        root: props.root,
        args,
        directory: job?.questionDirectory,
        question: await readQuestion({ directory: job?.questionDirectory }),
        activitySession: job?.activity.session(),
        enqueueSettle,
      })
    },

    stop: async (args: { conversationId: string }): Promise<{ stopped: boolean }> => {
      const job = dshJobs.get(args.conversationId)
      if (job?.busy) {
        job.stopped = true
        if (job.antigravity) job.antigravity.stop()
        else job.child.kill()
        await enqueueSettle(() =>
          updateAgentConversationRuntime({
            root: props.root,
            id: args.conversationId,
            patch: { workingSince: null },
          }),
        )
        return { stopped: true }
      }
      const client = codexClients.get(args.conversationId)
      if (!client?.busy) throw new Error('This conversation is not running.')
      if (!client.threadId)
        throw new Error('The conversation is still starting; try again in a moment.')
      const turnStart = client.turnStart
      if (!client.turnId && turnStart) await turnStart
      if (!client.busy || !turnStart || client.turnStart !== turnStart)
        return { stopped: false }
      const turnId = client.turnId
      if (!turnId) throw new Error('Codex did not return the ID of the active turn.')
      client.stopped = true
      try {
        await client.call('turn/interrupt', { threadId: client.threadId, turnId })
      } catch (error) {
        client.stopped = false
        throw error
      }
      await enqueueSettle(() =>
        updateAgentConversationRuntime({
          root: props.root,
          id: args.conversationId,
          patch: { workingSince: null },
        }),
      )
      return { stopped: true }
    },

    busy: (args: { conversationId: string }): boolean =>
      Boolean(
        dshJobs.get(args.conversationId)?.busy ||
        codexClients.get(args.conversationId)?.busy,
      ),

    close: (): void => {
      claudePool.close()
      dshJobs.forEach((job) => {
        if (job.busy) job.activity.finish({ status: 'interrupted' })
        job.child.kill()
        job.turnDirectories.forEach((directory) => {
          void rm(directory, { recursive: true, force: true }).catch(() => undefined)
        })
      })
      dshJobs.clear()
      codexClients.forEach((client) => {
        if (client.busy) client.activity?.finish({ status: 'interrupted' })
        client.child.kill()
      })
      codexClients.clear()
    },
  }
}

export type ConversationRunner = ReturnType<typeof createConversationRunner>
