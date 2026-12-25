import { antigravityTurn } from '../../antigravityTurn/antigravityTurn'
import { type RuntimeActivity } from '../../runtimeActivity/runtimeActivity'
import {
  applyProviderEvents,
  failedTurnMessages,
  translateProviderEvent,
} from '../../providerEvents/providerEvents'
import {
  appendWorkingTreeChanges,
  dropFileChangeActivities,
  readGitChanges,
  turnFileChanges,
  readGitRevision,
} from '../../gitChanges/gitChanges'
import {
  claudeSignInRequiredMessage,
  providerSetupMessage,
} from '../../../../modules/projectSetup/core/providerSetupSteps/providerSetupSteps'
import {
  isClaudeSignInFailure,
  resumableSessionId,
  storedPerTurnSessionId,
  type PerTurnEvent,
} from '../../claudeStream/claudeStream'
import {
  freshSessionMessage,
  isMissingClaudeSessionError,
} from '../../claudeStream/missingClaudeSession/missingClaudeSession'
import { prepareRuntimeCapabilities } from '../../agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'
import { createRuntimeTurnHandlers } from '../../turnEngine/runtimeTurnHandlers/runtimeTurnHandlers'
import { spawnDshTurn } from '../../turnEngine/spawnDshTurn/spawnDshTurn'
import { startClaudeTurn } from '../../turnEngine/startClaudeTurn/startClaudeTurn'
import { finalTurnError } from '../../turnEngine/finalTurnError/finalTurnError'
import { writeDshPatch } from '../../turnEngine/writeDshPatch/writeDshPatch'
import { ensureAgentWorktree } from '../../../../core/agents/agentWorktrees/agentWorktrees'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { updateAgentConversationRuntime } from '../../../../core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../../../../core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { createClaudeProcessPool } from '../../claudeProcessPool/createClaudeProcessPool'
import { resolveFeaturesRoot } from '../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { conversationInstructions } from '../../conversationInstructions/conversationInstructions'
import {
  changedFeaturePaths,
  restoreFeatureTree,
  snapshotFeatureTree,
} from '../../featureWriteGuard/featureWriteGuard'
import {
  resolveDshHome,
  type AgentModelConnection,
} from '../../../../core/agents/agentModelSettings/agentModelSettings'
import type { AgentModelConfig } from '../../../../schemas/agentModel.schema'
import { type ConversationCapabilities } from '../utils/conversationCapabilities/conversationCapabilities'
import {
  type DshEvent,
  type DshJob,
  type ResolvedConversation,
} from '../conversationRunnerTypes'
import { isSetupConversation } from '../utils/isSetupConversation/isSetupConversation'

