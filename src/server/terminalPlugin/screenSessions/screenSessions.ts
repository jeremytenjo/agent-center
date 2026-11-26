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
function screenConfig(): { path: string } {
  mkdirSync(configDirectory, { recursive: true })
  writeFileSync(configFile, configText)
  return { path: configFile }
}
function screenName(props: { root: string; id: string; version?: number }): {
  name: string
} {
  const hash = createHash('sha256').update(realpathSync(props.root)).digest('hex')
  const prefix = props.version ? `agent-center-v${props.version}` : 'agent-center'
  return { name: `${prefix}-${hash.slice(0, 16)}-${props.id}` }
}
export function terminalScreenName(props: { root: string; id: string }): {
  name: string
} {
  return screenName({ ...props, version: configVersion })
}
export function screenExists(props: { name: string }): { exists: boolean } {
  const result = spawnSync(executable, ['-ls', props.name], {
    encoding: 'utf8',
    timeout: 5000,
  })
  return {
    exists:
      result.stdout?.split('\n').some(
        (line) =>
          /^\d+\./.test(line.trim()) &&
          line
            .trim()
            .split('\t')[0]
            ?.replace(/^\d+\./, '') === props.name,
      ) ?? false,
  }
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
  return { closed: result.status === 0 }
}
