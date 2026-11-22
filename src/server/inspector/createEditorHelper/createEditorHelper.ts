import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const helper = `#!/usr/bin/env node
const http = require('node:http')

const args = process.argv.slice(2)
const target = args[args.length - 1] || ''
const match = /^(.*):(\\d+):(\\d+)$/.exec(target)
const file = match ? match[1] : target
const line = match ? Number(match[2]) : undefined
const column = match ? Number(match[3]) : undefined
const base = process.env.AGENT_CENTER_INSPECTOR_URL

if (!base || !file) process.exit(0)

const body = JSON.stringify({ file, line, column })
const request = http.request(
  new URL('/api/inspector/open', base),
  {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Content-Length': Buffer.byteLength(body),
    },
  },
  (response) => response.resume(),
)
request.on('error', () => {})
request.end(body)
`

/**
 * Code Inspector launches an editor with the inspected file. Point that editor
 * at this helper so the file opens in Agent Center instead of an IDE.
 */
export function createEditorHelper(): { path: string } {
  const directory = join(tmpdir(), 'agent-center', 'inspector')
  const path = join(directory, 'open-in-agent-center.cjs')
  mkdirSync(directory, { recursive: true })
  writeFileSync(path, helper)
  if (process.platform !== 'win32') chmodSync(path, 0o755)
  return { path }
}
