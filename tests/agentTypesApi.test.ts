import { projectDataDirectory } from '../src/core/storage/projectDataDirectory/projectDataDirectory'
import assert from 'node:assert/strict'
import { chmod, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { createServer } from 'vite'

import { appendAgentConversationMessages } from '../src/core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import { importProviderModel } from '../src/core/agents/agentModelSettings/agentModelSettings'
import { agentCenterApiPlugin } from '../src/server/agentCenterApi'
import {
  configCreatedMessage,
  setupIntroMessage,
  startProjectSetupChat,
} from '../src/modules/projectSetup/lib/projectSetup/projectSetup'
import { setApiBase } from '../src/utils/api/api/api'
import { createTempRepository } from './helpers/fixtures'

process.env.DEEPSEEK_API_KEY ??= 'test-key'

const fakeDsh = `#!/usr/bin/env node
const fs = require('node:fs')
let input = ''
process.stdin.setEncoding('utf8')
process.stdin.on('data', (chunk) => { input += chunk })
process.stdin.on('end', () => {
  if (process.env.FAKE_DSH_RECORD) fs.writeFileSync(process.env.FAKE_DSH_RECORD, input)
  console.log(JSON.stringify({ type: 'session', sessionId: 'fake-dsh-session' }))
  console.log(JSON.stringify({ type: 'status', phase: 'turn_start', turn: 1 }))
  console.log(JSON.stringify({ type: 'status', phase: 'step_start', turn: 1, step: 1 }))
  if (process.env.FAKE_DSH_HANG === '1') {
    setInterval(() => {}, 1000)
    return
  }
  setTimeout(() => {
    console.log(JSON.stringify({ type: 'final', sessionId: 'fake-dsh-session', reason: { kind: 'completed' }, text: 'API agent reply.' }))
  }, 30)
})
`

const writeFakeDsh = async (root: string): Promise<string> => {
  const path = join(root, 'fake-dsh')
  await writeFile(path, fakeDsh, 'utf8')
  await chmod(path, 0o755)
  return path
}

type ApiResult = { status: number; body: any }

const getJson = async (url: string): Promise<ApiResult> => {
  const response = await fetch(url)
  return { status: response.status, body: await response.json() }
}

const postJson = async (url: string, body: unknown): Promise<ApiResult> => {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: response.status, body: await response.json() }
}

const requestJson = async (
  url: string,
  method: string,
  body?: unknown,
): Promise<ApiResult> => {
  const response = await fetch(url, {
    method,
    ...(body !== undefined
      ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }
      : {}),
  })
  return { status: response.status, body: await response.json() }
}

const waitFor = async (props: {
  check: () => Promise<boolean>
  label: string
}): Promise<void> => {
  const deadline = Date.now() + 8000
  while (Date.now() < deadline) {
    if (await props.check()) return
    await new Promise((resolve) => setTimeout(resolve, 40))
  }
  throw new Error(`Timed out waiting for ${props.label}.`)
}

const withServer = async (props: {
  root: string
  run: (base: string) => Promise<void>
}): Promise<void> => {
  const server = await createServer({
    configFile: false,
    root: props.root,
    plugins: [agentCenterApiPlugin({ root: props.root })],
    server: { host: '127.0.0.1', port: 0 },
  })
  await server.listen()
  const address = server.httpServer?.address()
  if (!address || typeof address === 'string')
    throw new Error('The API server did not bind a port.')
  try {
    await props.run(`http://127.0.0.1:${address.port}`)
  } finally {
    await server.close()
  }
}

const typeBody = (overrides: Record<string, unknown> = {}) => ({
  name: 'Release notes',
  description: 'Writes release notes from commits.',
  systemPrompt: 'You write concise release notes.',
  defaultModelId: 'deepseek-flash',
  defaultEffort: 'low',
  ...overrides,
})

const conversationDirectory = (root: string): string =>
  join(projectDataDirectory({ root: root }), 'conversations')

