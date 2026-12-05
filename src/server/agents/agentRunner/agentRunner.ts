import { antigravityTurn } from '../antigravityTurn/antigravityTurn'
import {
  createRuntimeActivity,
  type RuntimeActivity,
} from '../runtimeActivity/runtimeActivity'
import { activityKey } from '../../../core/activity/projectActivity/projectActivity'
import type { DevelopmentSession } from '../../../schemas/activity.schema'
import { FEATURE_AGENT_TYPE_ID } from '../../../schemas/agentType.schema'
import { recordQuestionAnswers } from '../../../core/agents/questionAnswers/questionAnswers'
import {
  claudeSignInRequiredMessage,
  codexSignInRequiredMessage,
} from '../../../lib/projectSetup/providerSetupSteps'
import {
  claudeTurnArgs,
  isClaudeSignInFailure,
  resumableSessionId,
  storedPerTurnSessionId,
  translateClaudeLine,
  type PerTurnEvent,
} from '../claudeStream/claudeStream'
import {
  appendCapabilityPrompts,
  resolveAgentCapabilities,
} from '../agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'
import { prepareRuntimeCapabilities } from '../agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'
import {
  applyProviderEvents,
  normalizeCodexHistory,
  providerActivityItems,
  translateProviderEvent,
} from '../providerEvents/providerEvents'
import {
  appendWorkingTreeChanges,
  readGitChanges,
  readGitRevision,
  turnFileChanges,
} from '../gitChanges/gitChanges'
import type { ProviderActivity } from '../../../schemas/providerEvent.schema'
import { decodeAttachments } from '../attachments/attachments'
import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createHash, randomUUID } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline'
import { promisify } from 'node:util'
import { pathToFileURL } from 'node:url'

import { reserveRun, updateRun } from '../../../core/agents/agentRuns/agentRuns'
import { describeCodexTurnFailure } from '../runtimeFailures/runtimeFailures'
import { worktreeSandboxDirectories } from '../../../core/agents/agentWorktrees/agentWorktrees'
import {
  appendFeatureAgentMessages,
  deleteFeatureAgent,
  featureAgentById,
  handoffFeatureAgentModel,
  noteFeatureAgentActivity,
  featureAgentStarted,
  markFeatureAgentStarted,
  readFeatureAgents,
  renameFeatureAgent,
  setFeatureAgentDshSession,
  setFeatureAgentEffort,
  setFeatureAgentModel,
  setFeatureAgentThread,
} from '../../../core/agents/featureAgents/featureAgents'
import {
  agentModelRuntimeError,
  createAgentModelConnection,
  resolveAgentModelConfig,
  resolveDshHome,
  type AgentModelConnection,
} from '../../../core/agents/agentModelSettings/agentModelSettings'
import { buildFeatureBriefing } from '../../../core/agents/featureBriefing/buildFeatureBriefing'
import { buildBriefingNote } from '../../../core/agents/featureBriefing/buildBriefingNote/buildBriefingNote'
import {
  createClaudeProcessPool,
  type ClaudeTurnHandlers,
} from '../claudeProcessPool/createClaudeProcessPool'
import { loadFeatureBundle } from '../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { resolveFeaturesRoot } from '../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { agentNameFromMessage } from '../../../lib/agentName'
import { resolveAgentRuntimeRoot } from '../../../core/agents/agentRuntimeRoot/resolveAgentRuntimeRoot'
import { assertFeatureWritable } from '../../../core/features/assertFeatureWritable/assertFeatureWritable'
import type { AgentModelConfig } from '../../../schemas/agentModel.schema'
import type {
  AgentRun,
  FeatureAgent,
  FeatureAgentMessage,
} from '../../../schemas/state.schema'

