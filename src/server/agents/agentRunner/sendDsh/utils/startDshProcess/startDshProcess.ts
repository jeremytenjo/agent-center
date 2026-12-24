import type { AgentRunnerContext } from '../../../agentRunnerContext/agentRunnerContext'
import { antigravityTurn } from '../../../../antigravityTurn/antigravityTurn'
import { type PerTurnEvent } from '../../../../claudeStream/claudeStream'
import { prepareRuntimeCapabilities } from '../../../../agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'
import { type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createRuntimeTurnHandlers } from '../../../../turnEngine/runtimeTurnHandlers/runtimeTurnHandlers'
import { spawnDshTurn } from '../../../../turnEngine/spawnDshTurn/spawnDshTurn'
import { startClaudeTurn } from '../../../../turnEngine/startClaudeTurn/startClaudeTurn'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { type DshEvent } from '../../../agentRunnerTypes'
import { agentSystemInstructions } from '../../../utils/agentSystemInstructions/agentSystemInstructions'
import { sandboxTempRoot } from '../../../utils/agentRunIds/agentRunIds'
import type { DshTurn } from '../prepareDshTurn/prepareDshTurn'

export type StartedDshProcess = {
  antigravity?: ReturnType<typeof antigravityTurn>
  child: ChildProcessWithoutNullStreams
  end: () => void
  patchDirectory?: string
  questionDirectory?: string
}

type StartProps = {
  context: AgentRunnerContext
  turn: DshTurn
  handlers: ReturnType<typeof createRuntimeTurnHandlers>['handlers']
  onEvent: (event: DshEvent | PerTurnEvent) => void
  /** Per-turn folders the turn removes when it finishes. */
  turnDirectories: string[]
}

/**
 * Starts the turn in the agent's runtime: an Antigravity ACP session, a warm
 * Claude Code process or a DeepSeek harness process. A failed start removes
 * its folders and finishes the activity as failed.
 */
export async function startDshProcess(props: StartProps): Promise<StartedDshProcess> {
  const start =
    props.turn.runtime === 'antigravity'
      ? startAntigravityProcess(props)
      : props.turn.runtime === 'claude'
        ? startClaudeProcess(props)
        : startHarnessProcess(props)
  return start.catch(async (error: unknown) => {
    await Promise.all(
      props.turnDirectories.map((directory) =>
        rm(directory, { recursive: true, force: true }).catch(() => undefined),
      ),
    )
    props.turn.activity.finish({ status: 'failed' })
    throw error
  })
}

async function startAntigravityProcess(props: StartProps): Promise<StartedDshProcess> {
  const {
    args,
    runtime,
    sessionId,
    runtimeRoot,
    featureDirectory,
    sandboxDirectories,
    stableEnv,
    planVersion,
    briefing,
    capabilities,
    feature,
    featuresPath,
    task,
    activity,
  } = props.turn
  const { turnDirectories } = props
  const handleEvent = props.onEvent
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

async function startClaudeProcess(props: StartProps): Promise<StartedDshProcess> {
  const {
    args,
    sessionId,
    runtimeRoot,
    featureDirectory,
    sandboxDirectories,
    stableEnv,
    planVersion,
    briefing,
    capabilities,
    feature,
    featuresPath,
    task,
    jobKey,
  } = props.turn
  const { handlers } = props
  const claudePool = props.context.claudePool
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
  return startClaudeTurn({
    pool: claudePool,
    key: jobKey,
    signature: {
      command: args.connection.command,
      claudeOptions,
      runtimeRoot,
      systemPrompt,
      mcpServers: capabilities.mcpServers,
      stableEnv,
    },
    ...(sessionId ? { sessionId } : {}),
    command: args.connection.command,
    claudeOptions,
    systemPrompt,
    systemPromptFileName: 'system.md',
    capabilities: { capabilities },
    cwd: runtimeRoot,
    env: ({ directory }) => ({
      ...stableEnv,
      AC_QUESTION_DIR: join(directory, 'questions'),
      AC_AGENT_SESSION: sessionId ?? args.agent.id,
      // The version when the process started; the briefing holds the current one.
      AC_PLAN_VERSION: planVersion,
      AC_BRIEFING: join(directory, 'briefing.md'),
    }),
    beforeSend: async ({ directory }) => {
      await writeFile(join(directory, 'briefing.md'), briefing, { mode: 0o600 })
    },
    message: task,
    handlers,
  })
}

async function startHarnessProcess(props: StartProps): Promise<StartedDshProcess> {
  const {
    args,
    sessionId,
    runtimeRoot,
    featureDirectory,
    sandboxDirectories,
    stableEnv,
    planVersion,
    briefing,
    task,
    browserAgentId,
  } = props.turn
  const { handlers, turnDirectories } = props
  const writeDshModelPatch = props.context.writeDshModelPatch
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
  const { child } = spawnDshTurn({
    command: args.connection.command,
    patchFile: patch.file,
    readOnly: Boolean(args.agent.worktreePrunedAt),
    addDirs: [featureDirectory, sandboxTempRoot, ...sandboxDirectories],
    ...(sessionId ? { sessionId } : {}),
    cwd: runtimeRoot,
    env: {
      ...stableEnv,
      AC_QUESTION_DIR: questionDirectory,
      AC_AGENT_SESSION: sessionId ?? args.agent.id,
      AC_PLAN_VERSION: planVersion,
      AC_BRIEFING: briefingPath,
    },
    message: task,
    handlers,
  })
  return {
    child,
    end: () => undefined,
    patchDirectory: patch.directory,
    questionDirectory,
  }
}
