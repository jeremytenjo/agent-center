import { statfs } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { build } from 'esbuild'
import { build as viteBuild } from 'vite'

import { desktopBuildOptions } from '../../desktop/desktopBuildOptions/desktopBuildOptions'

/**
 * Builds the desktop host once, so every test launches the current source,
 * and the Project Wheel overlay page the host loads from a file.
 */
export default async function globalSetup(): Promise<void> {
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
}
