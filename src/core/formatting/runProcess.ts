import { spawn } from 'node:child_process'

export function run(props: {
  command?: string
  args: string[]
  cwd: string
  input?: string
  timeout?: number
}): Promise<{ stdout: string; stderr: string; code: number | null }> {
  return new Promise((resolve, reject) => {
    const child = spawn(props.command ?? process.execPath, props.args, {
      cwd: props.cwd,
      stdio: 'pipe',
    })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => child.kill(), props.timeout ?? 10000)
    child.stdout.setEncoding('utf8').on('data', (value: string) => {
      stdout += value
      if (stdout.length > 3_000_000) child.kill()
    })
    child.stderr.setEncoding('utf8').on('data', (value: string) => {
      stderr += value
      if (stderr.length > 300_000) child.kill()
    })
    child.on('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      resolve({ stdout, stderr, code })
    })
    child.stdin.on('error', () => {})
    child.stdin.end(props.input ?? '')
  })
}
