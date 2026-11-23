import { spawn } from 'node:child_process'

/**
 * Resolve which project-relative paths Git ignores. Paths are sent with
 * NUL separators so names with spaces or newlines stay intact.
 */
export function readIgnoredPaths(props: {
  root: string
  paths: string[]
}): Promise<{ ignored: Set<string> }> {
  if (props.paths.length === 0) return Promise.resolve({ ignored: new Set<string>() })
  return new Promise((resolve) => {
    const child = spawn('git', ['check-ignore', '--stdin', '-z'], {
      cwd: props.root,
      env: process.env,
      stdio: ['pipe', 'pipe', 'ignore'],
    })
    const chunks: Buffer[] = []
    let settled = false
    const finish = (ignored: Set<string>): void => {
      if (settled) return
      settled = true
      resolve({ ignored })
    }
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))
    child.on('error', () => finish(new Set<string>()))
    child.on('close', () =>
      finish(new Set(Buffer.concat(chunks).toString('utf8').split('\0').filter(Boolean))),
    )
    child.stdin.on('error', () => undefined)
    child.stdin.end(props.paths.join('\0') + '\0')
  })
}
