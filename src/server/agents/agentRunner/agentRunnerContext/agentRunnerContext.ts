import type { DevelopmentSession } from '../../../../schemas/activity.schema'
import { decodeAttachments } from '../../attachments/attachments'
import { writeDshPatch } from '../../turnEngine/writeDshPatch/writeDshPatch'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { featureAgentById } from '../../../../core/agents/featureAgents/featureAgents'
import { appendFeatureAgentMessages } from '../../../../core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import {
  handoffFeatureAgentModel,
  setFeatureAgentDshSession,
  setFeatureAgentEffort,
  setFeatureAgentModel,
} from '../../../../core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import {
  featureAgentStarted,
  readFeatureAgents,
} from '../../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import {
  createAgentModelConnection,
  resolveAgentModelConfig,
  type AgentModelConnection,
} from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { createClaudeProcessPool } from '../../claudeProcessPool/createClaudeProcessPool'
import { loadFeatureBundle } from '../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { resolveFeaturesRoot } from '../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { resolveAgentRuntimeRoot } from '../../../../core/agents/agentRuntimeRoot/resolveAgentRuntimeRoot'
import type { AgentModelConfig } from '../../../../schemas/agentModel.schema'
import type { AgentRun, FeatureAgent } from '../../../../schemas/state.schema'
import {
  type Client,
  type DshJob,
  type ResolvedAgent,
  type TranscriptRole,
  type PendingAttachment,
  type PendingQuestion,
} from '../agentRunnerTypes'
import { agentRunId } from '../utils/agentRunIds/agentRunIds'

export function createAgentRunnerContext(props: {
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
    return writeDshPatch({
      root: props.root,
      model,
      ...(safeEffort ? { effort: safeEffort } : {}),
      browserAgentId,
      plugin: 'feature-context',
      directoryPrefix: 'ac-dsh-',
    })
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
  const agentRuntimeRoot = async (args: {
    featureId: string
    agent: FeatureAgent
  }): Promise<{ root: string; agent: FeatureAgent }> =>
    resolveAgentRuntimeRoot({
      root: props.root,
      featureId: args.featureId,
      agent: args.agent,
    })
  return {
    props,
    ownerAlive,
    clients,
    recovering,
    agentThreads,
    dshJobs,
    claudePool,
    sentBriefings,
    connectionForModel,
    key,
    dshKey,
    resolveAgent,
    appendMessages,
    saveDshSession,
    writeAttachments,
    writeDshModelPatch,
    readDshQuestion,
    stopClient,
    getRun,
    activeRunForAgent,
    syntheticRun,
    agentRuntimeRoot,
  }
}

export type AgentRunnerContext = ReturnType<typeof createAgentRunnerContext>
