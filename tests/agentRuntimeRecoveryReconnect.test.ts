import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { chmod, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

import { createAgentConversation } from '../src/core/agents/agentConversations/agentConversations'
import { createAgentType } from '../src/core/agents/agentTypes/agentTypeMutations/agentTypeMutations'
import {
  createConversationRuntimeSupervisor,
  createRuntimeSupervisor,
} from '../src/server/agents/runtimeRecovery/supervisor'
import { createTempRepository } from './helpers/fixtures'
import {
  fakeCodex,
  fakeDsh,
  stopSupervisor,
  waitFor,
  waitForExit,
} from './helpers/agentRuntimeRecovery'

;(['dsh', 'codex'] as const).forEach((provider) => {
  test(`generic ${provider} conversation reconnects and prevents concurrent writers`, async () => {
    const fixture = await createTempRepository()
    const executable = join(fixture.root, `fake-generic-${provider}`)
    await writeFile(executable, provider === 'dsh' ? fakeDsh : fakeCodex)
    await chmod(executable, 0o755)
    const priorKey = process.env.DEEPSEEK_API_KEY
    process.env.DEEPSEEK_API_KEY = 'test-runtime-key'
    const modelId = provider === 'dsh' ? 'deepseek-flash' : 'gpt-6.1-terra'
    const options = {
      root: fixture.root,
      ...(provider === 'dsh' ? { dshCommand: executable } : { command: executable }),
    }
    try {
      const { type } = await createAgentType({
        root: fixture.root,
        input: {
          name: 'Recovery',
          description: 'Recovery test',
          systemPrompt: 'Help.',
          defaultModelId: modelId,
          defaultEffort: 'high',
        },
      })
      const conversation = await createAgentConversation({
        root: fixture.root,
        input: { typeId: type.id, title: 'Recovery', modelId },
      })
      const first = createConversationRuntimeSupervisor(options)
      const second = createConversationRuntimeSupervisor(options)
      await first.send({ conversationId: conversation.id, message: 'Hello' })
      first.close()
      assert.equal((await second.inspect({ conversationId: conversation.id })).busy, true)
      await assert.rejects(
        second.send({ conversationId: conversation.id, message: 'duplicate' }),
        /still responding/,
      )
      await waitFor({
        check: async () => {
          const state = await second.inspect({ conversationId: conversation.id })
          return (
            !state.busy &&
            state.conversation.messages.some((item) => item.role === 'agent')
          )
        },
      })
      const state = await second.inspect({ conversationId: conversation.id })
      assert.equal(
        state.conversation.messages.filter((item) => item.role === 'agent').length,
        1,
      )
    } finally {
      await stopSupervisor({ root: fixture.root })
      if (priorKey === undefined) delete process.env.DEEPSEEK_API_KEY
      else process.env.DEEPSEEK_API_KEY = priorKey
      await fixture.cleanup()
    }
  })
})

test('a generic conversation does not start another writer after its supervisor crashes', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-generic-long-dsh')
  await writeFile(
    executable,
    `#!/usr/bin/env node\nprocess.stdin.resume(); process.stdin.on('end', () => { console.log(JSON.stringify({type:'session',sessionId:'long'})); setInterval(() => {}, 1000) })\n`,
  )
  await chmod(executable, 0o755)
  const priorKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'test-runtime-key'
  let oldPid = 0
  try {
    const { type } = await createAgentType({
      root: fixture.root,
      input: {
        name: 'Recovery',
        description: 'Recovery test',
        systemPrompt: 'Help.',
        defaultModelId: 'deepseek-flash',
        defaultEffort: 'high',
      },
    })
    const conversation = await createAgentConversation({
      root: fixture.root,
      input: { typeId: type.id, title: 'Recovery' },
    })
    const options = { root: fixture.root, dshCommand: executable }
    await createConversationRuntimeSupervisor(options).send({
      conversationId: conversation.id,
      message: 'Do work',
    })
    const hash = createHash('sha256').update(fixture.root).digest('hex').slice(0, 24)
    const ownerPath = join(
      tmpdir(),
      `ac-runtime-${process.getuid?.() ?? 'user'}-${hash}`,
      'owner.json',
    )
    oldPid = (JSON.parse(await readFile(ownerPath, 'utf8')) as { pid: number }).pid
    process.kill(oldPid, 'SIGKILL')
    await waitForExit(oldPid)
    const next = createConversationRuntimeSupervisor(options)
    assert.match(
      (await next.inspect({ conversationId: conversation.id })).runtimeError ?? '',
      /may still be running/,
    )
    await assert.rejects(
      next.send({ conversationId: conversation.id, message: 'duplicate' }),
      /may still own/,
    )
  } finally {
    if (oldPid) {
      try {
        process.kill(-oldPid, 'SIGTERM')
      } catch {
        /* Already exited. */
      }
    }
    await stopSupervisor({ root: fixture.root })
    if (priorKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = priorKey
    await fixture.cleanup()
  }
})

for (const provider of ['dsh', 'codex'] as const) {
  test(`${provider} survives an API client reconnect without creating a second writer`, async () => {
    const fixture = await createTempRepository()
    const executable = join(fixture.root, `fake-${provider}`)
    await writeFile(executable, provider === 'dsh' ? fakeDsh : fakeCodex)
    await chmod(executable, 0o755)
    const priorKey = process.env.DEEPSEEK_API_KEY
    process.env.DEEPSEEK_API_KEY = 'test-runtime-key'
    const options = {
      root: fixture.root,
      ...(provider === 'dsh' ? { dshCommand: executable } : { command: executable }),
    }
    const first = createRuntimeSupervisor(options)
    const second = createRuntimeSupervisor(options)
    try {
      await first.sendFeature({
        featureId: fixture.featureId,
        message: 'Hello',
        ...(provider === 'dsh' ? { model: 'deepseek-flash' } : {}),
      })
      first.close()
      const active = await second.inspectFeature({ featureId: fixture.featureId })
      assert.equal(active.busy, true)
      await assert.rejects(
        second.sendFeature({ featureId: fixture.featureId, message: 'duplicate' }),
        /still responding|still starting/,
      )
      const expected =
        provider === 'dsh' ? 'DeepSeek recovered reply' : 'Codex recovered reply'
      await waitFor({
        check: async () => {
          const conversation = await second.inspectFeature({
            featureId: fixture.featureId,
          })
          return (
            !conversation.busy &&
            Boolean(
              conversation.history?.turns?.some((turn: { items: { text?: string }[] }) =>
                turn.items.some((item) => item.text === expected),
              ),
            )
          )
        },
      })
      const conversation = await second.inspectFeature({ featureId: fixture.featureId })
      const items =
        conversation.history?.turns?.flatMap(
          (turn: { items: { text?: string }[] }) => turn.items,
        ) ?? []
      assert.equal(
        items.filter((item: { text?: string }) => item.text === expected).length,
        1,
      )
    } finally {
      await stopSupervisor({ root: fixture.root })
      if (priorKey === undefined) delete process.env.DEEPSEEK_API_KEY
      else process.env.DEEPSEEK_API_KEY = priorKey
      await fixture.cleanup()
    }
  })
}
