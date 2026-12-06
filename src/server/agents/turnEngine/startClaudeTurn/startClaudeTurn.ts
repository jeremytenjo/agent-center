import { createHash } from 'node:crypto'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'

import type {
  ClaudeTurnHandlers,
  createClaudeProcessPool,
} from '../../claudeProcessPool/createClaudeProcessPool'
import { claudeTurnArgs } from '../../claudeStream/claudeStream'
import { prepareRuntimeCapabilities } from '../../agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'

type ClaudePool = ReturnType<typeof createClaudeProcessPool>['pool']

/**
 * Sends one turn to a warm Claude Code process, starting it when none fits.
 * The process is reused while `signature` (everything it was launched with)
 * and the session stay the same, so nothing in the signature may change per
 * turn. Each turn starts with an empty `questions/` directory.
 */
export async function startClaudeTurn(props: {
  pool: ClaudePool
  key: string
  /** Everything the process was launched with; hashed to decide reuse. */
  signature: unknown
  sessionId?: string
  command: string
  claudeOptions: Omit<
    Parameters<typeof claudeTurnArgs>[0],
    'systemPromptFile' | 'streamInput' | 'mcpConfigFile' | 'sessionId'
  >
  systemPrompt: string
  /** File the system prompt is written to inside the process directory. */
  systemPromptFileName: string
  capabilities: Omit<
    Parameters<typeof prepareRuntimeCapabilities>[0],
    'runtime' | 'tempDirectory'
  >
  cwd: string
  env: (paths: { directory: string; systemPromptFile: string }) => NodeJS.ProcessEnv
  /** Refreshes per-turn files the process reads, after the questions reset. */
  beforeSend?: (paths: { directory: string }) => Promise<void>
  message: string
  handlers: ClaudeTurnHandlers
}): Promise<{
  child: ChildProcessWithoutNullStreams
  end: () => void
  questionDirectory: string
}> {
  const turn = await props.pool.turn({
    key: props.key,
    signature: createHash('sha256').update(JSON.stringify(props.signature)).digest('hex'),
    ...(props.sessionId ? { sessionId: props.sessionId } : {}),
    launch: async ({ directory }) => {
      const systemPromptFile = join(directory, props.systemPromptFileName)
      await writeFile(systemPromptFile, props.systemPrompt, { mode: 0o600 })
      const { launch } = await prepareRuntimeCapabilities({
        ...props.capabilities,
        runtime: 'claude',
        tempDirectory: directory,
      })
      return {
        command: props.command,
        args: claudeTurnArgs({
          ...props.claudeOptions,
          systemPromptFile,
          streamInput: true,
          ...(launch.mcpConfigFile ? { mcpConfigFile: launch.mcpConfigFile } : {}),
          ...(props.sessionId ? { sessionId: props.sessionId } : {}),
        }),
        cwd: props.cwd,
        env: props.env({ directory, systemPromptFile }),
      }
    },
    beforeSend: async ({ directory }) => {
      // Each turn starts with no pending questions, as a fresh directory would.
      await rm(join(directory, 'questions'), { recursive: true, force: true })
      await mkdir(join(directory, 'questions'), { recursive: true })
      await props.beforeSend?.({ directory })
    },
    message: props.message,
    handlers: props.handlers,
  })
  return {
    child: turn.child,
    end: turn.end,
    questionDirectory: join(turn.directory, 'questions'),
  }
}
