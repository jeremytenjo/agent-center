import { app, powerMonitor } from 'electron'
import { createQuitPolicy } from './createQuitPolicy'

const policy = createQuitPolicy({ platform: process.platform, env: process.env })

/** Whether the quit in progress exits, or only closes the windows. */
export const quitExits = policy.exits

/** Quits for real: the menu bar's Quit and SIGTERM. */
export function quitForReal(): void {
  policy.allow()
  app.quit()
}

/** Never blocks a shutdown, restart or logout. Call once the app is ready. */
export function allowQuitOnShutdown(): void {
  powerMonitor.on('shutdown', policy.allow)
}
