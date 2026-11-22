import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, realpathSync } from 'node:fs'
import { userInfo } from 'node:os'

const executable = '/usr/bin/screen'
export function screenAvailable(): { available: boolean } {
  return { available: process.platform !== 'win32' && existsSync(executable) }
}
export function terminalScreenName(props: { root: string; id: string }): {
  name: string
} {
  return {
    name: `agent-center-${createHash('sha256').update(realpathSync(props.root)).digest('hex').slice(0, 16)}-${props.id}`,
  }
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
export function openScreen(props: { root: string; name: string; resumeOnly: boolean }): {
  attached: boolean
  executable: string
  args: string[]
} {
  const attached = screenExists({ name: props.name }).exists
  if (!attached) {
    if (props.resumeOnly)
      throw new Error('The previous terminal session is no longer running.')
    const configuredShell = process.env.SHELL
    const shell =
      configuredShell && configuredShell !== '/bin/sh'
        ? configuredShell
        : userInfo().shell || configuredShell || '/bin/sh'
    const result = spawnSync(executable, ['-U', '-dmS', props.name, shell, '-l'], {
      cwd: props.root,
      env: process.env,
      encoding: 'utf8',
      timeout: 5000,
    })
    if (result.error || result.status !== 0)
      throw new Error(
        `Unable to start persistent terminal: ${result.error?.message ?? result.stderr.trim()}`,
      )
  }
  if (attached) {
    // Sessions created by older versions may have started in screen's legacy encoding.
    spawnSync(executable, ['-S', props.name, '-p', '0', '-X', 'utf8', 'on'], {
      timeout: 5000,
    })
  }
  return { attached, executable, args: ['-U', '-x', props.name] }
}
export function closeScreen(props: { name: string }): { closed: boolean } {
  const result = spawnSync(executable, ['-S', props.name, '-X', 'quit'], {
    encoding: 'utf8',
    timeout: 5000,
  })
  return { closed: result.status === 0 }
}
