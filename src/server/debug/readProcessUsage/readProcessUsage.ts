import { execFile } from 'node:child_process'

type ProcessUsage = {
  pid: number
  parent: number
  cpu: number
  memory: number
  elapsed: string
}

/** Only resource counters are sampled. Process arguments and environment are never collected. */
export function readProcessUsage(): Promise<{ processes: Map<number, ProcessUsage> }> {
  if (process.platform === 'win32') return Promise.resolve({ processes: new Map() })
  return new Promise((resolve) => {
    execFile(
      'ps',
      ['-axo', 'pid=,ppid=,%cpu=,rss=,etime='],
      { timeout: 2000, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        const processes = new Map<number, ProcessUsage>()
        if (!error)
          stdout.split('\n').forEach((line) => {
            const [pid, parent, cpu, memory, elapsed] = line.trim().split(/\s+/)
            if (!pid || !parent || !cpu || !memory || !elapsed) return
            const row = {
              pid: Number(pid),
              parent: Number(parent),
              cpu: Number(cpu),
              memory: Number(memory) * 1024,
              elapsed,
            }
            if (
              Number.isInteger(row.pid) &&
              Number.isFinite(row.cpu) &&
              Number.isFinite(row.memory)
            )
              processes.set(row.pid, row)
          })
        resolve({ processes })
      },
    )
  })
}

/** Includes descendants of a terminal session's owned PID, rather than just the shell. */
export function processTreeUsage(props: {
  pid: number
  processes: Map<number, ProcessUsage>
}): { cpu: number; memory: number } | null {
  if (!props.processes.has(props.pid)) return null
  const children = new Map<number, ProcessUsage[]>()
  props.processes.forEach((process) => {
    const group = children.get(process.parent) ?? []
    group.push(process)
    children.set(process.parent, group)
  })
  const visited = new Set<number>()
  const total = { cpu: 0, memory: 0 }
  const visit = (pid: number): void => {
    if (visited.has(pid)) return
    visited.add(pid)
    const process = props.processes.get(pid)
    if (!process) return
    total.cpu += process.cpu
    total.memory += process.memory
    children.get(pid)?.forEach((child) => visit(child.pid))
  }
  visit(props.pid)
  return total
}
