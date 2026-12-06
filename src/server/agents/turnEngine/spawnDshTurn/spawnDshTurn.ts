import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { createInterface } from 'node:readline'

import type { ClaudeTurnHandlers } from '../../claudeProcessPool/createClaudeProcessPool'

/**
 * Runs one headless DeepSeek harness turn: the message goes to stdin, and each
 * JSON line of stdout reaches `handlers.line`. One process serves one turn.
 */
export function spawnDshTurn(props: {
  command: string
  patchFile: string
  readOnly?: boolean
  addDirs?: string[]
  sessionId?: string
  cwd: string
  env: NodeJS.ProcessEnv
  message: string
  handlers: ClaudeTurnHandlers
}): { child: ChildProcessWithoutNullStreams } {
  const child = spawn(
    props.command,
    [
      '--profile',
      'headless',
      '--patch',
      props.patchFile,
      '--json',
      '--permission-mode',
      props.readOnly ? 'read-only' : 'workspace-write',
      '--approval-policy',
      'never',
      ...(props.addDirs ?? []).flatMap((directory) => ['--add-dir', directory]),
      ...(props.sessionId ? ['--session-id', props.sessionId] : []),
      '-',
    ],
    { cwd: props.cwd, env: props.env, stdio: 'pipe' },
  )
  createInterface({ input: child.stdout }).on('line', (line) => {
    let parsed: Record<string, any>
    try {
      parsed = JSON.parse(line) as Record<string, any>
    } catch {
      return
    }
    props.handlers.line(parsed)
  })
  child.stderr.on('data', (chunk: Buffer) => props.handlers.stderr(String(chunk)))
  child.on('error', props.handlers.error)
  child.on('close', props.handlers.exit)
  child.stdin.write(`${props.message}\n`)
  child.stdin.end()
  return { child }
}