type RpcMessage = {
  id?: number | string
  method?: string
  params?: Record<string, any>
  result?: any
  error?: { message?: string }
}
type PendingApproval = {
  id: string
  requestId: number | string
  method: string
  kind: 'command' | 'file' | 'permissions' | 'other'
  title: string
  command?: string
  cwd?: string
  reason?: string
  permissions?: Record<string, unknown>
}
type Client = {
  activity?: RuntimeActivity
  child: ChildProcessWithoutNullStreams
  call: (method: string, params: unknown) => Promise<any>
  notify: (method: string, params?: unknown) => void
  progress: string
  busy: boolean
  turnId?: string
  signature: string
  approvals: PendingApproval[]
  stopped?: boolean
}
type PendingQuestion = { id: string; questions: unknown[]; createdAt?: string }
type DshJob = {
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
type DshEvent = {
  type?: string
  sessionId?: string
  phase?: string
  text?: string
  callId?: string
  tool?: string
  input?: unknown
  status?: string
  result?: string
  error?: string
  reason?: { kind?: string; error?: { message?: string } }
}
type PendingAttachment = { name: string; data: string }
type TranscriptRole = 'user' | 'agent' | 'error'
type ResolvedAgent = {
  agent: FeatureAgent
  model: AgentModelConfig
  agents: FeatureAgent[]
  activeAgentId: string
}

const execFileAsync = promisify(execFile)
const sandboxTempRoot = realpathSync(tmpdir())
const agentRunId = (agentId: string): string => `agent:${agentId}`
/** The identity Browser panel tabs are scoped to for one feature agent. */
const featureBrowserAgentId = (featureId: string, runId: string): string =>
  `feature:${featureId}:${runId}`
const emptyThreadError = (message: string): boolean =>
  message.includes('list_turns is not supported yet')

/**
 * A feature agent's own worktree is only for code. Agent Center tooling runs
 * against the canonical root, so a dirty plan path in the worktree means the
 * agent bypassed the tools (or wrote state locally). Surface it instead of
 * letting the UI and the agent disagree about the plan.
 */
const planFileChanges = async (props: {
  root: string
  featureId: string
}): Promise<string[]> => {
  try {
    const { featuresPath } = await resolveFeaturesRoot({ root: props.root })
    const { stdout } = await execFileAsync(
      'git',
      [
        '-C',
        props.root,
        'status',
        '--porcelain',
        '--',
        `${featuresPath}/${props.featureId}`,
      ],
      { maxBuffer: 1024 * 1024 },
    )
    return stdout
      .split('\n')
      .map((line) => line.slice(3).trim())
      .filter((path) => path && !path.includes('/.agent-center/'))
  } catch {
    return []
  }
}
type ThreadItem = {
  id?: string
  type?: string
  text?: string
  content?: { type?: string; text?: string }[]
}
const itemText = (item: ThreadItem): string =>
  typeof item.text === 'string'
    ? item.text
    : (item.content ?? [])
        .filter((part) => part.type === 'text')
        .map((part) => part.text ?? '')
        .join('\n')
const transcriptFromItems = (items: ThreadItem[]): FeatureAgentMessage[] =>
  items
    .filter(
      (item) =>
        item.type === 'userMessage' ||
        item.type === 'agentMessage' ||
        item.type === 'errorMessage',
    )
    .map((item) => ({
      id: item.id ?? randomUUID(),
      providerItem: true,
      role:
        item.type === 'userMessage'
          ? 'user'
          : item.type === 'errorMessage'
            ? 'error'
            : 'agent',
      text: itemText(item).slice(0, 40_000),
      createdAt: new Date().toISOString(),
    }))
const handoffText = (messages: FeatureAgentMessage[]): string =>
  messages
    .map(
      (message) =>
        `${message.role === 'user' ? 'User' : message.role === 'agent' ? 'Assistant' : 'Error'}: ${message.text}`,
    )
    .join('\n\n')
    .slice(-30_000)
const withAgentMessages = (history: any, messages?: FeatureAgentMessage[]): any => {
  if (!messages?.length) return history
  const items = messages.map((message) => ({
    id: message.id,
    type:
      message.role === 'user'
        ? 'userMessage'
        : message.role === 'agent'
          ? 'agentMessage'
          : 'errorMessage',
    text: message.text,
    ...(message.answers?.length ? { answers: message.answers } : {}),
  }))
  const turns = Array.isArray(history?.turns) ? history.turns : []
  return { ...(history ?? {}), turns: [{ items }, ...turns] }
}

type FeatureContext = {
  title: string
  description?: string
  discovery?: { desiredOutcome?: string }
}

const featureGoalText = (feature: FeatureContext): string =>
  feature.discovery?.desiredOutcome?.trim() || feature.description?.trim() || ''

const agentSystemInstructions = (props: {
  featureId: string
  agentName: string
  agentGoal?: string
  feature: FeatureContext
  featuresPath: string
  handoff?: string
}): string =>
  [
    `You are the dedicated agent "${props.agentName}" handling feature "${props.feature.title}" (${props.featureId}).`,
    featureGoalText(props.feature)
      ? `Feature goal: ${featureGoalText(props.feature)}`
      : '',
    props.agentGoal?.trim() ? `Your assigned goal: ${props.agentGoal.trim()}` : '',
    'Work only on this feature. Use Agent Center to inspect its requirements, tasks, and state before feature-specific guidance or implementation. Follow the repository instructions and approval gates.',
    'Load the feature-agent skill at ' +
      (process.env.AGENT_CENTER_HOME ?? '.') +
      `/.agents/skills/feature-agent/SKILL.md and follow it. Run Agent Center with "$AC_CLI" (never edit ${props.featuresPath}/** directly). Start from "$AC_CLI decision dossier <feature>". Propose decisions as drafts; never approve or accept them.`,
    'When you create or save an image, show it inline in your reply using markdown image syntax: ![short description](path-or-url).',
    ...resolveAgentCapabilities({}).capabilities.promptAddenda,
    props.handoff ?? '',
  ]
    .filter(Boolean)
    .join('\n')

export function createAgentRunner(props: {
  root: string
  command?: string
  dshCommand?: string
}) {
  const ownerAlive = (run: AgentRun): boolean => {
    if (!run.ownerPid) return false
    try {
      process.kill(run.ownerPid, 0)
      return true
    } catch (error) {
      return (error as NodeJS.ErrnoException).code === 'EPERM'
    }
  }
  const clients = new Map<string, Client>()
  const recovering = new Map<string, Promise<Client>>()
  const agentThreads = new Map<string, Promise<AgentRun>>()
  const dshJobs = new Map<string, DshJob>()
  // One warm Claude Code process per feature agent, reused across turns.
  const { pool: claudePool } = createClaudeProcessPool()
  // The briefing each agent's session last received, so a turn sends it again only when it changed.
  const sentBriefings = new Map<string, string>()
  const connectionForModel = (model: AgentModelConfig): AgentModelConnection =>
    createAgentModelConnection({
      model,
      commandOverride: props.command,
      dshCommandOverride: props.dshCommand,
    })
  const key = (featureId: string, runId: string): string => `${featureId}/${runId}`
  const dshKey = (featureId: string, agentId: string): string => `${featureId}/${agentId}`
  const resolveAgent = async (args: {
    featureId: string
    agentId?: string
  }): Promise<ResolvedAgent> => {
    const bundle = await loadFeatureBundle({
      root: props.root,
      featureId: args.featureId,
    })
    const agentsState = readFeatureAgents({ state: bundle.state })
    let agent = featureAgentById({
      agents: agentsState.agents,
      agentId: args.agentId,
      activeAgentId: agentsState.activeAgentId,
    })
    const model = await resolveAgentModelConfig({ root: props.root, id: agent.modelId })
    if (model.id !== agent.modelId) {
      // The saved model cannot run here, so the agent moves to the connected
      // default. Its old provider session cannot resume; keep the saved transcript.
      const started = featureAgentStarted({ agent })
      if (started)
        await handoffFeatureAgentModel({
          root: props.root,
          featureId: args.featureId,
          agentId: agent.id,
          modelId: model.id,
          messages: agent.messages ?? [],
        })
      else
        await setFeatureAgentModel({
          root: props.root,
          featureId: args.featureId,
          agentId: agent.id,
          modelId: model.id,
        })
      agent = {
        ...agent,
        modelId: model.id,
        ...(started ? { threadId: undefined, dshSessionId: undefined } : {}),
      }
    }
    const efforts = model.efforts?.length ? model.efforts : ['low', 'medium', 'high']
    if (agent.reasoningEffort && !efforts.includes(agent.reasoningEffort)) {
      const effort =
        model.defaultEffort && efforts.includes(model.defaultEffort)
          ? model.defaultEffort
          : efforts[0]
      await setFeatureAgentEffort({
        root: props.root,
        featureId: args.featureId,
        agentId: agent.id,
        effort,
      }).catch(() => undefined)
      agent = { ...agent, reasoningEffort: effort }
    }
    return {
      agent,
      model,
      agents: agentsState.agents,
      activeAgentId: agentsState.activeAgentId,
    }
  }
  const appendMessages = async (args: {
    featureId: string
    agentId: string
    activitySession?: DevelopmentSession
    messages: { role: TranscriptRole; text: string }[]
  }): Promise<void> => {
    await appendFeatureAgentMessages({
      root: props.root,
      featureId: args.featureId,
      agentId: args.agentId,
      messages: args.messages,
      activitySession: args.activitySession,
    })
  }
  const saveDshSession = async (args: {
    featureId: string
    agentId: string
    sessionId: string
  }): Promise<void> => {
    await setFeatureAgentDshSession({
      root: props.root,
      featureId: args.featureId,
      agentId: args.agentId,
      sessionId: args.sessionId,
    })
  }
  const writeAttachments = async (args: {
    featureId: string
    attachments?: PendingAttachment[]
  }): Promise<{ text: string; cleanup: () => Promise<void> }> => {
    let directory: string | undefined
    const paths: string[] = []
    try {
      const { files } = decodeAttachments({ attachments: args.attachments ?? [] })
      for (const attachment of files) {
        const data = attachment.data
        if (!directory) {
          const { featuresRoot } = await resolveFeaturesRoot({ root: props.root })
          const parent = join(
            featuresRoot,
            args.featureId,
            '.agent-center',
            'attachments',
          )
          await mkdir(parent, { recursive: true, mode: 0o700 })
          directory = await mkdtemp(join(parent, 'message-'))
        }
        const name =
          basename(attachment.name)
            .replace(/[^a-zA-Z0-9._-]/g, '_')
            .slice(0, 200) || 'attachment'
        const path = join(directory, `${paths.length}-${name}`)
        await writeFile(path, data, { flag: 'wx', mode: 0o600 })
        paths.push(path)
      }
    } catch (error) {
      if (directory) await rm(directory, { recursive: true, force: true })
      throw error
    }
    return {
      text: paths
        .map((path, index) => `Attached file ${args.attachments?.[index].name}: ${path}`)
        .join('\n'),
      cleanup: async () => {},
    }
  }
  const writeDshModelPatch = async (
    model: AgentModelConfig,
    effort: string | undefined,
    browserAgentId: string,
  ): Promise<{ directory: string; file: string }> => {
    const supported = model.efforts?.length ? model.efforts : ['low', 'medium', 'high']
    const safeEffort =
      effort && supported.includes(effort)
        ? effort
        : model.defaultEffort && supported.includes(model.defaultEffort)
          ? model.defaultEffort
          : undefined
    const directory = await mkdtemp(join(tmpdir(), 'ac-dsh-'))
    const file = join(directory, 'model.yml')
    const effortLine = safeEffort
      ? `    reasoningEffort: ${JSON.stringify(safeEffort)}\n`
      : ''
    const bridgeUrl = pathToFileURL(
      join(
        props.root,
        'integrations',
        'agent-center',
        'dsh-plugins',
        'feature-context',
        'index.js',
      ),
    ).href
    const { launch: dshCapabilities } = await prepareRuntimeCapabilities({
      runtime: 'dsh',
      browserAgentId,
    })
    const capabilityPatch = dshCapabilities.dshPatchLines.length
      ? `${dshCapabilities.dshPatchLines.join('\n')}\n`
      : ''
    await writeFile(
      file,
      `- id: agent-default-model\n  name: "@deepseek-ai/dsh-agent-default-model"\n  config:\n    provider: deepseek-official\n    model: ${JSON.stringify(model.model)}\n${effortLine}- insert:\n    - id: agent-center-feature-context\n      name: ${JSON.stringify(bridgeUrl)}\n${capabilityPatch}`,
      { mode: 0o600 },
    )
    return { directory, file }
  }
  const readDshQuestion = async (directory?: string): Promise<PendingQuestion | null> => {
    if (!directory) return null
    try {
      const files = (await readdir(directory))
        .filter((name) => name.startsWith('question-') && name.endsWith('.json'))
        .sort()
      for (const name of files) {
        try {
          const parsed = JSON.parse(
            await readFile(join(directory, name), 'utf8'),
          ) as PendingQuestion
          if (parsed?.id && Array.isArray(parsed.questions)) return parsed
        } catch {
          /* Ignore a question still being written. */
        }
      }
    } catch {
      /* No questions yet. */
    }
    return null
  }
  const sendDsh = async (args: {
    featureId: string
    agent: FeatureAgent
    model: AgentModelConfig
    connection: AgentModelConnection
    message: string
    attachments?: PendingAttachment[]
    runtimeRoot?: string
    retry?: boolean
  }): Promise<{ delivered: boolean }> => {
    const jobKey = dshKey(args.featureId, args.agent.id)
    if (dshJobs.get(jobKey)?.busy)
      throw new Error('This agent is still responding. Try again when it finishes.')
    const runtime = args.model.runtime
    if (runtime === 'codex') throw new Error('Codex requires its app server.')
    const runtimeLabel =
      runtime === 'antigravity'
        ? 'Antigravity'
        : runtime === 'claude'
          ? 'Claude Code'
          : 'DeepSeek harness'
    const sessionId = resumableSessionId({ runtime, stored: args.agent.dshSessionId })
    const prepared = await writeAttachments({
      featureId: args.featureId,
      attachments: args.attachments,
    })
    const text = [args.message, prepared.text].filter(Boolean).join('\n\n')
    const handoff =
      !sessionId && args.agent.messages?.length
        ? `Conversation so far, handed off from an earlier model. Continue it using this transcript:\n\n${handoffText(args.agent.messages)}`
        : ''
    const { feature, state, planVersion } = await loadFeatureBundle({
      root: props.root,
      featureId: args.featureId,
    })
    const activity = createRuntimeActivity({
      root: props.root,
      model: args.model,
      identity: {
        featureId: args.featureId,
        agentId: args.agent.id,
        conversationId: args.agent.id,
        agentTypeId: FEATURE_AGENT_TYPE_ID,
        workspaceId: args.agent.worktreeBranch,
        planVersion,
      },
    })
    const displayText = [args.message, prepared.text].filter(Boolean).join('\n')
    if (!args.retry) {
      await appendMessages({
        featureId: args.featureId,
        agentId: args.agent.id,
        activitySession: activity.session(),
        messages: [{ role: 'user', text: displayText }],
      })
      await noteFeatureAgentActivity({
        root: props.root,
        featureId: args.featureId,
        agentId: args.agent.id,
        role: 'user',
        text: displayText,
      }).catch(() => undefined)
    }
    const runtimeRoot = args.runtimeRoot ?? props.root
    const { featuresRoot, featuresPath } = await resolveFeaturesRoot({
      root: props.root,
    })
    const briefing = buildFeatureBriefing({ feature, state, planVersion })
    // The briefing rides at the front of the message, never in the system
    // prompt: it changes often, and a changed system prompt defeats the prompt
    // cache (and Claude Code keeps the first one when it resumes a session).
    const { note: briefingNote } = buildBriefingNote({
      briefing,
      ...(sessionId && sentBriefings.has(jobKey)
        ? { lastSent: sentBriefings.get(jobKey) }
        : {}),
    })
    const task = [handoff, briefingNote, text].filter(Boolean).join('\n\n')
    const browserAgentId = featureBrowserAgentId(
      args.featureId,
      agentRunId(args.agent.id),
    )
    const startRevision = await readGitRevision({ root: runtimeRoot })
    const changesBaseline = await readGitChanges({ root: runtimeRoot })
    const featureDirectory = join(featuresRoot, args.featureId)
    const featurePath = `${featuresPath}/${args.featureId}`
    const sandboxDirectories = await worktreeSandboxDirectories({
      root: props.root,
      cwd: runtimeRoot,
    })
    const { capabilities } = resolveAgentCapabilities({ browserAgentId })
    const capabilityPrompt = appendCapabilityPrompts({
      basePrompt: '',
      capabilities,
    }).prompt
    // What every turn of this agent runs with. A warm Claude process keeps it,
    // so it holds nothing that changes per turn.
    const stableEnv: NodeJS.ProcessEnv = {
      ...args.connection.env,
      ...(runtime === 'dsh' ? { DSH_HOME: resolveDshHome({ root: props.root }) } : {}),
      AC_ROOT: props.root,
      AC_FEATURE_ID: args.featureId,
      AC_FEATURES_PATH: featuresPath,
      AC_FEATURE_PATH: featurePath,
      AC_FEATURE_DIR: featureDirectory,
      AC_AGENT_ID: args.agent.id,
      AC_FEATURE_TITLE: feature.title,
      AC_FEATURE_GOAL: featureGoalText(feature),
      AC_AGENT_NAME: args.agent.name,
      AC_AGENT_GOAL: args.agent.goal ?? '',
      ...(capabilityPrompt ? { AC_CAPABILITY_PROMPT: capabilityPrompt } : {}),
      AC_CLI: join(
        process.env.AGENT_CENTER_HOME ?? join(props.root, 'integrations', 'agent-center'),
        'scripts',
        'ac',
      ),
    }
    const turnDirectories: string[] = []
    let stderr = ''
    let finished = false
    let sessionWrite = Promise.resolve()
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
        void finish({ error: error.message })
      },
      exit: (code) => {
        if (!finished)
          void finish({
            error: job.stopped
              ? 'Stopped by user.'
              : stderr.trim() || `${runtimeLabel} exited with code ${String(code)}.`,
          })
      },
    }
    const startAcpTurn = async () => {
      const directory = await mkdtemp(join(tmpdir(), 'ac-antigravity-feature-'))
      turnDirectories.push(directory)
      const questionDirectory = join(directory, 'questions')
      const briefingPath = join(directory, 'briefing.md')
      await mkdir(questionDirectory)
      await writeFile(briefingPath, briefing, { mode: 0o600 })
      const { launch } = await prepareRuntimeCapabilities({ runtime, capabilities })
      const antigravity = antigravityTurn({
        command: args.connection.command,
        cwd: runtimeRoot,
        addDirs: args.agent.worktreePrunedAt
          ? []
          : [featureDirectory, sandboxTempRoot, ...sandboxDirectories],
        env: {
          ...stableEnv,
          AC_QUESTION_DIR: questionDirectory,
          AC_AGENT_SESSION: sessionId ?? args.agent.id,
          AC_PLAN_VERSION: planVersion,
          AC_BRIEFING: briefingPath,
        },
        model: args.model.model,
        effort: args.agent.reasoningEffort ?? args.model.defaultEffort,
        readOnly: Boolean(args.agent.worktreePrunedAt),
        sessionId,
        systemPrompt: agentSystemInstructions({
          featureId: args.featureId,
          agentName: args.agent.name,
          agentGoal: args.agent.goal,
          feature,
          featuresPath,
        }),
        message: task,
        mcpServers: launch.mcpServers,
        onEvent: (event) => handleEvent(event),
        onApproval: (approval) => activity.observe({ normalized: [approval] }),
      })
      return {
        child: antigravity.child,
        end: antigravity.end,
        questionDirectory,
        antigravity,
      }
    }
    const startCliTurn = () =>
      runtime === 'claude'
        ? (async () => {
            const systemPrompt = agentSystemInstructions({
              featureId: args.featureId,
              agentName: args.agent.name,
              agentGoal: args.agent.goal,
              feature,
              featuresPath,
            })
            const claudeOptions = {
              model: args.model.model,
              effort: args.agent.reasoningEffort ?? args.model.defaultEffort ?? 'medium',
              readOnly: Boolean(args.agent.worktreePrunedAt),
              addDirs: [featureDirectory, sandboxTempRoot, ...sandboxDirectories],
            }
            const turn = await claudePool.turn({
              key: jobKey,
              signature: createHash('sha256')
                .update(
                  JSON.stringify({
                    command: args.connection.command,
                    claudeOptions,
                    runtimeRoot,
                    systemPrompt,
                    mcpServers: capabilities.mcpServers,
                    stableEnv,
                  }),
                )
                .digest('hex'),
              ...(sessionId ? { sessionId } : {}),
              launch: async ({ directory }) => {
                const systemPromptFile = join(directory, 'system.md')
                await writeFile(systemPromptFile, systemPrompt, { mode: 0o600 })
                const { launch } = await prepareRuntimeCapabilities({
                  runtime: 'claude',
                  capabilities,
                  tempDirectory: directory,
                })
                return {
                  command: args.connection.command,
                  args: claudeTurnArgs({
                    ...claudeOptions,
                    systemPromptFile,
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
                    AC_AGENT_SESSION: sessionId ?? args.agent.id,
                    // The version when the process started; the briefing holds the current one.
                    AC_PLAN_VERSION: planVersion,
                    AC_BRIEFING: join(directory, 'briefing.md'),
                  },
                }
              },
              beforeSend: async ({ directory }) => {
                // Each turn starts with no pending questions, as a fresh directory would.
                await rm(join(directory, 'questions'), { recursive: true, force: true })
                await mkdir(join(directory, 'questions'), { recursive: true })
                await writeFile(join(directory, 'briefing.md'), briefing, {
                  mode: 0o600,
                })
              },
              message: task,
              handlers,
            })
            return {
              child: turn.child,
              end: turn.end,
              questionDirectory: join(turn.directory, 'questions'),
            }
          })()
        : (async () => {
            const patch = await writeDshModelPatch(
              args.model,
              args.agent.reasoningEffort,
              browserAgentId,
            )
            const questionDirectory = await mkdtemp(join(tmpdir(), 'ac-dsh-questions-'))
            const briefingDirectory = await mkdtemp(join(tmpdir(), 'ac-dsh-briefing-'))
            const briefingPath = join(briefingDirectory, 'briefing.md')
            await writeFile(briefingPath, briefing, { mode: 0o600 })
            turnDirectories.push(patch.directory, questionDirectory, briefingDirectory)
            const child = spawn(
              args.connection.command,
              [
                '--profile',
                'headless',
                '--patch',
                patch.file,
                '--json',
                '--permission-mode',
                args.agent.worktreePrunedAt ? 'read-only' : 'workspace-write',
                '--approval-policy',
                'never',
                '--add-dir',
                featureDirectory,
                '--add-dir',
                sandboxTempRoot,
                ...sandboxDirectories.flatMap((directory) => ['--add-dir', directory]),
                ...(sessionId ? ['--session-id', sessionId] : []),
                '-',
              ],
              {
                cwd: runtimeRoot,
                env: {
                  ...stableEnv,
                  AC_QUESTION_DIR: questionDirectory,
                  AC_AGENT_SESSION: sessionId ?? args.agent.id,
                  AC_PLAN_VERSION: planVersion,
                  AC_BRIEFING: briefingPath,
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
            child.stdin.write(`${task}\n`)
            child.stdin.end()
            return {
              child,
              end: () => undefined,
              patchDirectory: patch.directory,
              questionDirectory,
            }
          })()
    const started: {
      antigravity?: ReturnType<typeof antigravityTurn>
      child: ChildProcessWithoutNullStreams
      end: () => void
      patchDirectory?: string
      questionDirectory?: string
    } = await (runtime === 'antigravity' ? startAcpTurn() : startCliTurn()).catch(
      async (error: unknown) => {
        await Promise.all(
          turnDirectories.map((directory) =>
            rm(directory, { recursive: true, force: true }).catch(() => undefined),
          ),
        )
        activity.finish({ status: 'failed' })
        throw error
      },
    )
    activity.start()
    sentBriefings.set(jobKey, briefing)
    const job: DshJob = {
      activity,
      child: started.child,
      busy: true,
      progress: `Starting ${runtimeLabel}…`,
      antigravity: started.antigravity,
      thinking: '',
      providerActivities: [],
      sequence: 0,
      ...(started.patchDirectory ? { patchDirectory: started.patchDirectory } : {}),
      ...(started.questionDirectory
        ? { questionDirectory: started.questionDirectory }
        : {}),
    }
    dshJobs.set(jobKey, job)
    const finish = async (result: {
      text?: string
      error?: string
      terminal?: 'completed' | 'failed' | 'interrupted'
    }): Promise<void> => {
      if (finished) return
      finished = true
      job.progress = ''
      // The warm process is free for the next turn; per-turn files go.
      started.end()
      await Promise.all(
        turnDirectories.map((directory) =>
          rm(directory, { recursive: true, force: true }).catch(() => undefined),
        ),
      )
      await sessionWrite
      if (result.error && runtime === 'claude' && isClaudeSignInFailure(result.error))
        result = { error: claudeSignInRequiredMessage }
      if (
        !job.stopped &&
        !args.retry &&
        runtime === 'dsh' &&
        sessionId &&
        result.error?.includes('flush on a closed handle')
      ) {
        activity.finish({ status: 'failed' })
        try {
          await setFeatureAgentDshSession({
            root: props.root,
            featureId: args.featureId,
            agentId: args.agent.id,
          })
          job.busy = false
          await sendDsh({
            ...args,
            agent: { ...args.agent, dshSessionId: undefined },
            retry: true,
          })
          return
        } catch (error) {
          result = {
            error:
              error instanceof Error
                ? error.message
                : 'Could not restart the DeepSeek session.',
          }
        }
      }
      if (!job.stopped)
        await appendWorkingTreeChanges({
          root: runtimeRoot,
          activities: job.providerActivities,
          baseline: changesBaseline,
          ...(startRevision ? { revision: startRevision } : {}),
        }).catch(() => undefined)
      activity.finish({
        status: job.stopped
          ? 'interrupted'
          : (result.terminal ?? (result.error ? 'failed' : 'completed')),
        observedTurn: result.terminal === 'completed',
        changes: job.stopped ? undefined : turnFileChanges(job.providerActivities).length,
      })
      job.busy = false
      const directPlanEdits =
        job.stopped || runtimeRoot === props.root
          ? []
          : await planFileChanges({ root: runtimeRoot, featureId: args.featureId })
      if (!job.stopped && directPlanEdits.length > 0) {
        await appendMessages({
          featureId: args.featureId,
          agentId: args.agent.id,
          messages: [
            {
              role: 'error',
              text: `Plan files were edited without Agent Center: ${directPlanEdits.join(', ')}. Use "$AC_CLI decision ..." so validation, the revision lock, and approvals stay correct.`,
            },
          ],
        }).catch(() => undefined)
      }
      if (!job.stopped) {
        // Record activity first so the visible message is the final write; tests
        // and the UI can treat it as the completion signal.
        await noteFeatureAgentActivity({
          root: props.root,
          featureId: args.featureId,
          agentId: args.agent.id,
          role: result.error ? 'error' : 'agent',
          text: result.error ?? result.text,
        }).catch(() => undefined)
        if (result.error)
          await appendMessages({
            featureId: args.featureId,
            agentId: args.agent.id,
            messages: [{ role: 'error', text: result.error }],
          }).catch(() => undefined)
        else if (result.text?.trim())
          await appendMessages({
            featureId: args.featureId,
            agentId: args.agent.id,
            activitySession: activity.session(),
            messages: [{ role: 'agent', text: result.text }],
          }).catch(() => undefined)
      }
    }
    const handleEvent = (event: DshEvent | PerTurnEvent): void => {
      const normalized = translateProviderEvent({
        provider: runtime,
        input:
          event.type === 'tool_call' && !event.callId
            ? { ...event, callId: `anonymous-${++job.sequence}` }
            : event,
      }).events
      activity.observe({ normalized, aggregateFileChanges: true })
      job.providerActivities = applyProviderEvents({
        activities: job.providerActivities,
        events: normalized,
      }).activities
      if (event.type === 'session' && typeof event.sessionId === 'string') {
        activity.setNativeSession({
          id: event.sessionId,
          resumed: event.sessionId === sessionId,
        })
        sessionWrite = sessionWrite
          .then(() =>
            saveDshSession({
              featureId: args.featureId,
              agentId: args.agent.id,
              ...storedPerTurnSessionId({ runtime, sessionId: event.sessionId! }),
            }),
          )
          .catch(() => undefined)
      } else if (event.type === 'status') {
        if (event.phase === 'step_start' && !job.thinking)
          job.progress = 'Agent is working…'
      } else if (event.type === 'thinking' && event.text?.trim()) {
        job.thinking = event.text
        job.progress = event.text.slice(-4000)
      } else if (event.type === 'text' && event.text?.trim() && !job.thinking) {
        job.progress = event.text.slice(-4000)
      } else if (event.type === 'tool_call' && !job.thinking) {
        job.progress = `Using ${event.tool ?? 'a tool'}…`
      } else if (event.type === 'final') {
        if (
          sessionId &&
          event.reason?.kind === 'completed' &&
          !activity.session().nativeSessionId
        )
          activity.setNativeSession({ id: sessionId, resumed: true })
        const error =
          event.reason?.kind === 'error'
            ? (event.reason.error?.message ?? `${runtimeLabel} failed.`)
            : event.reason?.kind &&
                !['completed', 'interrupted'].includes(event.reason.kind)
              ? `${runtimeLabel} finished with ${event.reason.kind}.`
              : undefined
        void finish({
          text: event.text ?? '',
          terminal: normalized.flatMap((item) =>
            item.kind === 'turn' && item.status !== 'running' ? [item.status] : [],
          )[0],
          error:
            error ??
            (event.text?.trim() || event.reason?.kind === 'interrupted'
              ? undefined
              : `${runtimeLabel} finished without a response. The request may have partially completed; check its work before retrying.`),
        })
      }
    }
    void started.antigravity?.run()
    return { delivered: true }
  }
  const startClient = async (args: {
    featureId: string
    runId: string
    connection: AgentModelConnection
    cwd?: string
  }): Promise<Client> => {
    // The canonical feature directory is outside the agent worktree. Grant it as
    // an additional writable root so plan edits work with the Codex runtime too.
    const { featuresRoot, featuresPath } = await resolveFeaturesRoot({
      root: props.root,
    })
    const featureDirectory = join(featuresRoot, args.featureId)
    const featurePath = `${featuresPath}/${args.featureId}`
    const sandboxDirectories = await worktreeSandboxDirectories({
      root: props.root,
      cwd: args.cwd ?? props.root,
    })
    const { launch: codexCapabilities } = await prepareRuntimeCapabilities({
      runtime: 'codex',
      browserAgentId: featureBrowserAgentId(args.featureId, args.runId),
    })
    const child = spawn(
      args.connection.command,
      [
        '--add-dir',
        featureDirectory,
        '--add-dir',
        sandboxTempRoot,
        ...sandboxDirectories.flatMap((directory) => ['--add-dir', directory]),
        'app-server',
        ...codexCapabilities.cliArgs,
        '--listen',
        'stdio://',
      ],
      {
        cwd: props.root,
        stdio: 'pipe',
        env: {
          ...args.connection.env,
          AC_ROOT: props.root,
          AC_FEATURE_ID: args.featureId,
          AC_FEATURES_PATH: featuresPath,
          AC_FEATURE_PATH: featurePath,
          AC_FEATURE_DIR: featureDirectory,
          AC_CLI: join(
            process.env.AGENT_CENTER_HOME ??
              join(props.root, 'integrations', 'agent-center'),
            'scripts',
            'ac',
          ),
        },
      },
    )
    let sequence = 0
    let registered = false
    let exited = false
    const pending = new Map<
      number,
      {
        resolve: (result: any) => void
        reject: (error: Error) => void
        timer: NodeJS.Timeout
      }
    >()
    const client: Client = {
      child,
      progress: '',
      busy: false,
      signature: args.connection.signature,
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
      approvals: [],
    }
    const fail = (error: Error): void => {
      if (exited) return
      exited = true
      client.approvals = []
      pending.forEach((entry) => {
        clearTimeout(entry.timer)
        entry.reject(error)
      })
      pending.clear()
      if (clients.get(key(args.featureId, args.runId)) === client)
        clients.delete(key(args.featureId, args.runId))
      if (!registered) return
      client.activity?.finish({ status: 'interrupted' })
      void loadFeatureBundle({ root: props.root, featureId: args.featureId })
        .then(({ state }) => {
          const run = (state.agentRuns ?? []).find(
            (candidate) => candidate.id === args.runId,
          )
          if (run && ['starting', 'running'].includes(run.status))
            return updateRun({
              root: props.root,
              featureId: args.featureId,
              runId: args.runId,
              expectedStatuses: ['starting', 'running'],
              patch: {
                status: 'interrupted',
                error:
                  'Codex app-server exited. Resume the conversation from Agent Center.',
                finishedAt: new Date().toISOString(),
              },
            })
        })
        .catch(() => undefined)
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
        nativeFeatureTranscript: true,
        providerTurnId:
          typeof message.params?.turn?.id === 'string'
            ? message.params.turn.id
            : undefined,
        providerItem:
          message.method === 'item/completed' ? message.params?.item : undefined,
      })
      if (message.id !== undefined && !message.method && typeof message.id === 'number') {
        const entry = pending.get(message.id)
        if (entry) {
          clearTimeout(entry.timer)
          pending.delete(message.id)
          message.error
            ? entry.reject(new Error(message.error.message ?? 'Codex request failed.'))
            : entry.resolve(message.result)
        }
      } else if (message.id !== undefined && message.method) {
        const method = message.method
        if (method.endsWith('/requestApproval')) {
          const params = message.params ?? {}
          const normalizedApproval = normalized.find((item) => item.kind === 'approval')
          if (normalizedApproval?.kind !== 'approval') return
          client.approvals.push({
            id: normalizedApproval.id,
            requestId: message.id,
            method,
            kind: normalizedApproval.approvalKind,
            title: normalizedApproval.title,
            ...(normalizedApproval.command
              ? { command: normalizedApproval.command }
              : {}),
            ...(normalizedApproval.cwd ? { cwd: normalizedApproval.cwd } : {}),
            ...(normalizedApproval.reason ? { reason: normalizedApproval.reason } : {}),
            ...(params.permissions && typeof params.permissions === 'object'
              ? { permissions: params.permissions as Record<string, unknown> }
              : {}),
          })
          client.busy = true
          return
        }
        child.stdin.write(
          `${JSON.stringify({ id: message.id, error: { code: -32601, message: 'This client cannot approve this request.' } })}\n`,
        )
      } else if (message.method === 'item/agentMessage/delta') {
        const event = normalized.find((item) => item.kind === 'message')
        client.progress = (
          client.progress + (event?.kind === 'message' ? event.text : '')
        ).slice(-30000)
      } else if (message.method === 'turn/completed') {
        client.busy = false
        client.approvals = []
        client.turnId = undefined
        const turn = message.params?.turn as
          | { status?: string; error?: { message?: string } }
          | undefined
        const status = turn?.status
        client.activity?.finish({
          status:
            status === 'completed' || status === 'interrupted'
              ? status
              : client.stopped
                ? 'interrupted'
                : 'failed',
          observedTurn: status === 'completed',
        })
        // Codex reports the reason a turn failed; keep it instead of a generic status.
        const failure = describeCodexTurnFailure({
          message:
            turn?.error?.message ??
            (typeof message.params?.error?.message === 'string'
              ? message.params.error.message
              : ''),
          status,
        })
        void loadFeatureBundle({ root: props.root, featureId: args.featureId })
          .then(({ state }) => {
            const run = (state.agentRuns ?? []).find(
              (candidate) => candidate.id === args.runId,
            )
            const agentId = args.runId.startsWith('agent:')
              ? args.runId.slice('agent:'.length)
              : run?.agentId
            const stopped = Boolean(client.stopped)
            client.stopped = false
            if (agentId && !stopped)
              void noteFeatureAgentActivity({
                root: props.root,
                featureId: args.featureId,
                agentId,
                role: status === 'completed' ? 'agent' : 'error',
                text: client.progress || (status === 'completed' ? '' : failure),
              }).catch(() => undefined)
            // A failed turn leaves no agent message in the thread, so record the
            // reason in the transcript. Otherwise the run looks idle with no reply
            // and the supervisor settles it as interrupted instead of failed.
            if (agentId && !stopped && status !== 'completed') {
              void appendMessages({
                featureId: args.featureId,
                agentId,
                messages: [{ role: 'error', text: failure }],
              }).catch(() => undefined)
            }
            if (run && ['starting', 'running'].includes(run.status))
              return updateRun({
                root: props.root,
                featureId: args.featureId,
                runId: args.runId,
                expectedStatuses: ['starting', 'running'],
                patch: {
                  status:
                    status === 'completed'
                      ? 'completed'
                      : status === 'interrupted'
                        ? 'interrupted'
                        : 'failed',
                  finishedAt: new Date().toISOString(),
                  ...(status === 'completed' ? {} : { error: failure }),
                },
              })
          })
          .catch(() => undefined)
      }
    })
    try {
      await client.call('initialize', {
        clientInfo: {
          name: 'feature_manager',
          title: 'Agent Center',
          version: '1.0.0',
        },
        capabilities: {},
      })
      client.notify('initialized')
      const account = await client.call('account/read', { refreshToken: false })
      if (account?.requiresOpenaiAuth && !account.account)
        throw new Error(codexSignInRequiredMessage)
      if (exited) throw new Error('Codex app-server exited during startup.')
      clients.set(key(args.featureId, args.runId), client)
      registered = true
      return client
    } catch (error) {
      child.kill()
      throw error
    }
  }
  const stopClient = async (client: Client): Promise<void> => {
    if (client.child.exitCode !== null) return
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, 1500)
      client.child.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
      client.child.kill()
    })
  }
  const getRun = async (featureId: string, runId: string): Promise<AgentRun> => {
    const { state } = await loadFeatureBundle({ root: props.root, featureId })
    const run = (state.agentRuns ?? []).find((item) => item.id === runId)
    if (!run) throw new Error('Agent run not found.')
    return run
  }
  const activeRunForAgent = async (args: {
    featureId: string
    agent: FeatureAgent
  }): Promise<AgentRun | undefined> => {
    if (!args.agent.threadId) return undefined
    const { state } = await loadFeatureBundle({
      root: props.root,
      featureId: args.featureId,
    })
    return (state.agentRuns ?? []).find(
      (run) =>
        run.threadId === args.agent.threadId &&
        ['starting', 'running'].includes(run.status),
    )
  }
  const syntheticRun = (agent: FeatureAgent): AgentRun => ({
    id: agentRunId(agent.id),
    taskId: '',
    planVersion: '',
    status: 'completed',
    startedAt: agent.createdAt,
    threadId: agent.threadId,
    agentId: agent.id,
  })
  const getClient = async (args: {
    featureId: string
    run: AgentRun
    connection: AgentModelConnection
    allowRestart?: boolean
    cwd?: string
  }): Promise<Client> => {
    const clientKey = key(args.featureId, args.run.id)
    if (!args.run.threadId)
      throw new Error(
        'Conversation history is unavailable because no thread was created.',
      )
    const { state } = await loadFeatureBundle({
      root: props.root,
      featureId: args.featureId,
    })
    const active = (state.agentRuns ?? []).find(
      (candidate) =>
        candidate.id !== args.run.id &&
        candidate.threadId === args.run.threadId &&
        ['starting', 'running'].includes(candidate.status),
    )
    if (active)
      throw new Error(
        'This conversation is active in a newer run. Open that run to chat.',
      )
    const existing = clients.get(clientKey)
    if (existing) {
      if (existing.signature === args.connection.signature) return existing
      if (!args.allowRestart) return existing
      if (existing.busy)
        throw new Error(
          'The conversation is still responding with the previous model settings. Try again when it finishes.',
        )
      clients.delete(clientKey)
      recovering.delete(clientKey)
      await stopClient(existing)
    }
    if (
      ['starting', 'running'].includes(args.run.status) &&
      args.run.ownerPid !== process.pid &&
      ownerAlive(args.run)
    )
      throw new Error(
        'This run is active in another Agent Center server. Open its Agent Center to chat.',
      )
    let recovery = recovering.get(clientKey)
    if (!recovery) {
      recovery = (async () => {
        const client = await startClient({
          featureId: args.featureId,
          runId: args.run.id,
          connection: args.connection,
          ...(args.cwd ? { cwd: args.cwd } : {}),
        })
        try {
          await client.call('thread/resume', {
            threadId: args.run.threadId,
            cwd: args.cwd ?? props.root,
            approvalPolicy: 'never',
          })
          return client
        } catch (error) {
          clients.delete(clientKey)
          client.child.kill()
          throw error
        }
      })()
      recovering.set(clientKey, recovery)
    }
    try {
      return await recovery
    } finally {
      recovering.delete(clientKey)
    }
  }
  const agentRuntimeRoot = async (args: {
    featureId: string
    agent: FeatureAgent
  }): Promise<{ root: string; agent: FeatureAgent }> =>
    resolveAgentRuntimeRoot({
      root: props.root,
      featureId: args.featureId,
      agent: args.agent,
    })
  const ensureAgentThread = async (args: {
    featureId: string
    agent: FeatureAgent
    model: AgentModelConfig
    connection: AgentModelConnection
    runtimeRoot?: string
  }): Promise<AgentRun> => {
    if (args.agent.threadId) return syntheticRun(args.agent)
    const creationKey = key(args.featureId, agentRunId(args.agent.id))
    const pending = agentThreads.get(creationKey)
    if (pending) return pending
    const creation = (async (): Promise<AgentRun> => {
      const bundle = await loadFeatureBundle({
        root: props.root,
        featureId: args.featureId,
      })
      const latest = readFeatureAgents({ state: bundle.state })
      const current = latest.agents.find((candidate) => candidate.id === args.agent.id)
      if (current?.threadId) return syntheticRun(current)
      const client = await startClient({
        featureId: args.featureId,
        runId: agentRunId(args.agent.id),
        connection: args.connection,
        ...(args.runtimeRoot ? { cwd: args.runtimeRoot } : {}),
      })
      try {
        const handoff = args.agent.messages?.length
          ? `Conversation so far, handed off from an earlier model. Continue it using this transcript:\n\n${handoffText(args.agent.messages)}`
          : ''
        const developerInstructions = agentSystemInstructions({
          featureId: args.featureId,
          agentName: args.agent.name,
          agentGoal: args.agent.goal,
          feature: bundle.feature,
          featuresPath: (await resolveFeaturesRoot({ root: props.root })).featuresPath,
          handoff,
        })
        const result = await client.call('thread/start', {
          cwd: args.runtimeRoot ?? props.root,
          model: args.model.model,
          approvalPolicy: 'never',
          developerInstructions,
        })
        const threadId = result?.thread?.id
        if (typeof threadId !== 'string' || !threadId)
          throw new Error('Codex did not return a thread ID.')
        await setFeatureAgentThread({
          root: props.root,
          featureId: args.featureId,
          agentId: args.agent.id,
          threadId,
        })
        return { ...syntheticRun({ ...args.agent, threadId }), threadId }
      } catch (error) {
        clients.delete(creationKey)
        client.child.kill()
        throw error
      }
    })()
    agentThreads.set(creationKey, creation)
    try {
      return await creation
    } finally {
      agentThreads.delete(creationKey)
    }
  }
  const readAgentTranscript = async (args: {
    featureId: string
    agent: FeatureAgent
    model: AgentModelConfig
  }): Promise<FeatureAgentMessage[]> => {
    const persisted = args.agent.messages ?? []
    if (args.model.runtime !== 'codex' || !args.agent.threadId) return persisted
    const run = syntheticRun(args.agent)
    const chatKey = key(args.featureId, run.id)
    // Resume the thread in the checkout the agent actually edits, which is the
    // feature's checkout unless the workspace gave the agent its own worktree.
    const { root: runtimeRoot } = await resolveAgentRuntimeRoot({
      root: props.root,
      featureId: args.featureId,
      agent: args.agent,
    })
    const client = await getClient({
      featureId: args.featureId,
      run,
      connection: connectionForModel(args.model),
      cwd: runtimeRoot,
    })
    let stop = true
    try {
      if (client.busy) {
        stop = false
        throw new Error('This agent is still responding.')
      }
      const history = await client.call('thread/read', {
        threadId: args.agent.threadId,
        includeTurns: true,
      })
      const items = (history?.thread?.turns ?? []).flatMap((turn: any) =>
        Array.isArray(turn?.items) ? turn.items : [],
      )
      return [...persisted, ...transcriptFromItems(items)]
    } catch (error) {
      if (emptyThreadError(error instanceof Error ? error.message : '')) return persisted
      throw error
    } finally {
      if (stop) {
        clients.delete(chatKey)
        await stopClient(client)
      }
    }
  }
  const inspectAgentConversation = async (args: {
    featureId: string
    agent: FeatureAgent
    model: AgentModelConfig
    connection: AgentModelConnection
  }) => {
    const runtime = await agentRuntimeRoot({
      featureId: args.featureId,
      agent: args.agent,
    })
    const agent = runtime.agent
    const run = await ensureAgentThread({ ...args, agent, runtimeRoot: runtime.root })
    try {
      const client = await getClient({
        featureId: args.featureId,
        run,
        connection: args.connection,
        cwd: runtime.root,
      })
      const history = await client.call('thread/read', {
        threadId: run.threadId,
        includeTurns: true,
      })
      return {
        run,
        history: withAgentMessages(
          normalizeCodexHistory({ history: history.thread }).history,
          args.agent.messages,
        ),
        progress: client.progress,
        busy: client.busy,
        approval: client.approvals[0] ?? null,
        question: null,
        historyError: null,
        runtimeError: null,
        model: args.model.id,
        runtime: args.model.runtime,
        agent: { id: args.agent.id, name: args.agent.name },
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'History unavailable.'
      if (emptyThreadError(message))
        return {
          run,
          history: withAgentMessages({ turns: [] }, args.agent.messages),
          progress: '',
          busy: false,
          approval: null,
          question: null,
          historyError: null,
          runtimeError: null,
          model: args.model.id,
          runtime: args.model.runtime,
          agent: { id: args.agent.id, name: args.agent.name },
        }
      return {
        run,
        history: withAgentMessages({ turns: [] }, args.agent.messages),
        progress: '',
        busy: false,
        approval: null,
        question: null,
        historyError: message,
        runtimeError: null,
        model: args.model.id,
        runtime: args.model.runtime,
        agent: { id: args.agent.id, name: args.agent.name },
      }
    }
  }
  const inspectRun = async (args: {
    featureId: string
    run: AgentRun
    model: AgentModelConfig
    connection: AgentModelConnection
  }) => {
    let run = args.run
    if (
      ['starting', 'running'].includes(run.status) &&
      !ownerAlive(run) &&
      !clients.has(key(args.featureId, run.id))
    ) {
      run = (
        await updateRun({
          root: props.root,
          featureId: args.featureId,
          runId: run.id,
          expectedStatuses: ['starting', 'running'],
          patch: {
            status: 'interrupted',
            finishedAt: new Date().toISOString(),
            error: 'Agent Center restarted while this run was active.',
          },
        })
      ).run
    }
    if (!run.threadId)
      return {
        run,
        history: null,
        progress: '',
        busy: false,
        approval: null,
        question: null,
        historyError: 'No conversation was created.',
        runtimeError: null,
        model: args.model.id,
        runtime: args.model.runtime,
      }
    try {
      const client = await getClient({
        featureId: args.featureId,
        run,
        connection: args.connection,
      })
      const history = await client.call('thread/read', {
        threadId: run.threadId,
        includeTurns: true,
      })
      return {
        run,
        history: normalizeCodexHistory({ history: history.thread }).history,
        progress: client.progress,
        busy: client.busy,
        approval: client.approvals[0] ?? null,
        question: null,
        historyError: null,
        runtimeError: null,
        model: args.model.id,
        runtime: args.model.runtime,
      }
    } catch (error) {
      return {
        run,
        history: null,
        progress: '',
        busy: false,
        approval: null,
        question: null,
        historyError: error instanceof Error ? error.message : 'History unavailable.',
        runtimeError: null,
        model: args.model.id,
        runtime: args.model.runtime,
      }
    }
  }
  const sendWithConnection = async (args: {
    featureId: string
    run: AgentRun
    message: string
    attachments?: PendingAttachment[]
    connection: AgentModelConnection
    model: AgentModelConfig
    workspaceId?: string
    planVersion?: string
    newThread?: boolean
    recordUser?: boolean
    storeUser?: (session?: DevelopmentSession) => Promise<void>
    effort?: string
    runtimeRoot?: string
  }) => {
    const client = await getClient({
      featureId: args.featureId,
      run: args.run,
      connection: args.connection,
      allowRestart: true,
      cwd: args.runtimeRoot,
    })
    const prepared = await writeAttachments({
      featureId: args.featureId,
      attachments: args.attachments,
    })
    const text = [args.message, prepared.text].filter(Boolean).join('\n\n')
    const input = [{ type: 'text', text, text_elements: [] }]
    try {
      if (client.busy) {
        await args.storeUser?.(client.activity?.session())
        if (!client.turnId)
          throw new Error('The current turn is starting; try again shortly.')
        await client.call('turn/steer', {
          threadId: args.run.threadId,
          expectedTurnId: client.turnId,
          input,
        })
        if (args.recordUser)
          client.activity?.recordUserMessage({ id: randomUUID(), text: args.message })
        return { delivered: true }
      }
      const activity = createRuntimeActivity({
        root: props.root,
        model: args.model,
        nativeSessionId: args.run.threadId,
        runSession:
          args.run.taskId && ['starting', 'running'].includes(args.run.status)
            ? {
                id: activityKey({ parts: [args.featureId, args.run.id, 'run'] }),
                startedAt: args.run.startedAt,
              }
            : undefined,
        identity: {
          featureId: args.featureId,
          agentId: args.run.agentId,
          conversationId: args.run.agentId,
          agentTypeId: FEATURE_AGENT_TYPE_ID,
          taskId: args.run.taskId || undefined,
          runId: args.run.taskId ? args.run.id : undefined,
          planVersion: args.run.planVersion || args.planVersion,
          workspaceId: args.workspaceId,
        },
      })
      client.activity = activity
      activity.start()
      if (args.run.threadId && !args.newThread)
        activity.setNativeSession({ id: args.run.threadId, resumed: true })
      client.busy = true
      client.progress = ''
      client.stopped = false
      if (args.recordUser) activity.recordUserMessage({ id: 'user', text: args.message })
      try {
        await args.storeUser?.(activity.session())
        const started = await client.call('turn/start', {
          threadId: args.run.threadId,
          input,
          model: args.model.model,
          ...(args.effort ? { effort: args.effort } : {}),
        })
        if (client.busy) client.turnId = started?.turn?.id
        return { delivered: true }
      } catch (error) {
        activity.finish({ status: 'failed' })
        client.busy = false
        throw error
      }
    } catch (error) {
      await prepared.cleanup()
      throw error
    }
  }
  const runner = {
    launch: async (args: { featureId: string; taskId: string }) => {
      const { run } = await reserveRun({ root: props.root, ...args })
      try {
        const { feature, state } = await loadFeatureBundle({
          root: props.root,
          featureId: args.featureId,
        })
        assertFeatureWritable({ state, featureId: args.featureId })
        const resolved = await resolveAgent({
          featureId: args.featureId,
          agentId: run.agentId,
        })
        if (resolved.model.runtime !== 'codex')
          throw new Error(
            'Task launches use a Codex agent. Switch this feature to a Codex agent before launching.',
          )
        const connection = connectionForModel(resolved.model)
        const chatKey = key(args.featureId, agentRunId(resolved.agent.id))
        const chatClient = clients.get(chatKey)
        if (chatClient?.busy)
          throw new Error('This agent is still responding. Try again when it finishes.')
        if (chatClient) {
          clients.delete(chatKey)
          await stopClient(chatClient)
        }
        if (run.threadId) {
          const { state } = await loadFeatureBundle({
            root: props.root,
            featureId: args.featureId,
          })
          for (const previous of state.agentRuns ?? []) {
            if (previous.id !== run.id && previous.threadId === run.threadId) {
              const oldKey = key(args.featureId, previous.id)
              const oldClient = clients.get(oldKey)
              if (oldClient?.busy)
                throw new Error(
                  'This conversation is still responding. Try again when it finishes.',
                )
              if (oldClient) {
                clients.delete(oldKey)
                await stopClient(oldClient)
              }
            }
          }
        }
        const client = await startClient({
          featureId: args.featureId,
          runId: run.id,
          connection,
        })
        const developerInstructions = agentSystemInstructions({
          featureId: args.featureId,
          agentName: resolved.agent.name,
          agentGoal: resolved.agent.goal,
          feature,
          featuresPath: (await resolveFeaturesRoot({ root: props.root })).featuresPath,
        })
        const result = await client.call(
          run.threadId ? 'thread/resume' : 'thread/start',
          run.threadId
            ? {
                threadId: run.threadId,
                cwd: props.root,
                approvalPolicy: 'never',
                developerInstructions,
              }
            : {
                cwd: props.root,
                model: resolved.model.model,
                approvalPolicy: 'never',
                developerInstructions,
              },
        )
        const threadId = result?.thread?.id
        if (typeof threadId !== 'string' || !threadId)
          throw new Error('Codex did not return a thread ID.')
        await updateRun({
          root: props.root,
          featureId: args.featureId,
          runId: run.id,
          patch: { threadId, status: 'running' },
        })
        client.activity = createRuntimeActivity({
          root: props.root,
          model: resolved.model,
          runSession: {
            id: activityKey({ parts: [args.featureId, run.id, 'run'] }),
            startedAt: run.startedAt,
          },
          identity: {
            featureId: args.featureId,
            taskId: run.taskId,
            planVersion: run.planVersion,
            runId: run.id,
            agentId: resolved.agent.id,
            conversationId: resolved.agent.id,
            agentTypeId: FEATURE_AGENT_TYPE_ID,
            workspaceId: resolved.agent.worktreeBranch,
          },
        })
        client.activity.setNativeSession({ id: threadId, resumed: Boolean(run.threadId) })
        client.busy = true
        const started = await client.call('turn/start', {
          threadId,
          model: resolved.model.model,
          effort: resolved.agent.reasoningEffort,
          input: [
            {
              type: 'text',
              text: `Implement task ${args.taskId} of feature ${args.featureId}. Follow the repository feature-implementation skill, retrieve the task context, claim the task yourself, and follow its stop policy. Do not approve or verify.`,
              text_elements: [],
            },
          ],
        })
        if (client.busy) client.turnId = started?.turn?.id
        await markFeatureAgentStarted({
          root: props.root,
          featureId: args.featureId,
          agentId: resolved.agent.id,
        }).catch(() => undefined)
        await noteFeatureAgentActivity({
          root: props.root,
          featureId: args.featureId,
          agentId: resolved.agent.id,
          role: 'user',
          text: `Implement task ${args.taskId} of feature ${args.featureId}.`,
        }).catch(() => undefined)
        return { run: await getRun(args.featureId, run.id) }
      } catch (error) {
        const client = clients.get(key(args.featureId, run.id))
        if (client) {
          clients.delete(key(args.featureId, run.id))
          client.child.kill()
        }
        await updateRun({
          root: props.root,
          featureId: args.featureId,
          runId: run.id,
          patch: {
            status: 'failed',
            error: error instanceof Error ? error.message : 'Codex startup failed.',
            finishedAt: new Date().toISOString(),
          },
        })
        throw error
      }
    },
    reconcile: async (args: { featureId: string; run: AgentRun }) => {
      if (
        ['starting', 'running'].includes(args.run.status) &&
        !ownerAlive(args.run) &&
        !clients.has(key(args.featureId, args.run.id))
      ) {
        return (
          await updateRun({
            root: props.root,
            featureId: args.featureId,
            runId: args.run.id,
            expectedStatuses: ['starting', 'running'],
            patch: {
              status: 'interrupted',
              finishedAt: new Date().toISOString(),
              error: 'Agent Center restarted while this run was active.',
            },
          })
        ).run
      }
      return args.run
    },
    inspect: async (args: { featureId: string; runId: string }) => {
      const run = await getRun(args.featureId, args.runId)
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: run.agentId,
      })
      const readiness = agentModelRuntimeError({
        model: resolved.model,
        commandOverride: props.command,
        dshCommandOverride: props.dshCommand,
      })
      if (readiness)
        return {
          run,
          history: null,
          progress: '',
          busy: false,
          approval: null,
          question: null,
          historyError: null,
          runtimeError: readiness,
          model: resolved.model.id,
          runtime: resolved.model.runtime,
        }
      const connection = connectionForModel(resolved.model)
      return inspectRun({
        featureId: args.featureId,
        run,
        model: resolved.model,
        connection,
      })
    },
    send: async (args: {
      featureId: string
      runId: string
      message: string
      attachments?: PendingAttachment[]
    }) => {
      const run = await getRun(args.featureId, args.runId)
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: run.agentId,
      })
      const readiness = agentModelRuntimeError({
        model: resolved.model,
        commandOverride: props.command,
        dshCommandOverride: props.dshCommand,
      })
      if (readiness) throw new Error(readiness)
      const connection = connectionForModel(resolved.model)
      return sendWithConnection({
        featureId: args.featureId,
        run,
        message: args.message,
        attachments: args.attachments,
        connection,
        model: resolved.model,
        workspaceId: resolved.agent.worktreeBranch,
        recordUser: true,
        effort: resolved.agent.reasoningEffort,
      })
    },
    inspectFeature: async (args: { featureId: string; agentId?: string }) => {
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: args.agentId,
      })
      const readiness = agentModelRuntimeError({
        model: resolved.model,
        commandOverride: props.command,
        dshCommandOverride: props.dshCommand,
      })
      const agentInfo = { id: resolved.agent.id, name: resolved.agent.name }
      if (resolved.model.runtime !== 'codex') {
        const job = dshJobs.get(dshKey(args.featureId, resolved.agent.id))
        const items = [
          ...(resolved.agent.messages ?? []).map((message) => ({
            id: message.id,
            type:
              message.role === 'user'
                ? 'userMessage'
                : message.role === 'agent'
                  ? 'agentMessage'
                  : 'errorMessage',
            text: message.text,
            ...(message.answers?.length ? { answers: message.answers } : {}),
          })),
          ...(job
            ? providerActivityItems({ activities: job.providerActivities }).items.filter(
                (item) => job.busy || item.type === 'fileChange',
              )
            : []),
        ]
        const run: AgentRun = {
          ...syntheticRun(resolved.agent),
          status: job?.busy ? 'running' : 'completed',
        }
        const question = await readDshQuestion(job?.questionDirectory)
        return {
          run,
          history: { turns: items.length ? [{ items }] : [] },
          progress: job?.busy ? job.progress : '',
          busy: job?.busy ?? false,
          approval: job?.antigravity?.approval().approval ?? null,
          question,
          historyError: null,
          runtimeError: readiness,
          model: resolved.model.id,
          runtime: resolved.model.runtime,
          agent: agentInfo,
        }
      }
      if (readiness)
        return {
          run: syntheticRun(resolved.agent),
          history: null,
          progress: '',
          busy: false,
          approval: null,
          question: null,
          historyError: null,
          runtimeError: readiness,
          model: resolved.model.id,
          runtime: resolved.model.runtime,
          agent: agentInfo,
        }
      let connection: AgentModelConnection
      try {
        connection = connectionForModel(resolved.model)
      } catch (error) {
        return {
          run: syntheticRun(resolved.agent),
          history: null,
          progress: '',
          busy: false,
          approval: null,
          question: null,
          historyError: null,
          runtimeError:
            error instanceof Error ? error.message : 'The selected model is not ready.',
          model: resolved.model.id,
          runtime: resolved.model.runtime,
          agent: agentInfo,
        }
      }
      const active = await activeRunForAgent({
        featureId: args.featureId,
        agent: resolved.agent,
      })
      if (active)
        return {
          ...(await inspectRun({
            featureId: args.featureId,
            run: active,
            model: resolved.model,
            connection,
          })),
          agent: agentInfo,
        }
      return inspectAgentConversation({
        featureId: args.featureId,
        agent: resolved.agent,
        model: resolved.model,
        connection,
      })
    },
    respondToApproval: async (args: {
      featureId: string
      agentId?: string
      approvalId: string
      decision: 'accept' | 'acceptForSession' | 'decline'
    }) => {
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: args.agentId,
      })
      const job = dshJobs.get(dshKey(args.featureId, resolved.agent.id))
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
      const client = clients.get(key(args.featureId, agentRunId(resolved.agent.id)))
      if (!client) throw new Error('This agent is not waiting for approval.')
      const approval = client.approvals.find(
        (candidate) => candidate.id === args.approvalId,
      )
      if (!approval) throw new Error('This approval is no longer pending.')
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
      client.approvals = client.approvals.filter(
        (candidate) => candidate.id !== approval.id,
      )
      client.activity?.resolveApproval({ id: approval.id, decision: args.decision })
      return { ok: true }
    },
    answerQuestion: async (args: {
      featureId: string
      agentId?: string
      questionId: string
      answer: unknown
    }) => {
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: args.agentId,
      })
      const job = dshJobs.get(dshKey(args.featureId, resolved.agent.id))
      if (!job?.questionDirectory)
        throw new Error('This agent is not waiting for an answer.')
      const question = await readDshQuestion(job.questionDirectory)
      await writeFile(
        join(job.questionDirectory, `answer-${args.questionId}.json`),
        JSON.stringify(args.answer),
        'utf8',
      )
      // The runtime has its answer; the thread keeps what was asked and answered.
      if (question?.id === args.questionId) {
        const record = recordQuestionAnswers({ question, answer: args.answer })
        await appendFeatureAgentMessages({
          root: props.root,
          featureId: args.featureId,
          agentId: resolved.agent.id,
          activitySession: job.activity.session(),
          messages: [{ role: 'user', text: record.text, answers: record.answers }],
        }).catch(() => undefined)
      }
      return { ok: true }
    },
    sendFeature: async (args: {
      featureId: string
      agentId?: string
      message: string
      attachments?: PendingAttachment[]
      model?: string
    }) => {
      const archived = await loadFeatureBundle({
        root: props.root,
        featureId: args.featureId,
      })
      assertFeatureWritable({ state: archived.state, featureId: args.featureId })
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: args.agentId,
      })
      const requested = args.model
        ? await resolveAgentModelConfig({ root: props.root, id: args.model })
        : resolved.model
      if (
        resolved.agent.modelId !== requested.id &&
        featureAgentStarted({ agent: resolved.agent })
      )
        throw new Error(
          'Change the model in the composer before sending the message so the conversation can be handed off.',
        )
      if (resolved.agent.modelId !== requested.id)
        await setFeatureAgentModel({
          root: props.root,
          featureId: args.featureId,
          agentId: resolved.agent.id,
          modelId: requested.id,
        })
      const readiness = agentModelRuntimeError({
        model: requested,
        commandOverride: props.command,
        dshCommandOverride: props.dshCommand,
      })
      if (readiness) throw new Error(readiness)
      const connection = connectionForModel(requested)
      let agent = { ...resolved.agent, modelId: requested.id }
      const runtime = await agentRuntimeRoot({ featureId: args.featureId, agent })
      agent = runtime.agent
      const runtimeRoot = runtime.root
      let userRecorded = false
      const storeUser = async (activitySession?: DevelopmentSession): Promise<void> => {
        if (userRecorded) return
        userRecorded = true
        await noteFeatureAgentActivity({
          root: props.root,
          featureId: args.featureId,
          agentId: agent.id,
          activitySession,
          role: 'user',
          text: [
            args.message,
            ...(args.attachments ?? []).map(
              (attachment) => `Attached: ${attachment.name}`,
            ),
          ].join('\n'),
          searchText: true,
        }).catch(() => undefined)
      }
      try {
        if (
          agent.name.trim() === 'New agent' &&
          !agent.startedAt &&
          !(agent.messages?.length ?? 0)
        ) {
          const derivedName = agentNameFromMessage(args.message)
          if (derivedName) {
            await renameFeatureAgent({
              root: props.root,
              featureId: args.featureId,
              agentId: agent.id,
              name: derivedName,
              goal: args.message.trim().slice(0, 500),
            }).catch(() => undefined)
            agent = { ...agent, name: derivedName }
          }
        }
        if (requested.runtime !== 'codex') {
          const result = await sendDsh({
            featureId: args.featureId,
            agent,
            model: requested,
            connection,
            message: args.message,
            attachments: args.attachments,
            runtimeRoot,
          })
          await markFeatureAgentStarted({
            root: props.root,
            featureId: args.featureId,
            agentId: agent.id,
          }).catch(() => undefined)
          return result
        }
        const result = await (async () => {
          const active = await activeRunForAgent({ featureId: args.featureId, agent })
          if (active)
            return sendWithConnection({
              featureId: args.featureId,
              run: active,
              message: args.message,
              attachments: args.attachments,
              connection,
              model: requested,
              storeUser,
              workspaceId: agent.worktreeBranch,
              planVersion: archived.planVersion,
              effort: agent.reasoningEffort,
              runtimeRoot,
            })
          const run = await ensureAgentThread({
            featureId: args.featureId,
            agent,
            model: requested,
            connection,
            runtimeRoot,
          })
          return sendWithConnection({
            featureId: args.featureId,
            run,
            message: args.message,
            attachments: args.attachments,
            connection,
            model: requested,
            workspaceId: agent.worktreeBranch,
            planVersion: archived.planVersion,
            newThread: !agent.threadId,
            storeUser,
            effort: agent.reasoningEffort,
            runtimeRoot,
          })
        })()
        await markFeatureAgentStarted({
          root: props.root,
          featureId: args.featureId,
          agentId: agent.id,
        }).catch(() => undefined)
        return result
      } catch (error) {
        if (requested.runtime === 'codex') await storeUser()
        await noteFeatureAgentActivity({
          root: props.root,
          featureId: args.featureId,
          agentId: agent.id,
          role: 'error',
          text: error instanceof Error ? error.message : 'Delivery failed.',
        }).catch(() => undefined)
        throw error
      }
    },
    stopAgent: async (args: { featureId: string; agentId?: string }) => {
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: args.agentId,
      })
      const job = dshJobs.get(dshKey(args.featureId, resolved.agent.id))
      if (job?.busy) {
        job.stopped = true
        if (job.antigravity) job.antigravity.stop()
        else job.child.kill()
        // A harness that ignores SIGTERM must not leave the conversation busy.
        setTimeout(() => {
          if (job.child.exitCode === null) job.child.kill('SIGKILL')
        }, 3000).unref()
        return { stopped: true }
      }
      const chatKey = key(args.featureId, agentRunId(resolved.agent.id))
      const client = clients.get(chatKey)
      if (!client?.busy) throw new Error('This agent is not running.')
      if (!resolved.agent.threadId)
        throw new Error('The conversation is still starting; try again in a moment.')
      // Codex may keep a turn alive while a tool call is stuck. Interrupt it, then
      // stop reporting the conversation as busy and end the app-server process so
      // the stop is real. The thread is persisted and resumes on the next message.
      client.stopped = true
      client.busy = false
      client.approvals = []
      client.turnId = undefined
      clients.delete(chatKey)
      try {
        await Promise.race([
          client.call('turn/interrupt', { threadId: resolved.agent.threadId }),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Codex interrupt timed out.')), 2500),
          ),
        ])
        await new Promise((resolve) => setTimeout(resolve, 300))
      } catch {
        // The process is killed below regardless.
      }
      client.child.kill()
      setTimeout(() => {
        if (client.child.exitCode === null) client.child.kill('SIGKILL')
      }, 3000).unref()
      return { stopped: true }
    },
    readAgentHistory: async (args: {
      featureId: string
      agentId: string
    }): Promise<FeatureAgentMessage[]> => {
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: args.agentId,
      })
      if (
        !resolved.agent.threadId &&
        !resolved.agent.dshSessionId &&
        (resolved.agent.messages?.length ?? 0) === 0
      )
        return []
      return readAgentTranscript({
        featureId: args.featureId,
        agent: resolved.agent,
        model: resolved.model,
      })
    },
    featureAgentBusy: (args: { featureId: string; agentId: string }): boolean => {
      const chat = clients.get(key(args.featureId, agentRunId(args.agentId)))
      if (chat?.busy) return true
      return Boolean(dshJobs.get(dshKey(args.featureId, args.agentId))?.busy)
    },
    setModel: async (args: { featureId: string; agentId?: string; modelId: string }) => {
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: args.agentId,
      })
      if (resolved.agent.modelId === args.modelId)
        return { model: args.modelId, agentId: resolved.agent.id, handedOff: false }
      const target = await resolveAgentModelConfig({ root: props.root, id: args.modelId })
      const started = featureAgentStarted({ agent: resolved.agent })
      const chatKey = key(args.featureId, agentRunId(resolved.agent.id))
      const chatClient = clients.get(chatKey)
      if (chatClient?.busy)
        throw new Error(
          'Wait for the current response to finish before changing the model.',
        )
      const jobKey = dshKey(args.featureId, resolved.agent.id)
      const job = dshJobs.get(jobKey)
      if (job?.busy)
        throw new Error(
          'Wait for the current response to finish before changing the model.',
        )
      const active = await activeRunForAgent({
        featureId: args.featureId,
        agent: resolved.agent,
      })
      if (active)
        throw new Error(
          'Wait for the active task run to finish before changing the model.',
        )
      const messages = started
        ? await readAgentTranscript({
            featureId: args.featureId,
            agent: resolved.agent,
            model: resolved.model,
          })
        : (resolved.agent.messages ?? [])
      if (chatClient) {
        clients.delete(chatKey)
        await stopClient(chatClient)
      }
      claudePool.stop({ key: jobKey })
      sentBriefings.delete(jobKey)
      if (job) {
        dshJobs.delete(jobKey)
        job.child.kill()
        if (job.patchDirectory)
          void rm(job.patchDirectory, { recursive: true, force: true }).catch(
            () => undefined,
          )
        if (job.questionDirectory)
          void rm(job.questionDirectory, { recursive: true, force: true }).catch(
            () => undefined,
          )
      }
      await handoffFeatureAgentModel({
        root: props.root,
        featureId: args.featureId,
        agentId: resolved.agent.id,
        modelId: target.id,
        messages,
      })
      return { model: target.id, agentId: resolved.agent.id, handedOff: started }
    },
    deleteAgent: async (args: { featureId: string; agentId: string }) => {
      const chatKey = key(args.featureId, agentRunId(args.agentId))
      const client = clients.get(chatKey)
      if (client?.busy)
        throw new Error('This agent is still responding. Try again when it finishes.')
      const jobKey = dshKey(args.featureId, args.agentId)
      const job = dshJobs.get(jobKey)
      if (job?.busy)
        throw new Error('This agent is still responding. Try again when it finishes.')
      const result = await deleteFeatureAgent({
        root: props.root,
        featureId: args.featureId,
        agentId: args.agentId,
      })
      if (client) {
        clients.delete(chatKey)
        await stopClient(client)
      }
      claudePool.stop({ key: jobKey })
      sentBriefings.delete(jobKey)
      if (job) {
        dshJobs.delete(jobKey)
        job.child.kill()
        if (job.patchDirectory)
          void rm(job.patchDirectory, { recursive: true, force: true }).catch(
            () => undefined,
          )
        if (job.questionDirectory)
          void rm(job.questionDirectory, { recursive: true, force: true }).catch(
            () => undefined,
          )
      }
      return result
    },
    close: () => {
      clients.forEach((client) => {
        if (client.busy) client.activity?.finish({ status: 'interrupted' })
        client.child.kill()
      })
      clients.clear()
      claudePool.close()
      dshJobs.forEach((job) => {
        if (job.busy) job.activity.finish({ status: 'interrupted' })
        job.child.kill()
        if (job.patchDirectory)
          void rm(job.patchDirectory, { recursive: true, force: true }).catch(
            () => undefined,
          )
        if (job.questionDirectory)
          void rm(job.questionDirectory, { recursive: true, force: true }).catch(
            () => undefined,
          )
      })
      dshJobs.clear()
    },
  }
  return runner
}
