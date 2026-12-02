import { homedir } from 'node:os'
import path from 'node:path'

/**
 * Agent Center's user data folder, as Electron's `app.getPath('userData')`
 * reports it for this app. `AGENT_CENTER_USER_DATA` isolates a profile (Electron
 * Preview, tests) and is inherited by the project servers the desktop spawns,
 * so the desktop, its servers, and the CLI all agree without Electron running.
 */
export function resolveUserDataDirectory(props: {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  home?: string
}): { userDataDirectory: string } {
  const env = props.env ?? process.env
  const configured = env.AGENT_CENTER_USER_DATA?.trim()
  if (configured) return { userDataDirectory: configured }
  const home = props.home ?? homedir()
  const name = 'agent-center'
  const platform = props.platform ?? process.platform
  if (platform === 'darwin')
    return { userDataDirectory: path.join(home, 'Library', 'Application Support', name) }
  if (platform === 'win32')
    return {
      userDataDirectory: path.join(
        env.APPDATA ?? path.join(home, 'AppData', 'Roaming'),
        name,
      ),
    }
  return {
    userDataDirectory: path.join(env.XDG_CONFIG_HOME ?? path.join(home, '.config'), name),
  }
}
