import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { antigravityTurn } from '../../../antigravityTurn/antigravityTurn'
import { prepareRuntimeCapabilities } from '../../../agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'
import type { createClaudeProcessPool } from '../../../claudeProcessPool/createClaudeProcessPool'
import type { PerTurnEvent } from '../../../claudeStream/claudeStream'
import type { createRuntimeTurnHandlers } from '../../../turnEngine/runtimeTurnHandlers/runtimeTurnHandlers'
import { spawnDshTurn } from '../../../turnEngine/spawnDshTurn/spawnDshTurn'
import { startClaudeTurn } from '../../../turnEngine/startClaudeTurn/startClaudeTurn'
import { writeDshPatch } from '../../../turnEngine/writeDshPatch/writeDshPatch'
import type { DshEvent } from '../../conversationRunnerTypes'
import type {
  PerTurnArgs,
  PerTurnLaunch,
} from '../preparePerTurnLaunch/preparePerTurnLaunch'

/** The running turn process and the per-turn files it owns. */
export type StartedPerTurnProcess = {
  antigravity?: ReturnType<typeof antigravityTurn>
  child: ChildProcessWithoutNullStreams
  end: () => void
  questionDirectory: string
  turnDirectories: string[]
}

type StartProps = {
  root: string
  args: PerTurnArgs
  launch: PerTurnLaunch
  claudePool: ReturnType<typeof createClaudeProcessPool>['pool']
  handlers: ReturnType<typeof createRuntimeTurnHandlers>['handlers']
  onEvent: (event: DshEvent | PerTurnEvent) => void
}

async function startAntigravity(props: StartProps): Promise<StartedPerTurnProcess> {
  const { args, launch } = props
  const questionDirectory = await mkdtemp(join(tmpdir(), 'ac-antigravity-questions-'))
  try {
    const capabilities = await prepareRuntimeCapabilities({
      runtime: launch.runtime,
      browserAgentId: launch.browserAgentId,
      additionalServers: launch.additionalServers,
    })
    const antigravity = antigravityTurn({
      command: args.connection.command,
      cwd: launch.runtimeRoot,
      addDirs: [
        questionDirectory,
        ...(args.attachmentDirectory ? [args.attachmentDirectory] : []),
      ],
      env: { ...launch.stableEnv, AC_QUESTION_DIR: questionDirectory },
      model: args.model.model,
      effort: args.conversation.effort,
      sessionId: launch.sessionId,
      systemPrompt: [launch.prompt, ...capabilities.launch.promptAddenda]
        .filter(Boolean)
        .join('\n\n'),
      message: args.message,
      mcpServers: capabilities.launch.mcpServers,
      onEvent: props.onEvent,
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
    await rm(questionDirectory, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}

async function startClaude(props: StartProps): Promise<StartedPerTurnProcess> {
  const { args, launch } = props
  const { browserAgentId, additionalServers, prompt, runtimeRoot, stableEnv } = launch
  const turn = await startClaudeTurn({
    pool: props.claudePool,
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
    ...(launch.sessionId ? { sessionId: launch.sessionId } : {}),
    command: args.connection.command,
    claudeOptions: { model: args.model.model, effort: args.conversation.effort },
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
    handlers: props.handlers,
  })
  return { ...turn, turnDirectories: [] }
}

async function startDsh(props: StartProps): Promise<StartedPerTurnProcess> {
  const { args, launch } = props
  const promptDirectory = await mkdtemp(join(tmpdir(), 'ac-conversation-prompt-'))
  const questionDirectory = await mkdtemp(join(tmpdir(), 'ac-conversation-questions-'))
  const promptFile = join(promptDirectory, 'prompt.md')
  await writeFile(promptFile, launch.prompt, { mode: 0o600 })
  const patch = await writeDshPatch({
    root: props.root,
    model: args.model,
    effort: args.conversation.effort,
    browserAgentId: launch.browserAgentId,
    additionalServers: launch.additionalServers,
    plugin: 'agent-context',
    directoryPrefix: 'ac-conversation-dsh-',
  })
  const { child } = spawnDshTurn({
    command: args.connection.command,
    patchFile: patch.file,
    ...(launch.sessionId ? { sessionId: launch.sessionId } : {}),
    cwd: launch.runtimeRoot,
    env: {
      ...launch.stableEnv,
      AC_QUESTION_DIR: questionDirectory,
      AC_AGENT_PROMPT_FILE: promptFile,
    },
    message: args.message,
    handlers: props.handlers,
  })
  return {
    child,
    end: () => undefined,
    questionDirectory,
    turnDirectories: [patch.directory, promptDirectory, questionDirectory],
  }
}

/** Start the turn's process for its runtime: Antigravity, Claude Code or the DeepSeek harness. */
export function startPerTurnProcess(props: StartProps): Promise<StartedPerTurnProcess> {
  if (props.launch.runtime === 'antigravity') return startAntigravity(props)
  if (props.launch.runtime === 'claude') return startClaude(props)
  return startDsh(props)
}
