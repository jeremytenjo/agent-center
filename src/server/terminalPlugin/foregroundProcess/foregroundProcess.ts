import { basename } from 'node:path'

export type ProcessEntry = {
  pid: number
  parent: number
  group: number
  foreground: number
  tty: string
  command: string
}

export function parseProcessList(props: { output: string }): {
  processes: ProcessEntry[]
} {
  const processes: ProcessEntry[] = []
  props.output.split('\n').forEach((line) => {
    const match = line.match(/^\s*(\d+)\s+(\d+)\s+(\d+)\s+(-?\d+)\s+(\S+)\s+(.+)$/)
    if (match)
      processes.push({
        pid: Number(match[1]),
        parent: Number(match[2]),
        group: Number(match[3]),
        foreground: Number(match[4]),
        tty: match[5]!,
        command: match[6]!.trim(),
      })
  })
  return { processes }
}

function commandTitle(props: { command: string }): { title: string | null } {
  const parts = props.command.trim().split(/\s+/)
  const name = basename(parts[0] ?? '')
  if (!name || /^(?:-?(?:zsh|bash|fish|sh|dash|login)|screen)$/i.test(name))
    return { title: null }
  if (/^(?:npm|pnpm|yarn|bun)$/i.test(name)) {
    const args = parts.slice(1, parts[1] === 'run' ? 3 : 2)
    return {
      title: [name, ...args.filter((arg) => /^[\w:.-]+$/.test(arg))]
        .join(' ')
        .slice(0, 100),
    }
  }
  return { title: name.slice(0, 100) }
}

export function findForegroundProcess(props: {
  processes: ProcessEntry[]
  pid: number
  screenName?: string
}): { title: string | null } {
  const screen = props.screenName
    ? props.processes.find((process) => {
        const parts = process.command.split(/\s+/)
        return (
          /^screen$/i.test(basename(parts[0] ?? '')) && parts.includes(props.screenName!)
        )
      })
    : undefined
  const root = props.screenName ? screen?.pid : props.pid
  if (!root) return { title: null }
  const depths = new Map<number, number>([[root, 0]])
  let changed = true
  while (changed) {
    changed = false
    props.processes.forEach((process) => {
      const depth = depths.get(process.parent)
      if (depth !== undefined && !depths.has(process.pid)) {
        depths.set(process.pid, depth + 1)
        changed = true
      }
    })
  }
  const shells = props.processes.filter(
    (process) =>
      depths.has(process.pid) &&
      process.tty !== '??' &&
      process.tty !== '?' &&
      process.foreground > 0 &&
      /^(?:-?(?:zsh|bash|fish|sh|dash))$/i.test(
        basename(process.command.split(/\s+/)[0] ?? ''),
      ),
  )
  const shell = shells.sort(
    (left, right) => (depths.get(left.pid) ?? 0) - (depths.get(right.pid) ?? 0),
  )[0]
  if (!shell) return { title: null }
  const candidates = props.processes.filter(
    (process) =>
      depths.has(process.pid) &&
      process.tty === shell.tty &&
      process.group === shell.foreground &&
      process.pid !== shell.pid,
  )
  candidates.sort(
    (left, right) => (depths.get(left.pid) ?? 0) - (depths.get(right.pid) ?? 0),
  )
  const title =
    candidates
      .map((process) => commandTitle({ command: process.command }).title)
      .find(Boolean) ?? null
  return { title }
}
