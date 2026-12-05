import { antigravityTurn } from '../antigravityTurn/antigravityTurn'
import {
  createRuntimeActivity,
  type RuntimeActivity,
} from '../runtimeActivity/runtimeActivity'
import { recordQuestionAnswers } from '../../../core/agents/questionAnswers/questionAnswers'
import {
  applyProviderEvents,
  providerActivityItems,
  translateProviderEvent,
} from '../providerEvents/providerEvents'
import {
  appendWorkingTreeChanges,
  dropFileChangeActivities,
  readGitChanges,
  turnFileChanges,
  readGitRevision,
  type GitChange,
} from '../gitChanges/gitChanges'
import {
  SETUP_ASSISTANT_AGENT_TYPE_ID,
  SETUP_ASSISTANT_AGENT_TYPE_PROMPT,
} from '../../../schemas/agentType.schema'
import {
  claudeSignInRequiredMessage,
  codexSignInRequiredMessage,
  providerSetupMessage,
} from '../../../lib/projectSetup/providerSetupSteps'
import {
  claudeTurnArgs,
  isClaudeSignInFailure,
  resumableSessionId,
  storedPerTurnSessionId,
  translateClaudeLine,
  type PerTurnEvent,
} from '../claudeStream/claudeStream'
import { prepareRuntimeCapabilities } from '../agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'
import type { ProviderActivity } from '../../../schemas/providerEvent.schema'
import {
  ensureAgentWorktree,
  removeAgentWorktree,
  featureAgentWorktreeBranch,
} from '../../../core/agents/agentWorktrees/agentWorktrees'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { pathToFileURL } from 'node:url'

import {
  appendAgentConversationMessages,
  deleteAgentConversation,
  getAgentConversation,
  updateAgentConversation,
  updateAgentConversationInbox,
  updateAgentConversationRuntime,
  type AgentConversationInboxAction,
} from '../../../core/agents/agentConversations/agentConversations'
import {
  createClaudeProcessPool,
  type ClaudeTurnHandlers,
} from '../claudeProcessPool/createClaudeProcessPool'
import { resolveFeaturesRoot } from '../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { conversationInstructions } from '../conversationInstructions/conversationInstructions'
import { deriveConversationTitle } from '../../../lib/conversationTitle/conversationTitle'
import { decodeAttachments } from '../attachments/attachments'
import {
  changedFeaturePaths,
  restoreFeatureTree,
  snapshotFeatureTree,
  type FeatureTreeSnapshot,
} from '../featureWriteGuard/featureWriteGuard'
import { describeCodexTurnFailure } from '../runtimeFailures/runtimeFailures'
import {
  agentModelRuntimeError,
  createAgentModelConnection,
  connectedModelChoice,
  readAgentModelSettings,
  resolveDshHome,
  type AgentModelConnection,
} from '../../../core/agents/agentModelSettings/agentModelSettings'
import type { AgentModelConfig } from '../../../schemas/agentModel.schema'

type RpcMessage = {
  id?: number | string
  method?: string
  params?: Record<string, any>
  result?: any
  error?: { message?: string }
}

type DshEvent = {
  type?: string
  sessionId?: string
  phase?: string
  text?: string
  reason?: { kind?: string; error?: { message?: string } }
  callId?: string
  tool?: string
  input?: unknown
  status?: string
  result?: string
  error?: string
}