export function createPerTurnConversation(props: {
  root: string
  dshJobs: Map<string, DshJob>
  claudePool: ReturnType<typeof createClaudeProcessPool>['pool']
  enqueueSettle: <T>(operation: () => Promise<T>) => Promise<T>
  capabilitiesFor: (
    conversation: ResolvedConversation['conversation'],
  ) => Promise<ConversationCapabilities>
  promptFor: (
    conversation: ResolvedConversation['conversation'],
    capabilities: ConversationCapabilities,
  ) => ReturnType<typeof conversationInstructions>
  /** Called once a failed turn settled, with the failure it recorded. */
  onTurnFailed?: (input: { conversationId: string; failure: string }) => void
}) {
  const { dshJobs, claudePool, enqueueSettle, capabilitiesFor, promptFor } = props

  const finishDsh = (
    job: DshJob,
    props2: {
      conversationId: string
      text?: string
      error?: string
      terminal?: 'completed' | 'interrupted' | 'failed'
    },
  ): void => {
    if (job.finished) return
    job.finished = true
    job.progress = ''
    // Set when the turn recorded a failure another model might not have.
    let failure: string | undefined
    void enqueueSettle(async () => {
      try {
        // A general conversation may change the repository, never its features.
        if (!job.stopped) {
          const featureWrites = await changedFeaturePaths({
            root: props.root,
            snapshot: job.featureSnapshot,
          })
          if (featureWrites.length > 0) {
            await restoreFeatureTree({ root: props.root, snapshot: job.featureSnapshot })
            props2 = {
              ...props2,
              error: `This agent changed ${job.featuresPath}/** (${featureWrites.join(', ')}). Those changes were reverted; features belong to Agent Center.`,
            }
          }
        }
        if (!job.stopped)
          await appendWorkingTreeChanges({
            root: job.runtimeRoot,
            activities: job.activities,
            baseline: job.baseline,
            ...(job.startRevision ? { revision: job.startRevision } : {}),
          }).catch(() => undefined)
        job.end()
        await Promise.all(
          job.turnDirectories.map((directory) =>
            rm(directory, { recursive: true, force: true }).catch(() => undefined),
          ),
        )
        const terminal = job.stopped
          ? 'interrupted'
          : props2.terminal === 'interrupted'
            ? 'interrupted'
            : props2.error
              ? 'failed'
              : 'completed'
        const changes = turnFileChanges(job.activities)
        job.activity.finish({
          status: terminal,
          observedTurn: props2.terminal === 'completed',
          changes:
            !job.stopped && !props2.error && !props2.text?.trim()
              ? changes.length
              : undefined,
        })
        if (job.stopped) {
          await updateAgentConversationRuntime({
            root: props.root,
            id: props2.conversationId,
            patch: { workingSince: null },
          }).catch(() => undefined)
          return
        }
        // The final message keeps the turn's changes so its card survives later turns.
        if (props2.error) {
          const signInRequired =
            job.runtime === 'claude' && isClaudeSignInFailure(props2.error)
          const setupSignIn = signInRequired && job.setupConversation
          if (!signInRequired) failure = props2.error
          await appendAgentConversationMessages({
            root: props.root,
            id: props2.conversationId,
            activitySession: job.activity.session(),
            messages: failedTurnMessages({
              activities: job.activities,
              text: props2.text,
              error: props2.error,
              omitPartial: setupSignIn,
              errorMessage: setupSignIn
                ? {
                    role: 'agent' as const,
                    text: providerSetupMessage.text,
                    ctas: providerSetupMessage.ctas,
                  }
                : {
                    role: 'error' as const,
                    text: signInRequired ? claudeSignInRequiredMessage : props2.error,
                    changes,
                  },
            }).messages,
          })
            .then(() => dropFileChangeActivities(job.activities))
            .catch(() => undefined)
          return
        }
        const text = props2.text?.trim()
        if (text) {
          await appendAgentConversationMessages({
            root: props.root,
            id: props2.conversationId,
            activitySession: job.activity.session(),
            messages: [{ role: 'agent', text, changes }],
          })
            .then(() => dropFileChangeActivities(job.activities))
            .catch(() => undefined)
          return
        }
        await updateAgentConversationRuntime({
          root: props.root,
          id: props2.conversationId,
          patch: { workingSince: null },
        }).catch(() => undefined)
      } finally {
        // Keep the turn busy until every write settles so an observer never sees
        // idle while the final message is still being persisted.
        job.busy = false
      }
      if (failure)
        props.onTurnFailed?.({ conversationId: props2.conversationId, failure })
    })
  }

  const sendDsh = async (args: {
    activity: RuntimeActivity
    conversation: ResolvedConversation['conversation']
    model: AgentModelConfig
    message: string
    connection: AgentModelConnection
    attachmentDirectory?: string
    // Set on the retry after a session Claude could not resume; never retried again.
    freshSession?: boolean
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
    const featureSnapshot = await snapshotFeatureTree({ root: props.root })
    const { featuresPath } = await resolveFeaturesRoot({ root: props.root })
    const capabilities = await capabilitiesFor(args.conversation)
    const additionalServers = capabilities.servers
    const prompt = await promptFor(args.conversation, capabilities)
    const runtime = args.model.runtime
    if (runtime === 'codex') throw new Error('Codex requires its app server.')
    const runtimeLabel =
      runtime === 'antigravity'
        ? 'Antigravity'
        : runtime === 'claude'
          ? 'Claude Code'
          : 'The DeepSeek harness'
    const sessionId = resumableSessionId({
      runtime,
      stored: args.conversation.dshSessionId,
    })
    const browserAgentId = `conversation:${args.conversation.id}`
    const startRevision = await readGitRevision({ root: runtimeRoot })
    const changesBaseline = await readGitChanges({ root: runtimeRoot })
    // What every turn runs with. A warm Claude process keeps it, so nothing here changes per turn.
    const stableEnv: NodeJS.ProcessEnv = {
      ...args.connection.env,
      ...(runtime === 'dsh' ? { DSH_HOME: resolveDshHome({ root: props.root }) } : {}),
      AC_ROOT: props.root,
      AC_CONVERSATION_ID: args.conversation.id,
      AC_AGENT_TYPE_NAME: args.conversation.typeName,
    }
    const { handlers } = createRuntimeTurnHandlers({
      runtime,
      onEvent: (event) => handleEvent(event),
      onError: (error) => {
        void finishDsh(job, {
          conversationId: args.conversation.id,
          error: error.message,
        })
      },
      onExit: ({ code, stderr }) => {
        if (job.finished) return
        const error = job.stopped
          ? undefined
          : stderr.trim() || `${runtimeLabel} exited with code ${String(code)}.`
        void finishDsh(job, {
          conversationId: args.conversation.id,
          ...(error ? { error } : {}),
        })
      },
    })
    const startAcpTurn = async () => {
      const questionDirectory = await mkdtemp(join(tmpdir(), 'ac-antigravity-questions-'))
      try {
        const { launch } = await prepareRuntimeCapabilities({
          runtime,
          browserAgentId,
          additionalServers,
        })
        const antigravity = antigravityTurn({
          command: args.connection.command,
          cwd: runtimeRoot,
          addDirs: [
            questionDirectory,
            ...(args.attachmentDirectory ? [args.attachmentDirectory] : []),
          ],
          env: { ...stableEnv, AC_QUESTION_DIR: questionDirectory },
          model: args.model.model,
          effort: args.conversation.effort,
          sessionId,
          systemPrompt: [prompt, ...launch.promptAddenda].filter(Boolean).join('\n\n'),
          message: args.message,
          mcpServers: launch.mcpServers,
          onEvent: (event) => handleEvent(event),
          onApproval: (approval) => args.activity.observe({ normalized: [approval] }),
        })
        return {
          child: antigravity.child,
          end: antigravity.end,
          questionDirectory,
          turnDirectories: [questionDirectory],
          antigravity,
        }
      } catch (error) {
        await rm(questionDirectory, { recursive: true, force: true }).catch(
          () => undefined,
        )
        throw error
      }
    }
    const startCliTurn = () =>
      runtime === 'claude'
        ? (async () => {
            const turn = await startClaudeTurn({
              pool: claudePool,
              key: args.conversation.id,
              signature: {
                command: args.connection.command,
                model: args.model.model,
                effort: args.conversation.effort,
                runtimeRoot,
                prompt,
                browserAgentId,
                additionalServers,
                stableEnv,
              },
              ...(sessionId ? { sessionId } : {}),
              command: args.connection.command,
              claudeOptions: {
                model: args.model.model,
                effort: args.conversation.effort,
              },
              systemPrompt: prompt,
              systemPromptFileName: 'prompt.md',
              capabilities: { browserAgentId, additionalServers },
              cwd: runtimeRoot,
              env: ({ directory, systemPromptFile }) => ({
                ...stableEnv,
                AC_QUESTION_DIR: join(directory, 'questions'),
                AC_AGENT_PROMPT_FILE: systemPromptFile,
              }),
              message: args.message,
              handlers,
            })
            return { ...turn, turnDirectories: [] }
          })()
        : (async () => {
            const promptDirectory = await mkdtemp(
              join(tmpdir(), 'ac-conversation-prompt-'),
            )
            const questionDirectory = await mkdtemp(
              join(tmpdir(), 'ac-conversation-questions-'),
            )
            const promptFile = join(promptDirectory, 'prompt.md')
            await writeFile(promptFile, prompt, { mode: 0o600 })
            const patch = await writeDshPatch({
              root: props.root,
              model: args.model,
              effort: args.conversation.effort,
              browserAgentId,
              additionalServers,
              plugin: 'agent-context',
              directoryPrefix: 'ac-conversation-dsh-',
            })
            const { child } = spawnDshTurn({
              command: args.connection.command,
              patchFile: patch.file,
              ...(sessionId ? { sessionId } : {}),
              cwd: runtimeRoot,
              env: {
                ...stableEnv,
                AC_QUESTION_DIR: questionDirectory,
                AC_AGENT_PROMPT_FILE: promptFile,
              },
              message: args.message,
              handlers,
            })
            return {
              child,
              end: () => undefined,
              questionDirectory,
              turnDirectories: [patch.directory, promptDirectory, questionDirectory],
            }
          })()
    const started: {
      antigravity?: ReturnType<typeof antigravityTurn>
      child: ChildProcessWithoutNullStreams
      end: () => void
      questionDirectory: string
      turnDirectories: string[]
    } = await (runtime === 'antigravity' ? startAcpTurn() : startCliTurn())
    const job: DshJob = {
      runtime,
      activity: args.activity,
      setupConversation: isSetupConversation(args.conversation),
      child: started.child,
      antigravity: started.antigravity,
      busy: true,
      progress: 'Starting agent…',
      runtimeRoot,
      baseline: changesBaseline,
      startRevision,
      questionDirectory: started.questionDirectory,
      turnDirectories: started.turnDirectories,
      end: started.end,
      featureSnapshot,
      featuresPath,
      activities: [],
      sequence: 0,
    }
    dshJobs.set(args.conversation.id, job)
    const handleEvent = (event: DshEvent | PerTurnEvent): void => {
      const normalized = translateProviderEvent({
        provider: runtime,
        input:
          event.type === 'tool_call' && !event.callId
            ? { ...event, callId: `anonymous-${++job.sequence}` }
            : event,
      }).events
      args.activity.observe({ normalized, aggregateFileChanges: true })
      job.activities = applyProviderEvents({
        activities: job.activities,
        events: normalized,
      }).activities
      normalized.forEach((item) => {
        if (item.kind === 'message' && item.text.trim())
          job.progress = item.text.slice(-4000)
        if (item.kind === 'reasoning' && item.text.trim())
          job.progress = item.text.slice(-4000)
      })
      if (event.type === 'session' && typeof event.sessionId === 'string') {
        args.activity.setNativeSession({
          id: event.sessionId,
          resumed: event.sessionId === sessionId,
        })
        void enqueueSettle(() =>
          updateAgentConversationRuntime({
            root: props.root,
            id: args.conversation.id,
            patch: {
              dshSessionId: storedPerTurnSessionId({
                runtime,
                sessionId: event.sessionId!,
              }).sessionId,
            },
          }),
        ).catch(() => undefined)
        return
      }
      if (event.type === 'status') {
        if (event.phase === 'step_start') job.progress = 'Agent is working…'
        return
      }
      if (event.type === 'final') {
        const error = finalTurnError({ event, runtimeLabel })
        if (
          runtime === 'claude' &&
          sessionId &&
          !args.freshSession &&
          isMissingClaudeSessionError(error)
        ) {
          // The process exits next; the retry, not that exit, settles this turn.
          job.finished = true
          void restartInFreshSession(job, args)
          return
        }
        if (
          sessionId &&
          event.reason?.kind === 'completed' &&
          !args.activity.session().nativeSessionId
        )
          args.activity.setNativeSession({ id: sessionId, resumed: true })
        void finishDsh(job, {
          conversationId: args.conversation.id,
          text: event.text ?? '',
          terminal: normalized.flatMap((item) =>
            item.kind === 'turn' && item.status !== 'running' ? [item.status] : [],
          )[0],
          ...(error ? { error } : {}),
        })
      }
    }
    void started.antigravity?.run()
    return { delivered: true }
  }

  // Claude could not resume the stored session (it was saved under another
  // Claude account or folder). Forget it and run the same turn in a new
  // session that gets the earlier thread as context.
  const restartInFreshSession = async (
    job: DshJob,
    args: Parameters<typeof sendDsh>[0],
  ): Promise<void> => {
    job.end()
    claudePool.stop({ key: args.conversation.id })
    try {
      await enqueueSettle(() =>
        updateAgentConversationRuntime({
          root: props.root,
          id: args.conversation.id,
          patch: { dshSessionId: null },
        }),
      )
      await sendDsh({
        ...args,
        conversation: { ...args.conversation, dshSessionId: undefined },
        message: freshSessionMessage({
          messages: args.conversation.messages,
          message: args.message,
        }),
        freshSession: true,
      })
    } catch (error) {
      job.finished = false
      finishDsh(job, {
        conversationId: args.conversation.id,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return { sendDsh }
}