test('agent type endpoints create, validate, update, archive, and delete locally', async () => {
  const fixture = await createTempRepository()
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        const initial = await getJson(`${base}/api/agent-types`)
        assert.equal(initial.status, 200)
        assert.deepEqual(
          initial.body.types.map((type: { id: string }) => type.id),
          [
            'feature-agent',
            'setup-assistant',
            'task',
            'content-agent',
            'manager',
            'database-update-agent',
            'custom-agent-creator',
            'personal-assistant',
            'scheduled',
          ],
        )

        const invalid = await postJson(
          `${base}/api/agent-types`,
          typeBody({ name: '  ' }),
        )
        assert.equal(invalid.status, 400)
        assert.match(invalid.body.error.message, /name/i)

        const created = await postJson(`${base}/api/agent-types`, typeBody())
        assert.equal(created.status, 201)
        assert.equal(created.body.type.id, 'release-notes')
        assert.equal(created.body.type.builtIn, false)

        const listed = await getJson(`${base}/api/agent-types`)
        assert.equal(
          listed.body.types.some((type: { id: string }) => type.id === 'release-notes'),
          true,
        )

        const updated = await requestJson(
          `${base}/api/agent-types/release-notes`,
          'PATCH',
          {
            systemPrompt: 'Write grouped release notes.',
          },
        )
        assert.equal(updated.status, 200)
        assert.equal(updated.body.type.systemPrompt, 'Write grouped release notes.')

        const archived = await postJson(`${base}/api/agent-types/release-notes/archive`, {
          archived: true,
        })
        assert.equal(archived.status, 200)
        assert.ok(archived.body.type.archivedAt)
        const active = await getJson(`${base}/api/agent-types`)
        assert.equal(
          active.body.types.some((type: { id: string }) => type.id === 'release-notes'),
          false,
        )
        // Archiving a project type removes its file, so it is not listed at all.
        const all = await getJson(`${base}/api/agent-types?includeArchived=1`)
        assert.equal(
          all.body.types.some((type: { id: string }) => type.id === 'release-notes'),
          false,
        )

        assert.equal((await postJson(`${base}/api/agent-types`, typeBody())).status, 201)
        const deleted = await requestJson(
          `${base}/api/agent-types/release-notes`,
          'DELETE',
        )
        assert.equal(deleted.status, 200)
        assert.equal(
          deleted.body.types.some((type: { id: string }) => type.id === 'release-notes'),
          false,
        )

        const builtInDelete = await requestJson(
          `${base}/api/agent-types/feature-agent`,
          'DELETE',
        )
        assert.equal(builtInDelete.status, 400)
        assert.match(builtInDelete.body.error.message, /cannot be deleted/i)
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('conversation inbox actions read, pin, and settle through the API', async () => {
  const fixture = await createTempRepository()
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        const type = await postJson(`${base}/api/agent-types`, typeBody())
        assert.equal(type.status, 201)
        const created = await postJson(`${base}/api/agent-conversations`, {
          typeId: type.body.type.id,
        })
        assert.equal(created.status, 201)
        const id = created.body.conversation.id

        // The runtime records the reply; that is what makes the row unread.
        await appendAgentConversationMessages({
          root: fixture.root,
          id,
          messages: [{ role: 'agent', text: 'All done.' }],
        })
        const listed = await getJson(`${base}/api/agents`)
        const summary = listed.body.agentConversations.groups
          .flatMap(
            (group: { conversations: { id: string; unread?: boolean }[] }) =>
              group.conversations,
          )
          .find((conversation: { id: string }) => conversation.id === id)
        assert.equal(summary.unread, true)

        const read = await postJson(`${base}/api/agent-conversations/${id}/inbox`, {
          action: 'read',
        })
        assert.equal(read.status, 200)
        assert.equal(read.body.conversation.unread, undefined)

        const pinned = await postJson(`${base}/api/agent-conversations/${id}/inbox`, {
          action: 'pin',
        })
        assert.ok(pinned.body.conversation.pinnedAt)
        const archived = await postJson(`${base}/api/agent-conversations/${id}/inbox`, {
          action: 'archive',
        })
        assert.ok(archived.body.conversation.archivedAt)

        const unsettled = await postJson(`${base}/api/agent-conversations/${id}/inbox`, {
          action: 'unarchive',
        })
        assert.equal(unsettled.body.conversation.archivedAt, undefined)

        const unsupported = await postJson(
          `${base}/api/agent-conversations/${id}/inbox`,
          {
            action: 'delete',
          },
        )
        assert.equal(unsupported.status, 400)
        const missing = await postJson(
          `${base}/api/agent-conversations/00000000-0000-4000-8000-000000000000/inbox`,
          { action: 'read' },
        )
        assert.equal(missing.status, 404)
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('agent type defaults are set from the settings endpoint and used by new conversations', async () => {
  const fixture = await createTempRepository()
  try {
    await importProviderModel({
      root: fixture.root,
      providerName: 'DeepSeek',
      modelId: 'deepseek-flash',
      label: 'DeepSeek-V4.1 Flash',
    })
    await withServer({
      root: fixture.root,
      run: async (base) => {
        const type = await postJson(`${base}/api/agent-types`, typeBody())
        const typeId = type.body.type.id

        const stored = await postJson(`${base}/api/agent-models/type-default`, {
          typeId,
          modelId: 'deepseek-flash',
          effort: 'high',
        })
        assert.equal(stored.status, 200)
        assert.deepEqual(stored.body.typeDefaults[typeId], {
          modelId: 'deepseek-flash',
          effort: 'high',
        })

        const settings = await getJson(`${base}/api/agent-models`)
        assert.deepEqual(settings.body.typeDefaults[typeId], {
          modelId: 'deepseek-flash',
          effort: 'high',
        })

        const conversation = await postJson(`${base}/api/agent-conversations`, { typeId })
        assert.equal(conversation.body.conversation.modelId, 'deepseek-flash')
        assert.equal(conversation.body.conversation.effort, 'high')

        const unknown = await postJson(`${base}/api/agent-models/type-default`, {
          typeId: 'missing-type',
          modelId: 'gpt-6.1-terra',
        })
        assert.equal(unknown.status, 404)

        const cleared = await requestJson(
          `${base}/api/agent-models/type-default`,
          'DELETE',
          {
            typeId,
          },
        )
        assert.equal(cleared.status, 200)
        assert.equal(cleared.body.typeDefaults[typeId], undefined)
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('a conversation can be deleted through the API', async () => {
  const fixture = await createTempRepository()
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        const type = await postJson(`${base}/api/agent-types`, typeBody())
        const created = await postJson(`${base}/api/agent-conversations`, {
          typeId: type.body.type.id,
          title: 'Scratch',
        })
        const id = created.body.conversation.id

        const deleted = await requestJson(
          `${base}/api/agent-conversations/${id}`,
          'DELETE',
        )
        assert.equal(deleted.status, 200)
        assert.equal(deleted.body.id, id)

        const missing = await getJson(`${base}/api/agent-conversations/${id}`)
        assert.equal(missing.status, 404)
        const listed = await getJson(`${base}/api/agent-conversations`)
        assert.equal(
          listed.body.conversations.some(
            (conversation: { id: string }) => conversation.id === id,
          ),
          false,
        )

        const again = await requestJson(`${base}/api/agent-conversations/${id}`, 'DELETE')
        assert.equal(again.status, 404)
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('conversation search returns message excerpts from the shared search field', async () => {
  const fixture = await createTempRepository()
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        const type = await postJson(`${base}/api/agent-types`, typeBody())
        const created = await postJson(`${base}/api/agent-conversations`, {
          typeId: type.body.type.id,
          title: 'Changelog helper',
        })
        const id = created.body.conversation.id
        await appendAgentConversationMessages({
          root: fixture.root,
          id,
          messages: [
            { role: 'user', text: 'Please mention the kumquat release in the summary.' },
          ],
        })

        const searched = await postJson(`${base}/api/agents/search`, { query: 'kumquat' })
        assert.equal(searched.status, 200)
        assert.deepEqual(searched.body.results, [])
        assert.equal(searched.body.conversationResults.length, 1)
        assert.equal(searched.body.conversationResults[0].conversationId, id)
        assert.match(searched.body.conversationResults[0].excerpt, /kumquat/)

        const short = await postJson(`${base}/api/agents/search`, { query: 'k' })
        assert.equal(short.status, 400)
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('a conversation snapshots its type and appears grouped in the sidebar payload', async () => {
  const fixture = await createTempRepository()
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        const created = await postJson(`${base}/api/agent-types`, typeBody())
        assert.equal(created.status, 201)

        const first = await postJson(`${base}/api/agent-conversations`, {
          typeId: 'release-notes',
          title: 'v1 notes',
        })
        assert.equal(first.status, 201)
        assert.equal(first.body.conversation.typeName, 'Release notes')
        assert.equal(
          first.body.conversation.systemPrompt,
          'You write concise release notes.',
        )
        assert.equal(first.body.conversation.modelId, 'deepseek-flash')
        assert.equal(first.body.conversation.effort, 'low')
        assert.equal(first.body.conversation.title, 'v1 notes')

        const listed = await getJson(`${base}/api/agent-conversations`)
        assert.equal(listed.status, 200)
        assert.equal(listed.body.conversations.length, 1)

        const sidebar = await getJson(`${base}/api/agents`)
        assert.equal(sidebar.status, 200)
        assert.ok(Array.isArray(sidebar.body.features))
        const groups = sidebar.body.agentConversations.groups
        assert.equal(groups.length, 1)
        assert.equal(groups[0].typeId, 'release-notes')
        assert.equal(groups[0].conversations.length, 1)
        assert.equal(groups[0].conversations[0].id, first.body.conversation.id)
        assert.equal(groups[0].conversations[0].systemPrompt, undefined)
        assert.equal(sidebar.body.agentConversations.typesError, null)

        // Editing the type is forward-only: the first conversation keeps its snapshot.
        const edited = await requestJson(
          `${base}/api/agent-types/release-notes`,
          'PATCH',
          {
            systemPrompt: 'Write detailed release notes.',
            defaultEffort: 'high',
          },
        )
        assert.equal(edited.status, 200)
        const second = await postJson(`${base}/api/agent-conversations`, {
          typeId: 'release-notes',
        })
        assert.equal(second.status, 201)
        assert.equal(
          second.body.conversation.systemPrompt,
          'Write detailed release notes.',
        )
        assert.equal(second.body.conversation.effort, 'high')

        const firstAfter = await getJson(
          `${base}/api/agent-conversations/${first.body.conversation.id}`,
        )
        assert.equal(firstAfter.status, 200)
        assert.equal(
          firstAfter.body.conversation.systemPrompt,
          'You write concise release notes.',
        )
        assert.equal(firstAfter.body.conversation.effort, 'low')
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('message delivery runs the conversation and records the reply', async () => {
  const fixture = await createTempRepository()
  const dsh = await writeFakeDsh(fixture.root)
  const originalDsh = process.env.AC_DSH_COMMAND
  process.env.AC_DSH_COMMAND = dsh
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        await postJson(`${base}/api/agent-types`, typeBody())
        const created = await postJson(`${base}/api/agent-conversations`, {
          typeId: 'release-notes',
        })
        const conversationId = created.body.conversation.id

        const empty = await postJson(
          `${base}/api/agent-conversations/${conversationId}/messages`,
          {
            message: '   ',
          },
        )
        assert.equal(empty.status, 400)

        const delivered = await postJson(
          `${base}/api/agent-conversations/${conversationId}/messages`,
          {
            message: '',
            attachments: [
              {
                name: 'note.txt',
                data: Buffer.from('attachment content').toString('base64'),
              },
              {
                name: 'image.png',
                data: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/aX8AAAAASUVORK5CYII=',
              },
            ],
          },
        )
        assert.equal(delivered.status, 200)
        assert.equal(delivered.body.delivered, true)
        const invalidTitle = await postJson(
          `${base}/api/agent-conversations/${conversationId}/title`,
          { title: '   ' },
        )
        assert.equal(invalidTitle.status, 400)
        const renamed = await postJson(
          `${base}/api/agent-conversations/${conversationId}/title`,
          {
            title: '  Release notes  ',
          },
        )
        assert.equal(renamed.status, 200)
        assert.equal(renamed.body.conversation.title, 'Release notes')

        await waitFor({
          check: async () => {
            const inspected = await getJson(
              `${base}/api/agent-conversations/${conversationId}`,
            )
            return inspected.body.conversation.messages.some(
              (message: { role: string }) => message.role === 'agent',
            )
          },
          label: 'the API agent reply',
        })
        const inspected = await getJson(
          `${base}/api/agent-conversations/${conversationId}`,
        )
        assert.equal(inspected.body.busy, false)
        assert.equal(inspected.body.conversation.title, 'Release notes')
        assert.equal(inspected.body.conversation.messages[0].role, 'user')
        const sidebar = await getJson(`${base}/api/agents`)
        assert.equal(
          sidebar.body.agentConversations.groups[0].conversations[0].title,
          'Release notes',
        )
        assert.equal(inspected.body.conversation.messages.at(-1).text, 'API agent reply.')
        assert.equal(inspected.body.conversation.workingSince, undefined)
        const attachment = inspected.body.conversation.messages[0].attachments[0]
        assert.equal(attachment.name, 'note.txt')
        const downloaded = await fetch(
          `${base}/api/agent-conversations/${conversationId}/attachments/${attachment.id}`,
        )
        assert.equal(downloaded.status, 200)
        assert.equal(await downloaded.text(), 'attachment content')
        const textPreview = await fetch(
          `${base}/api/agent-conversations/${conversationId}/attachments/${attachment.id}?preview=1`,
        )
        assert.equal(textPreview.headers.get('content-type'), 'application/octet-stream')
        assert.match(textPreview.headers.get('content-disposition') ?? '', /^attachment/)
        const image = inspected.body.conversation.messages[0].attachments[1]
        const preview = await fetch(
          `${base}/api/agent-conversations/${conversationId}/attachments/${image.id}?preview=1`,
        )
        assert.equal(preview.headers.get('content-type'), 'image/png')
        assert.match(preview.headers.get('content-disposition') ?? '', /^inline/)
        assert.match(preview.headers.get('content-security-policy') ?? '', /sandbox/)
        assert.equal((await preview.arrayBuffer()).byteLength > 0, true)
        const missing = await fetch(
          `${base}/api/agent-conversations/${conversationId}/attachments/00000000-0000-4000-8000-000000000000`,
        )
        assert.equal(missing.status, 400)
      },
    })
  } finally {
    if (originalDsh === undefined) delete process.env.AC_DSH_COMMAND
    else process.env.AC_DSH_COMMAND = originalDsh
    await fixture.cleanup()
  }
})

test('invalid model and effort changes are rejected without changing the conversation', async () => {
  const fixture = await createTempRepository()
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        await postJson(`${base}/api/agent-types`, typeBody())
        const created = await postJson(`${base}/api/agent-conversations`, {
          typeId: 'release-notes',
        })
        const id = created.body.conversation.id

        const disabled = await postJson(`${base}/api/agent-conversations/${id}/model`, {
          modelId: 'not-enabled',
        })
        assert.equal(disabled.status, 400)
        assert.match(disabled.body.error.message, /is not enabled/i)
        const afterDisabled = await getJson(`${base}/api/agent-conversations/${id}`)
        assert.equal(afterDisabled.body.conversation.modelId, 'deepseek-flash')

        const unsupported = await postJson(
          `${base}/api/agent-conversations/${id}/model`,
          {
            effort: 'ultra',
          },
        )
        assert.equal(unsupported.status, 400)
        assert.match(unsupported.body.error.message, /supports .* effort/i)
        const afterEffort = await getJson(`${base}/api/agent-conversations/${id}`)
        assert.equal(afterEffort.body.conversation.effort, 'low')

        // A not-ready runtime (missing API key) is rejected with the readiness message.
        const savedKey = process.env.DEEPSEEK_API_KEY
        delete process.env.DEEPSEEK_API_KEY
        try {
          const notReady = await postJson(`${base}/api/agent-conversations/${id}/model`, {
            effort: 'high',
          })
          assert.equal(notReady.status, 400)
          assert.match(notReady.body.error.message, /needs an API key/i)
        } finally {
          process.env.DEEPSEEK_API_KEY = savedKey
        }
        const afterReadiness = await getJson(`${base}/api/agent-conversations/${id}`)
        assert.equal(afterReadiness.body.conversation.effort, 'low')

        const accepted = await postJson(`${base}/api/agent-conversations/${id}/model`, {
          effort: 'high',
        })
        assert.equal(accepted.status, 200)
        assert.equal(accepted.body.conversation.effort, 'high')
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('missing conversations and corrupt files are reported without hiding valid data', async () => {
  const fixture = await createTempRepository()
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        const missing = await getJson(
          `${base}/api/agent-conversations/00000000-0000-4000-8000-000000000000`,
        )
        assert.equal(missing.status, 404)

        await postJson(`${base}/api/agent-types`, typeBody())
        const created = await postJson(`${base}/api/agent-conversations`, {
          typeId: 'release-notes',
        })
        const conversationId = created.body.conversation.id

        const corruptConversation = join(
          conversationDirectory(fixture.root),
          'broken.json',
        )
        await writeFile(corruptConversation, '{ not json', 'utf8')
        const listed = await getJson(`${base}/api/agent-conversations`)
        assert.equal(listed.status, 200)
        assert.equal(
          listed.body.conversations.some(
            (conversation: { id: string }) => conversation.id === conversationId,
          ),
          true,
        )
        assert.equal(listed.body.errors.length, 1)
        assert.match(listed.body.errors[0].message, /not valid JSON/i)
        assert.equal(await readFile(corruptConversation, 'utf8'), '{ not json')

        const sidebar = await getJson(`${base}/api/agents`)
        assert.equal(sidebar.status, 200)
        assert.ok(sidebar.body.features.length >= 1)
        assert.equal(sidebar.body.agentConversations.conversationErrors.length, 1)
        assert.equal(sidebar.body.agentConversations.groups[0].conversations.length, 1)

        // A corrupt types file must not take down the sidebar; conversations group
        // by their snapshot and the actionable error is surfaced.
        const typesFile = join(fixture.root, 'agent-types', 'broken.md')
        await mkdir(join(fixture.root, 'agent-types'), { recursive: true })
        await writeFile(typesFile, '{ broken types', 'utf8')
        const resilient = await getJson(`${base}/api/agents`)
        assert.equal(resilient.status, 200)
        assert.match(resilient.body.agentConversations.typesError, /needs front matter/i)
        assert.equal(resilient.body.agentConversations.groups[0].conversations.length, 1)

        const types = await getJson(`${base}/api/agent-types`)
        assert.equal(types.status, 500)
        assert.match(types.body.error.message, /needs front matter/i)
        assert.equal(await readFile(typesFile, 'utf8'), '{ broken types')
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('a referenced type cannot be deleted, but it can be archived while conversations keep working', async () => {
  const fixture = await createTempRepository()
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        await postJson(`${base}/api/agent-types`, typeBody())
        const created = await postJson(`${base}/api/agent-conversations`, {
          typeId: 'release-notes',
        })
        const conversationId = created.body.conversation.id

        const deleted = await requestJson(
          `${base}/api/agent-types/release-notes`,
          'DELETE',
        )
        assert.equal(deleted.status, 409)
        assert.match(deleted.body.error.message, /Archive it instead/i)

        const archived = await postJson(`${base}/api/agent-types/release-notes/archive`, {
          archived: true,
        })
        assert.equal(archived.status, 200)
        const stillOpen = await getJson(
          `${base}/api/agent-conversations/${conversationId}`,
        )
        assert.equal(stillOpen.status, 200)
        assert.equal(stillOpen.body.conversation.typeName, 'Release notes')

        const rejectedNew = await postJson(`${base}/api/agent-conversations`, {
          typeId: 'release-notes',
        })
        // The archived type's file is gone, so it cannot start new conversations.
        assert.equal(rejectedNew.status, 404)
        assert.match(rejectedNew.body.error.message, /no longer exists/i)
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('stop ends an active conversation turn through the API', async () => {
  const fixture = await createTempRepository()
  const dsh = await writeFakeDsh(fixture.root)
  const originalDsh = process.env.AC_DSH_COMMAND
  const originalHang = process.env.FAKE_DSH_HANG
  process.env.AC_DSH_COMMAND = dsh
  process.env.FAKE_DSH_HANG = '1'
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        await postJson(`${base}/api/agent-types`, typeBody())
        const created = await postJson(`${base}/api/agent-conversations`, {
          typeId: 'release-notes',
        })
        const id = created.body.conversation.id
        await postJson(`${base}/api/agent-conversations/${id}/messages`, {
          message: 'Keep going.',
        })
        await waitFor({
          check: async () =>
            (await getJson(`${base}/api/agent-conversations/${id}`)).body.busy,
          label: 'the working conversation',
        })
        const stopped = await postJson(`${base}/api/agent-conversations/${id}/stop`, {})
        assert.equal(stopped.status, 200)
        assert.equal(stopped.body.stopped, true)
        await waitFor({
          check: async () =>
            !(await getJson(`${base}/api/agent-conversations/${id}`)).body.busy,
          label: 'the conversation to stop',
        })
        const stoppedConversation = await getJson(`${base}/api/agent-conversations/${id}`)
        assert.deepEqual(
          stoppedConversation.body.conversation.messages.map(
            (message: { role: string }) => message.role,
          ),
          ['user'],
        )
      },
    })
  } finally {
    if (originalDsh === undefined) delete process.env.AC_DSH_COMMAND
    else process.env.AC_DSH_COMMAND = originalDsh
    if (originalHang === undefined) delete process.env.FAKE_DSH_HANG
    else process.env.FAKE_DSH_HANG = originalHang
    await fixture.cleanup()
  }
})

test('stores CTA actions on manually added setup messages', async () => {
  const fixture = await createTempRepository()
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        const created = await postJson(`${base}/api/agent-conversations`, {
          typeId: 'task',
          title: 'Project setup',
        })
        assert.equal(created.status, 201)
        const id = created.body.conversation.id as string
        const message = {
          text: 'Which AI provider should this project use?',
          ctas: [
            {
              id: 'openai',
              label: 'OpenAI',
              description: 'Sign in with Codex',
              action: 'setup-provider:openai',
              tone: 'primary',
            },
            {
              id: 'deepseek',
              label: 'DeepSeek',
              description: 'Use an API key',
              action: 'setup-provider:deepseek',
            },
          ],
        }
        const seeded = await postJson(
          `${base}/api/agent-conversations/${id}/setup-messages`,
          { messages: [message] },
        )
        assert.equal(seeded.status, 200)
        const stored = seeded.body.conversation.messages.at(-1) as {
          text: string
          ctas: unknown
        }
        assert.equal(stored.text, message.text)
        assert.deepEqual(stored.ctas, message.ctas)
        const again = await postJson(
          `${base}/api/agent-conversations/${id}/setup-messages`,
          { messages: [message] },
        )
        assert.equal(again.body.conversation.messages.length, 1)
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('adds actions to setup messages recorded before actions existed', async () => {
  const fixture = await createTempRepository()
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        const created = await postJson(`${base}/api/agent-conversations`, {
          typeId: 'task',
          title: 'Project setup',
        })
        const id = created.body.conversation.id as string
        const text = 'Provider connected. Agent Center will use it for setup.'
        await postJson(`${base}/api/agent-conversations/${id}/setup-messages`, {
          messages: [text],
        })
        const updated = await postJson(
          `${base}/api/agent-conversations/${id}/setup-messages`,
          {
            messages: [
              {
                text,
                ctas: [
                  {
                    id: 'project-settings',
                    label: 'Open General settings',
                    action: 'settings:general',
                  },
                ],
              },
            ],
          },
        )
        assert.equal(updated.status, 200)
        assert.equal(updated.body.conversation.messages.length, 1)
        assert.deepEqual(
          updated.body.conversation.messages[0].ctas.map(
            (cta: { action: string }) => cta.action,
          ),
          ['settings:general'],
        )
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('records each setup issue as one assistant message', async () => {
  const fixture = await createTempRepository()
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        const created = await postJson(`${base}/api/agent-conversations`, {
          typeId: 'task',
          title: 'Project setup',
        })
        assert.equal(created.status, 201)
        const id = created.body.conversation.id as string
        const messages = [
          '**No agent-center.config.ts**\n\nAdd a project config so Agent Center knows the preview settings.',
          '**No features directory**\n\nCreate the features directory to start planning features.',
        ]
        const seeded = await postJson(
          `${base}/api/agent-conversations/${id}/setup-messages`,
          { messages },
        )
        assert.equal(seeded.status, 200)
        assert.deepEqual(
          seeded.body.conversation.messages.map(
            (message: { role: string; text: string }) => ({
              role: message.role,
              text: message.text,
            }),
          ),
          messages.map((text) => ({ role: 'agent', text })),
        )
        assert.equal(seeded.body.conversation.unread, false)

        const again = await postJson(
          `${base}/api/agent-conversations/${id}/setup-messages`,
          { messages },
        )
        assert.equal(again.body.conversation.messages.length, messages.length)

        const type = await postJson(`${base}/api/agent-types`, typeBody())
        const other = await postJson(`${base}/api/agent-conversations`, {
          typeId: type.body.type.id,
          title: 'Notes',
        })
        const rejected = await postJson(
          `${base}/api/agent-conversations/${other.body.conversation.id}/setup-messages`,
          { messages: ['Hello'] },
        )
        assert.equal(rejected.status, 400)
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('starts the setup chat without a provider by saying why one is needed', async () => {
  const fixture = await createTempRepository()
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        setApiBase(base)
        try {
          const result = await startProjectSetupChat({
            issues: [],
            needsProvider: true,
          })
          const read = async () =>
            (
              (await (
                await fetch(`${base}/api/agent-conversations/${result.conversationId}`)
              ).json()) as {
                conversation: {
                  typeId: string
                  messages: {
                    text: string
                    ctas?: { action: string }[]
                    answers?: { question: string; answer: string }[]
                  }[]
                }
              }
            ).conversation
          const conversation = await read()
          assert.equal(conversation.typeId, 'setup-assistant')
          // The provider steps are cards under the thread, not message buttons.
          assert.deepEqual(
            conversation.messages.map((message) => message.text),
            [setupIntroMessage],
          )
          assert.equal(conversation.messages[0]?.ctas, undefined)

          // A step answered on a card leaves its "Answered" record.
          const answers = [
            { question: 'How should your agents run?', answer: 'An API key' },
          ]
          const recorded = await postJson(
            `${base}/api/agent-conversations/${result.conversationId}/setup-messages`,
            { messages: [{ text: 'DeepSeek is connected.', answers }] },
          )
          assert.equal(recorded.status, 200)
          const after = await read()
          assert.deepEqual(after.messages.at(-1)?.answers, answers)

          // Starting again with only a written config adds its notice once.
          await startProjectSetupChat({ issues: [], configCreated: true })
          await startProjectSetupChat({ issues: [], configCreated: true })
          const final = await read()
          assert.equal(
            final.messages.filter((message) => message.text === configCreatedMessage)
              .length,
            1,
          )
        } finally {
          setApiBase('')
        }
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('an agent type page shows its prompt and the full instructions a conversation receives', async () => {
  const fixture = await createTempRepository()
  try {
    await withServer({
      root: fixture.root,
      run: async (base) => {
        const created = await postJson(`${base}/api/agent-types`, typeBody())
        assert.equal(created.status, 201)
        const detail = await getJson(`${base}/api/agent-types/release-notes`)
        assert.equal(detail.status, 200)
        assert.equal(detail.body.type.systemPrompt, 'You write concise release notes.')
        assert.deepEqual(detail.body.origin, { origin: 'project' })
        assert.equal(detail.body.conversations, 0)
        assert.match(detail.body.instructions, /general-purpose repository agent/)
        assert.match(detail.body.instructions, /You write concise release notes\./)

        const feature = await getJson(`${base}/api/agent-types/feature-agent`)
        assert.equal(feature.status, 200)
        assert.equal(feature.body.instructions, undefined)

        const missing = await getJson(`${base}/api/agent-types/missing-type`)
        assert.equal(missing.status, 404)
      },
    })
  } finally {
    await fixture.cleanup()
  }
})