type DshJob = {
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

type PendingApproval = {
  id: string
  requestId: number | string
  kind: 'command' | 'file' | 'permissions' | 'other'
  title: string
  command?: string
  cwd?: string
  reason?: string
  permissions?: Record<string, unknown>
}
type PendingQuestion = { id: string; questions: unknown[]; createdAt?: string }

type CodexClient = {
  activity?: RuntimeActivity
  child: ChildProcessWithoutNullStreams
  busy: boolean
  progress: string
  approvals: PendingApproval[]
  activities: ProviderActivity[]
  stopped?: boolean
  threadId?: string
  runtimeRoot: string
  baseline: GitChange[]
  startRevision: string | null
  call: (method: string, params: unknown) => Promise<any>
  notify: (method: string, params?: unknown) => void
}

type ResolvedConversation = {
  conversation: Awaited<ReturnType<typeof getAgentConversation>>
  model: AgentModelConfig
}

export type ConversationInspection = {
  conversation: Awaited<ReturnType<typeof getAgentConversation>>
  busy: boolean
  progress: string
  runtimeError: string | null
  approval: PendingApproval | null
  question: PendingQuestion | null
  model: string
  runtime: AgentModelConfig['runtime'] | null
  activities: ReturnType<typeof providerActivityItems>['items']
}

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
/** The project's Codex account is signed out; setup answers with steps instead. */
class CodexSignInRequiredError extends Error {
  constructor() {
    super(codexSignInRequiredMessage)
    this.name = 'CodexSignInRequiredError'
  }
}

/** The built-in Project setup conversation, including legacy Task-typed ones. */
function isSetupConversation(conversation: { title?: string; typeId: string }): boolean {
  return (
    conversation.title === 'Project setup' &&
    (conversation.typeId === SETUP_ASSISTANT_AGENT_TYPE_ID ||
      conversation.typeId === 'task')
  )
}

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

  const promptFor = (conversation: ResolvedConversation['conversation']) =>
    conversationInstructions({
      root: props.root,
      typeId: conversation.typeId,
      typeName: conversation.typeName,
      systemPrompt: conversation.systemPrompt,
    })

  const writeDshPatch = async (
    model: AgentModelConfig,
    effort: string,
    browserAgentId: string,
  ): Promise<{ directory: string; file: string }> => {
    const directory = await mkdtemp(join(tmpdir(), 'ac-conversation-dsh-'))
    const file = join(directory, 'model.yml')
    const bridgeUrl = pathToFileURL(
      join(
        props.root,
        'integrations',
        'agent-center',
        'dsh-plugins',
        'agent-context',
        'index.js',
      ),
    ).href
    const { launch: dshCapabilities } = await prepareRuntimeCapabilities({
      runtime: 'dsh',
      browserAgentId,
    })
    await writeFile(
      file,
      [
        '- id: agent-default-model',
        '  name: "@deepseek-ai/dsh-agent-default-model"',
        '  config:',
        '    provider: deepseek-official',
        `    model: ${JSON.stringify(model.model)}`,
        `    reasoningEffort: ${JSON.stringify(effort)}`,
        '- insert:',
        '    - id: agent-center-agent-context',
        `      name: ${JSON.stringify(bridgeUrl)}`,
        ...dshCapabilities.dshPatchLines,
        '',
      ].join('\n'),
      { mode: 0o600 },
    )
    return { directory, file }
  }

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
          await appendAgentConversationMessages({
            root: props.root,
            id: props2.conversationId,
            activitySession: job.activity.session(),
            messages: [
              signInRequired && job.setupConversation
                ? {
                    role: 'agent',
                    text: providerSetupMessage.text,
                    ctas: providerSetupMessage.ctas,
                  }
                : {
                    role: 'error',
                    text: signInRequired ? claudeSignInRequiredMessage : props2.error,
                    changes,
                  },
            ],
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
    })
  }

  const sendDsh = async (args: {
    activity: RuntimeActivity
    conversation: ResolvedConversation['conversation']
    model: AgentModelConfig
    message: string
    connection: AgentModelConnection
    attachmentDirectory?: string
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
    const prompt = await promptFor(args.conversation)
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
    let stderr = ''
    const claudeState = { text: '' }
    const handlers: ClaudeTurnHandlers = {
      line: (parsed) => {
        if (runtime === 'claude')
          translateClaudeLine({ line: parsed, state: claudeState }).forEach(handleEvent)
        else handleEvent(parsed as DshEvent)
      },
      stderr: (chunk) => {
        stderr = (stderr + chunk).slice(-4000)
      },
      error: (error) => {
        void finishDsh(job, {
          conversationId: args.conversation.id,
          error: error.message,
        })
      },
      exit: (code) => {
        if (job.finished) return
        const error = job.stopped
          ? undefined
          : stderr.trim() || `${runtimeLabel} exited with code ${String(code)}.`
        void finishDsh(job, {
          conversationId: args.conversation.id,
          ...(error ? { error } : {}),
        })
      },
    }
    const startAcpTurn = async () => {
      const questionDirectory = await mkdtemp(join(tmpdir(), 'ac-antigravity-questions-'))
      try {
        const { launch } = await prepareRuntimeCapabilities({
          runtime,
          browserAgentId,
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
            const turn = await claudePool.turn({
              key: args.conversation.id,
              signature: createHash('sha256')
                .update(
                  JSON.stringify({
                    command: args.connection.command,
                    model: args.model.model,
                    effort: args.conversation.effort,
                    runtimeRoot,
                    prompt,
                    browserAgentId,
                    stableEnv,
                  }),
                )
                .digest('hex'),
              ...(sessionId ? { sessionId } : {}),
              launch: async ({ directory }) => {
                const promptFile = join(directory, 'prompt.md')
                await writeFile(promptFile, prompt, { mode: 0o600 })
                const { launch } = await prepareRuntimeCapabilities({
                  runtime: 'claude',
                  tempDirectory: directory,
                  browserAgentId,
                })
                return {
                  command: args.connection.command,
                  args: claudeTurnArgs({
                    model: args.model.model,
                    effort: args.conversation.effort,
                    systemPromptFile: promptFile,
                    streamInput: true,
                    ...(launch.mcpConfigFile
                      ? { mcpConfigFile: launch.mcpConfigFile }
                      : {}),
                    ...(sessionId ? { sessionId } : {}),
                  }),
                  cwd: runtimeRoot,
                  env: {
                    ...stableEnv,
                    AC_QUESTION_DIR: join(directory, 'questions'),
                    AC_AGENT_PROMPT_FILE: promptFile,
                  },
                }
              },
              beforeSend: async ({ directory }) => {
                // Each turn starts with no pending questions, as a fresh directory would.
                await rm(join(directory, 'questions'), { recursive: true, force: true })
                await mkdir(join(directory, 'questions'), { recursive: true })
              },
              message: args.message,
              handlers,
            })
            return {
              child: turn.child,
              end: turn.end,
              questionDirectory: join(turn.directory, 'questions'),
              turnDirectories: [],
            }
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
            const patch = await writeDshPatch(
              args.model,
              args.conversation.effort,
              browserAgentId,
            )
            const child = spawn(
              args.connection.command,
              [
                '--profile',
                'headless',
                '--patch',
                patch.file,
                '--json',
                '--permission-mode',
                'workspace-write',
                '--approval-policy',
                'never',
                ...(sessionId ? ['--session-id', sessionId] : []),
                '-',
              ],
              {
                cwd: runtimeRoot,
                env: {
                  ...stableEnv,
                  AC_QUESTION_DIR: questionDirectory,
                  AC_AGENT_PROMPT_FILE: promptFile,
                },
                stdio: 'pipe',
              },
            )
            createInterface({ input: child.stdout }).on('line', (line) => {
              let parsed: Record<string, any>
              try {
                parsed = JSON.parse(line) as Record<string, any>
              } catch {
                return
              }
              handlers.line(parsed)
            })
            child.stderr.on('data', (chunk: Buffer) => handlers.stderr(String(chunk)))
            child.on('error', handlers.error)
            child.on('close', handlers.exit)
            child.stdin.write(`${args.message}\n`)
            child.stdin.end()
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
        if (
          sessionId &&
          event.reason?.kind === 'completed' &&
          !args.activity.session().nativeSessionId
        )
          args.activity.setNativeSession({ id: sessionId, resumed: true })
        const error =
          event.reason?.kind === 'error'
            ? (event.reason.error?.message ?? `${runtimeLabel} failed.`)
            : event.reason?.kind &&
                !['completed', 'interrupted'].includes(event.reason.kind)
              ? `${runtimeLabel} finished with ${event.reason.kind}.`
              : undefined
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

  const startCodexClient = async (args: {
    conversationId: string
    typeName: string
    connection: AgentModelConnection
    runtimeRoot: string
  }): Promise<CodexClient> => {
    const runtimeRoot = args.runtimeRoot
    const { launch: codexCapabilities } = await prepareRuntimeCapabilities({
      runtime: 'codex',
      browserAgentId: `conversation:${args.conversationId}`,
    })
    const child = spawn(
      args.connection.command,
      ['app-server', ...codexCapabilities.cliArgs, '--listen', 'stdio://'],
      {
        cwd: runtimeRoot,
        env: {
          ...args.connection.env,
          AC_ROOT: props.root,
          AC_CONVERSATION_ID: args.conversationId,
          AC_AGENT_TYPE_NAME: args.typeName,
        },
        stdio: 'pipe',
      },
    )
    let sequence = 0
    let exited = false
    const pending = new Map<
      number,
      {
        resolve: (result: any) => void
        reject: (error: Error) => void
        timer: NodeJS.Timeout
      }
    >()
    const client: CodexClient = {
      child,
      busy: false,
      progress: '',
      approvals: [],
      activities: [],
      runtimeRoot,
      baseline: [],
      startRevision: null,
      call: (method, params) =>
        new Promise((resolve, reject) => {
          const id = ++sequence
          const timer = setTimeout(() => {
            pending.delete(id)
            reject(new Error(`Codex ${method} timed out.`))
          }, 30_000)
          pending.set(id, { resolve, reject, timer })
          child.stdin.write(`${JSON.stringify({ id, method, params })}\n`, (error) => {
            if (error) {
              clearTimeout(timer)
              pending.delete(id)
              reject(error)
            }
          })
        }),
      notify: (method, params = {}) => {
        child.stdin.write(`${JSON.stringify({ method, params })}\n`)
      },
    }
    const fail = (error: Error): void => {
      if (exited) return
      exited = true
      pending.forEach((entry) => {
        clearTimeout(entry.timer)
        entry.reject(error)
      })
      pending.clear()
      if (codexClients.get(args.conversationId) === client)
        codexClients.delete(args.conversationId)
      if (!client.busy) return
      client.activity?.finish({ status: client.stopped ? 'interrupted' : 'failed' })
      void enqueueSettle(() =>
        appendAgentConversationMessages({
          root: props.root,
          id: args.conversationId,
          messages: [{ role: 'error', text: error.message }],
        }),
      )
        .catch(() => undefined)
        .finally(() => {
          client.busy = false
        })
    }
    child.on('error', fail)
    child.on('exit', () =>
      fail(
        new Error(
          'Codex app-server exited. Check that Codex is installed and signed in.',
        ),
      ),
    )
    child.stderr.resume()
    createInterface({ input: child.stdout }).on('line', (line) => {
      let message: RpcMessage
      try {
        message = JSON.parse(line) as RpcMessage
      } catch {
        return
      }
      const normalized = translateProviderEvent({
        provider: 'codex',
        input: message,
      }).events
      client.activity?.observe({
        normalized,
        aggregateFileChanges: true,
        providerTurnId:
          typeof message.params?.turn?.id === 'string'
            ? message.params.turn.id
            : undefined,
      })
      client.activities = applyProviderEvents({
        activities: client.activities,
        events: normalized,
      }).activities
      if (message.id !== undefined && !message.method && typeof message.id === 'number') {
        const entry = pending.get(message.id)
        if (!entry) return
        clearTimeout(entry.timer)
        pending.delete(message.id)
        if (message.error)
          entry.reject(new Error(message.error.message ?? 'Codex request failed.'))
        else entry.resolve(message.result)
        return
      }
      if (message.id !== undefined && message.method) {
        if (message.method.endsWith('/requestApproval')) {
          const params = message.params ?? {}
          const translatedApproval = normalized.find((item) => item.kind === 'approval')
          if (translatedApproval?.kind !== 'approval') return
          client.approvals.push({
            id: translatedApproval.id,
            requestId: message.id,
            kind: translatedApproval.approvalKind,
            title: translatedApproval.title,
            ...(translatedApproval.command
              ? { command: translatedApproval.command }
              : {}),
            ...(translatedApproval.cwd ? { cwd: translatedApproval.cwd } : {}),
            ...(translatedApproval.reason ? { reason: translatedApproval.reason } : {}),
            ...(params.permissions && typeof params.permissions === 'object'
              ? { permissions: params.permissions as Record<string, unknown> }
              : {}),
          })
          return
        }
        child.stdin.write(
          `${JSON.stringify({ id: message.id, error: { code: -32601, message: 'This client cannot approve this request.' } })}\n`,
        )
        return
      }
      if (message.method === 'item/agentMessage/delta') {
        const event = normalized.find((item) => item.kind === 'message')
        client.progress = (
          client.progress + (event?.kind === 'message' ? event.text : '')
        ).slice(-30_000)
        return
      }
      if (message.method === 'turn/completed') {
        const turn = message.params?.turn as
          | { status?: string; error?: { message?: string } }
          | undefined
        const status = turn?.status
        // Codex reports the reason a turn failed; keep it instead of a generic status.
        const failure = describeCodexTurnFailure({
          message:
            turn?.error?.message ??
            (typeof message.params?.error?.message === 'string'
              ? message.params.error.message
              : ''),
          status,
        })
        client.approvals = []
        const stopped = Boolean(client.stopped)
        const activity = client.activity
        client.stopped = false
        // Keep busy true until the turn's writes settle, then go idle.
        void enqueueSettle(async () => {
          try {
            if (stopped) {
              activity?.finish({ status: 'interrupted' })
              await updateAgentConversationRuntime({
                root: props.root,
                id: args.conversationId,
                patch: { workingSince: null },
              }).catch(() => undefined)
              return
            }
            if (!stopped) {
              await appendWorkingTreeChanges({
                root: client.runtimeRoot,
                activities: client.activities,
                baseline: client.baseline,
                ...(client.startRevision ? { revision: client.startRevision } : {}),
              }).catch(() => undefined)
            }
            // The final message keeps the turn's changes so its card survives later turns.
            const changes = turnFileChanges(client.activities)
            activity?.finish({
              status:
                status === 'completed' || status === 'interrupted' ? status : 'failed',
              observedTurn: status === 'completed',
              changes:
                status === 'completed' && !client.progress.trim()
                  ? changes.length
                  : undefined,
            })
            if (status === 'completed') {
              const text = client.progress.trim()
              if (text) {
                await appendAgentConversationMessages({
                  root: props.root,
                  id: args.conversationId,
                  activitySession: activity?.session(),
                  messages: [{ role: 'agent', text, changes }],
                })
                  .then(() => dropFileChangeActivities(client.activities))
                  .catch(() => undefined)
              } else {
                await updateAgentConversationRuntime({
                  root: props.root,
                  id: args.conversationId,
                  patch: { workingSince: null },
                }).catch(() => undefined)
              }
              return
            }
            await appendAgentConversationMessages({
              root: props.root,
              id: args.conversationId,
              activitySession: activity?.session(),
              messages: [{ role: 'error', text: failure, changes }],
            })
              .then(() => dropFileChangeActivities(client.activities))
              .catch(() => undefined)
          } finally {
            client.busy = false
          }
        })
      }
    })
    try {
      await client.call('initialize', {
        clientInfo: { name: 'agent_center', title: 'Agent Center', version: '1.0.0' },
        capabilities: {},
      })
      client.notify('initialized')
      const account = await client.call('account/read', { refreshToken: false })
      if (account?.requiresOpenaiAuth && !account.account)
        throw new CodexSignInRequiredError()
      if (exited) throw new Error('Codex app-server exited during startup.')
      codexClients.set(args.conversationId, client)
      return client
    } catch (error) {
      child.kill()
      throw error
    }
  }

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
    const existing = codexClients.get(args.conversation.id)
    const client =
      existing ??
      (await startCodexClient({
        conversationId: args.conversation.id,
        typeName: args.conversation.typeName,
        connection: args.connection,
        runtimeRoot,
      }))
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
          developerInstructions: await promptFor(args.conversation),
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
      await client.call('turn/start', {
        threadId: client.threadId,
        model: args.model.model,
        effort: args.conversation.effort,
        input: [{ type: 'text', text: args.message, text_elements: [] }],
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
              },
            ],
          })
        })
      } catch (error) {
        await Promise.all(attachments.map((file) => rm(file.path, { force: true })))
        throw error
      }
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
    answerQuestion: async (args: {
      conversationId: string
      questionId: string
      answer: unknown
    }) => {
      const directory = dshJobs.get(args.conversationId)?.questionDirectory
      const question = await readQuestion({ directory })
      if (
        !directory ||
        !question ||
        question.id !== args.questionId ||
        !/^[a-f0-9-]+$/.test(args.questionId)
      )
        throw new Error('This question is no longer pending.')
      await writeFile(
        join(directory, `answer-${args.questionId}.json`),
        JSON.stringify(args.answer),
        'utf8',
      )
      // The runtime has its answer; the thread keeps what was asked and answered.
      const record = recordQuestionAnswers({ question, answer: args.answer })
      await enqueueSettle(() =>
        appendAgentConversationMessages({
          root: props.root,
          id: args.conversationId,
          activitySession: dshJobs.get(args.conversationId)?.activity.session(),
          messages: [{ role: 'user', text: record.text, answers: record.answers }],
        }),
      ).catch(() => undefined)
      return { ok: true }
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
      client.stopped = true
      try {
        await client.call('turn/interrupt', { threadId: client.threadId })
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
