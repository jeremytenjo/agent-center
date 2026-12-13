import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import {
  createDatabaseUpdateAgentLauncher,
  databaseUpdateKickoff,
} from '../desktop/databaseUpdateAgent/databaseUpdateAgent'
import { findAgentCenterRepository } from '../src/core/repositories/selfProject/selfProject'
import { DATABASE_UPDATE_AGENT_TYPE_ID } from '../src/schemas/agentType.schema'

const repositoryRoot = join(import.meta.dirname, '..')

/** A project server that records the requests the launcher sends. */
function fakeServer() {
  const requests: { url: string; method: string; body: unknown }[] = []
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    const body = init?.body ? JSON.parse(String(init.body)) : undefined
    requests.push({ url, method: init?.method ?? 'GET', body })
    if (url.endsWith('/api/database/health'))
      return Response.json(
        {
          error: {
            message:
              'The database has "writing-profiles" at version 4, but this Agent Center only knows version 3.',
          },
        },
        { status: 500 },
      )
    if (url.endsWith('/api/agent-conversations'))
      return Response.json({ conversation: { id: 'conversation-1' } }, { status: 201 })
    return Response.json({ delivered: true })
  }) as typeof fetch
  return { requests, fetch: fetchImpl }
}

test('the banner starts a Database Update Agent conversation in the Agent Center repository', async () => {
  const { repo } = await findAgentCenterRepository({ hostHome: repositoryRoot })
  assert.ok(repo, 'the tests run inside an Agent Center checkout')
  const server = fakeServer()
  const opened: string[] = []
  const notified: string[] = []
  const launcher = createDatabaseUpdateAgentLauncher({
    build: 'everyday',
    home: repositoryRoot,
    openProject: async (directory) => {
      opened.push(directory)
      return 'http://127.0.0.1:4100'
    },
    notify: (directory) => notified.push(directory),
    fetch: server.fetch,
  })

  assert.deepEqual(await launcher.start(), { conversationId: 'conversation-1' })
  assert.deepEqual(opened, [repo])
  assert.deepEqual(notified, [repo])
  const [, create, message] = server.requests
  assert.equal(create.url, 'http://127.0.0.1:4100/api/agent-conversations')
  assert.deepEqual(create.body, {
    typeId: DATABASE_UPDATE_AGENT_TYPE_ID,
    title: 'Database update',
  })
  assert.equal(
    message.url,
    'http://127.0.0.1:4100/api/agent-conversations/conversation-1/messages',
  )
  const kickoff = (message.body as { message: string }).message
  assert.match(kickoff, /"writing-profiles" at version 4/)
  assert.match(kickoff, /npm run promote/)
  // The project window takes the conversation once.
  assert.equal(launcher.takePending(repo), 'conversation-1')
  assert.equal(launcher.takePending(repo), null)
})

test('the launcher refuses when the host does not run from an Agent Center checkout', async () => {
  const outside = await mkdtemp(join(tmpdir(), 'ac-database-agent-'))
  try {
    const launcher = createDatabaseUpdateAgentLauncher({
      build: 'everyday',
      home: outside,
      openProject: async () => assert.fail('no project should open'),
      notify: () => undefined,
      fetch: fakeServer().fetch,
    })
    await assert.rejects(launcher.start(), /repository was not found/)
  } finally {
    await rm(outside, { recursive: true, force: true })
  }
})

test('the kickoff tells Agent Center Preview to get the checkout, not to promote', () => {
  const dev = databaseUpdateKickoff({ build: 'dev', problem: undefined })
  assert.match(dev, /Agent Center Preview/)
  assert.doesNotMatch(dev, /promote/)
  const everyday = databaseUpdateKickoff({ build: 'everyday', problem: 'v4 is newer.' })
  assert.match(everyday, /Agent Center reports: v4 is newer\./)
  assert.match(everyday, /ask me before merging/)
})
