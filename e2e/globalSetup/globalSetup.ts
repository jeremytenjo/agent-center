import { mkdtemp, rm, statfs } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build } from 'esbuild'
import { build as viteBuild } from 'vite'

import { desktopBuildOptions } from '../../desktop/desktopBuildOptions/desktopBuildOptions'

/**
 * Builds the desktop host once, so every test launches the current source,
 * and the Project Wheel overlay page the host loads from a file.
 */
export default async function globalSetup(): Promise<() => Promise<void>> {
  await Promise.all(
    [...new Set([tmpdir(), process.cwd()])].map(async (directory) => {
      const { bsize, bavail } = await statfs(directory)
      const available = bsize * bavail
      if (available < 2 * 1024 ** 3)
        throw new Error(
          `Desktop verification needs 2 GiB free on ${directory}; ${(available / 1024 ** 3).toFixed(2)} GiB is available. Free space or select an alternate TMPDIR.`,
        )
    }),
  )
  await Promise.all([
    build({ ...desktopBuildOptions().options, logLevel: 'warning' }),
    viteBuild({ mode: 'project-wheel', logLevel: 'warn' }),
  ])
  // Specs call core helpers (createAgentConversation, ...) in the worker itself,
  // which inherits these. Without them a worker writes the person's real account
  // stores: one Codex account per temporary project, each checked on every list.
  const runtime = await mkdtemp(join(tmpdir(), 'agent-center-e2e-runtime-'))
  process.env.AGENT_CENTER_TEST = '1'
  process.env.AGENT_CENTER_USER_DATA = join(runtime, 'user-data')
  process.env.AGENT_CENTER_CODEX_ACCOUNTS = join(runtime, 'codex-accounts')
  process.env.AGENT_CENTER_CLAUDE_ACCOUNTS = join(runtime, 'claude-accounts')
  process.env.AGENT_CENTER_ACTIVITY_SPOOL = join(runtime, 'activity-spool.sqlite')
  process.env.AGENT_CENTER_DATABASE_PATH = join(
    runtime,
    'database',
    'agent-center.sqlite',
  )
  return async () => {
    await rm(runtime, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
}
