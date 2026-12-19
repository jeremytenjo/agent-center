import assert from 'node:assert/strict'
import { chmod, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'

import { createAgentModel } from '../src/core/agents/agentModelSettings/agentModelSettings'
import { readProviderUsage } from '../src/core/agents/providerUsage/providerUsage'
import { createTempRepository } from './helpers/fixtures'

test('reads DeepSeek balances using the configured key without returning it', async () => {
  const fixture = await createTempRepository()
  const originalFetch = globalThis.fetch
  const previousKey = process.env.DEEPSEEK_API_KEY
  process.env.DEEPSEEK_API_KEY = 'private-test-key'
  globalThis.fetch = async (input, init) => {
    assert.equal(input, 'https://api.deepseek.com/user/balance')
    assert.equal(
      (init?.headers as Record<string, string> | undefined)?.Authorization,
      'Bearer private-test-key',
    )
    return new Response(
      JSON.stringify({ balance_infos: [{ currency: 'USD', total_balance: '12.34' }] }),
    )
  }
  try {
    const result = await readProviderUsage({
      root: fixture.root,
      modelId: 'deepseek-flash',
    })
    assert.deepEqual(result, {
      usage: { kind: 'balance', balances: [{ currency: 'USD', total: '12.34' }] },
    })
    assert.doesNotMatch(JSON.stringify(result), /private-test-key/)
  } finally {
    globalThis.fetch = originalFetch
    if (previousKey === undefined) delete process.env.DEEPSEEK_API_KEY
    else process.env.DEEPSEEK_API_KEY = previousKey
    await fixture.cleanup()
  }
})

test('reads both Codex usage windows from the configured CLI', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-codex')
  await writeFile(
    executable,
    `#!/usr/bin/env node
const readline = require('node:readline')
readline.createInterface({ input: process.stdin }).on('line', line => {
  const request = JSON.parse(line)
  if (request.id === undefined) return
  const result = request.method === 'account/read' ? { account: { type: 'chatgpt' } } : request.method === 'account/rateLimits/read' ? { rateLimits: { primary: { usedPercent: 5, windowDurationMins: 300, resetsAt: 123 }, secondary: { usedPercent: 21, windowDurationMins: 10080, resetsAt: 456 } } } : {}
  console.log(JSON.stringify({ id: request.id, result }))
})`,
  )
  await chmod(executable, 0o755)
  try {
    await createAgentModel({
      root: fixture.root,
      input: {
        id: 'usage-codex',
        label: 'Usage Codex',
        provider: 'openai',
        providerName: 'OpenAI',
        model: 'test',
        runtime: 'codex',
        command: executable,
        auth: { type: 'cli' },
        enabled: true,
      },
    })
    const result = await readProviderUsage({ root: fixture.root, modelId: 'usage-codex' })
    assert.deepEqual(result, {
      usage: {
        kind: 'limits',
        windows: [
          { minutes: 300, usedPercent: 5, resetsAt: 123 },
          { minutes: 10080, usedPercent: 21, resetsAt: 456 },
        ],
      },
    })
  } finally {
    await fixture.cleanup()
  }
})

test('reads Gemini 5-hour and weekly usage limits from the Antigravity CLI', async () => {
  const fixture = await createTempRepository()
  const executable = join(fixture.root, 'fake-agy')
  await writeFile(
    executable,
    `#!/usr/bin/env node
if (process.argv[2] !== 'usage' || process.argv[3] !== '--json') process.exit(1)
console.log(JSON.stringify({
  status: 'SUCCESS',
  command: {
    name: 'usage',
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            { id: 'gemini-weekly', window: 'weekly', remaining_fraction: 0.96, reset_time: '2026-12-24T00:25:29Z' },
            { id: 'gemini-5h', window: '5h', remaining_fraction: 0.84, reset_time: '2026-12-17T05:25:29Z' },
          ],
        },
        {
          name: 'Claude and GPT models',
          buckets: [
            { id: '3p-weekly', window: 'weekly', remaining_fraction: 1 },
            { id: '3p-5h', window: '5h', remaining_fraction: 1 },
          ],
        },
      ],
    },
  },
}))`,
  )
  await chmod(executable, 0o755)
  try {
    await createAgentModel({
      root: fixture.root,
      input: {
        id: 'agy-gemini-4-neon',
        label: 'Gemini 4 Neon',
        provider: 'google',
        providerName: 'Antigravity',
        model: 'gemini-4-neon',
        runtime: 'antigravity',
        command: executable,
        auth: { type: 'cli' },
        enabled: true,
      },
    })
    const result = await readProviderUsage({
      root: fixture.root,
      modelId: 'agy-gemini-4-neon',
    })
    assert.deepEqual(result, {
      usage: {
        kind: 'limits',
        windows: [
          {
            minutes: 300,
            usedPercent: 16,
            resetsAt: Math.round(Date.parse('2026-12-17T05:25:29Z') / 1000),
          },
          {
            minutes: 10080,
            usedPercent: 4,
            resetsAt: Math.round(Date.parse('2026-12-24T00:25:29Z') / 1000),
          },
        ],
      },
    })
  } finally {
    await fixture.cleanup()
  }
})
