import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

// A shell launched by Agent Center inherits desktop storage paths. Give the
// test process its own profile and let explicit desktop fixtures set their roots.
const directory = mkdtempSync(join(tmpdir(), 'agent-center-test-runtime-'))
// It also inherits the agent session (repository root, host URL, desktop and
// supervisor flags), which would point fixtures at the real checkout and host.
for (const name of Object.keys(process.env)) {
  if (name.startsWith('AC_') || name.startsWith('AGENT_CENTER_')) delete process.env[name]
}
// Marks this process and its children as tests. The database layer then refuses
// the installation's own database even if a later step drops the paths below.
process.env.AGENT_CENTER_TEST = '1'
process.env.AGENT_CENTER_USER_DATA = join(directory, 'user-data')
process.env.AGENT_CENTER_CODEX_ACCOUNTS = join(directory, 'codex-accounts')
process.env.AGENT_CENTER_CLAUDE_ACCOUNTS = join(directory, 'claude-accounts')
process.env.AGENT_CENTER_ACTIVITY_SPOOL = join(directory, 'activity-spool.sqlite')
// Tests never open the installation's SQLite database.
process.env.AGENT_CENTER_DATABASE_PATH = join(
  directory,
  'database',
  'agent-center.sqlite',
)
process.on('exit', () =>
  rmSync(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }),
)

// Tests must not depend on this machine's Codex sign-in. A fake app-server keeps
// incidental Codex clients signed in and responsive unless a test supplies its own.
const fakeCodex = join(directory, 'fake-codex')
writeFileSync(
  fakeCodex,
  `#!/usr/bin/env node
const args = process.argv.slice(2)
if (args[0] === 'login' && args[1] === 'status') {
  console.log('Logged in')
  process.exit(0)
}
const readline = require('node:readline')
let history = { id: 'setup-test-thread', turns: [] }
readline.createInterface({ input: process.stdin }).on('line', (line) => {
  let message
  try {
    message = JSON.parse(line)
  } catch {
    return
  }
  if (!message.id) return
  const reply = (result) => console.log(JSON.stringify({ id: message.id, result }))
  if (message.method === 'initialize') reply({})
  else if (message.method === 'account/read') reply({ account: { type: 'test' }, requiresOpenaiAuth: false })
  else if (message.method === 'thread/start' || message.method === 'thread/resume') reply({ thread: history })
  else if (message.method === 'thread/read') reply({ thread: history })
  else if (message.method === 'turn/start') {
    history.turns.push({ items: [{ id: 'u', type: 'userMessage', content: message.params.input }] })
    reply({ turn: { id: 'turn-1' } })
    console.log(JSON.stringify({ method: 'item/agentMessage/delta', params: { delta: 'Working' } }))
    setTimeout(() => {
      history.turns[0].items.push({ id: 'a', type: 'agentMessage', text: 'Test reply' })
      console.log(JSON.stringify({ method: 'turn/completed', params: { turn: { status: 'completed' } } }))
    }, 30)
  } else reply({})
})
`,
)
chmodSync(fakeCodex, 0o755)
process.env.AC_CODEX_COMMAND = fakeCodex
