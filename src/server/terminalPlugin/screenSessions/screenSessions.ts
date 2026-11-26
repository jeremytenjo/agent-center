import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import { tmpdir, userInfo } from 'node:os'
import { join } from 'node:path'

const executable = '/usr/bin/screen'
const configVersion = 2
const configDirectory = join(tmpdir(), `agent-center-${userInfo().uid}`)
const configFile = join(configDirectory, `screen-${configVersion}.rc`)
/*
 * GNU screen switches the client to the alternate screen by default, which
 * leaves xterm with no scrollback. Canceling screen's terminfo enter/exit
 * sequences keeps it in the normal buffer so the terminal tab can scroll.
 */
const configText = [
  'altscreen off',
  'termcapinfo xterm* ti@:te@',
  'termcapinfo xterm-256color ti@:te@',
  'termcapinfo screen* ti@:te@',
  '',
].join('\n')

export function screenAvailable(): { available: boolean } {
  return { available: process.platform !== 'win32' && existsSync(executable) }
}
export function terminalScreenHash(props: { root: string }): { hash: string } {
  return {
    hash: createHash('sha256')
      .update(realpathSync(props.root))
      .digest('hex')
      .slice(0, 16),
  }
}
/**
 * Reads the session id back out of a screen name this version created. Screen
 * names hashed the workspace path, so the caller still has to match the hash to
 * a workspace root it owns.
 */
export function parseTerminalScreenName(props: { name: string }): {
  hash: string
  sessionId: string
} | null {
  const match = props.name.match(/^agent-center-v\d+-([0-9a-f]{16})-(.+)$/)
  return match ? { hash: match[1]!, sessionId: match[2]! } : null
}
export type ScreenSession = { pid: number; name: string; state: string }
/** Lines screen prints for `-ls`: `<pid>.<name>\t(<state>)`. */
export function parseScreenList(props: { output: string }): {
  screens: ScreenSession[]
} {
  const screens: ScreenSession[] = []
  props.output.split('\n').forEach((line) => {
    const match = line.match(/^\s*(\d+)\.(\S+)\s+\((.*)\)\s*$/)
    if (!match) return
    screens.push({ pid: Number(match[1]), name: match[2]!, state: match[3]!.trim() })
  })
  return { screens }
}
export function listScreenSessions(): { screens: ScreenSession[] } {
  if (!screenAvailable().available) return { screens: [] }
  const result = spawnSync(executable, ['-ls'], { encoding: 'utf8', timeout: 5000 })
  return parseScreenList({
    output: `${result.stdout ?? ''}\n${result.stderr ?? ''}`,
  })
}
function screenConfig(): { path: string } {
  mkdirSync(configDirectory, { recursive: true })
  writeFileSync(configFile, configText)
  return { path: configFile }
}
function screenName(props: { root: string; id: string; version?: number }): {
  name: string
} {
  const hash = terminalScreenHash({ root: props.root }).hash
  const prefix = props.version ? `agent-center-v${props.version}` : 'agent-center'
  return { name: `${prefix}-${hash}-${props.id}` }
}
export function terminalScreenName(props: { root: string; id: string }): {
  name: string
} {
  return screenName({ ...props, version: configVersion })
}
function screenSession(props: { name: string }): {
  exists: boolean
  pid: number | null
} {
  const result = spawnSync(executable, ['-ls', props.name], {
    encoding: 'utf8',
    timeout: 5000,
  })
  const line = (result.stdout ?? '')
    .split('\n')
    .map((value) => value.trim())
    .find(
      (value) =>
        /^\d+\./.test(value) &&
        value.split('\t')[0]?.replace(/^\d+\./, '') === props.name,
    )
  if (!line) return { exists: false, pid: null }
  return { exists: true, pid: Number(line.split('.')[0]) || null }
}
export function screenExists(props: { name: string }): { exists: boolean } {
  return { exists: screenSession({ name: props.name }).exists }
}
export function openScreen(props: {
  root: string
  name: string
  resumeOnly: boolean
  env?: NodeJS.ProcessEnv
}): {
  attached: boolean
  executable: string
  args: string[]
} {
  const attached = screenExists({ name: props.name }).exists
  const config = screenConfig()
  if (attached) {
    // Sessions created by older versions may have started in screen's legacy encoding.
    spawnSync(executable, ['-S', props.name, '-p', '0', '-X', 'utf8', 'on'], {
      timeout: 5000,
    })
    /*
     * `-d -r` detaches every other display before attaching. With `-x` each
     * reconnect added a display, and clients left behind by a server that
     * died never went away; screen kept drawing to their unread terminals
     * until the session stopped updating. One server process shares one
     * client per session across its sockets, so a single display is enough.
     */
    return {
      attached,
      executable,
      args: ['-c', config.path, '-U', '-d', '-r', props.name],
    }
  }
  if (props.resumeOnly)
    throw new Error('The previous terminal session is no longer running.')
  // Sessions created before the scrollback fix cannot be reused because
  // screen holds the alternate screen for its whole lifetime.
  const legacyName = props.name.replace(/^agent-center-v\d+-/, 'agent-center-')
  if (legacyName !== props.name)
    spawnSync(executable, ['-S', legacyName, '-X', 'quit'], { timeout: 5000 })
  const configuredShell = process.env.SHELL
  const shell =
    configuredShell && configuredShell !== '/bin/sh'
      ? configuredShell
      : userInfo().shell || configuredShell || '/bin/sh'
  /*
   * Create the session attached, inside the caller's pty. A detached
   * `screen -dm` session always starts at 80x24 whatever the terminal size, so
   * the shell drew its first prompt in a 24-row window and screen added the
   * panel's extra rows above it on attach, leaving the prompt halfway down.
   * Started inside the pty, the session takes the panel's size from the start,
   * and screen's autodetach keeps it alive when the client goes away.
   */
  return {
    attached,
    executable,
    args: ['-c', config.path, '-U', '-S', props.name, shell, '-l'],
  }
}
export function closeScreen(props: { name: string }): { closed: boolean } {
  const result = spawnSync(executable, ['-S', props.name, '-X', 'quit'], {
    encoding: 'utf8',
    timeout: 5000,
  })
  /*
   * Screen 4.00 keeps a quit session listed for seconds. A terminal tab must
   * not reattach to it, so end the screen server itself when it is still there.
   */
  const session = screenSession({ name: props.name })
  if (session.pid) {
    try {
      process.kill(session.pid, 'SIGTERM')
    } catch {
      /* Already exited. */
    }
  }
  return { closed: result.status === 0 }
}
