import { build } from 'esbuild'

import { desktopBuildOptions } from '../../desktop/desktopBuildOptions/desktopBuildOptions'

/** Builds the desktop host once, so every test launches the current source. */
export default async function globalSetup(): Promise<void> {
  await build({ ...desktopBuildOptions().options, logLevel: 'warning' })
}
