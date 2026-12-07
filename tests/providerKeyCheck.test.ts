import assert from 'node:assert/strict'
import { rm } from 'node:fs/promises'
import test from 'node:test'

import { checkProviderApiKey } from '../src/core/agents/providerKeyCheck/providerKeyCheck'
import { createTempRepository } from './helpers/fixtures'

const respond =
  (status: number, seen?: { url: string; headers: Record<string, string> }[]) =>
  async (url: string | URL | Request, init?: RequestInit): Promise<Response> => {
    seen?.push({ url: String(url), headers: init?.headers as Record<string, string> })
    return new Response('{}', { status })
  }

test('a key the provider accepts passes, asked with the key itself', async () => {
  const fixture = await createTempRepository()
  try {
    const seen: { url: string; headers: Record<string, string> }[] = []
    const result = await checkProviderApiKey({
      root: fixture.root,
      providerName: 'DeepSeek',
      apiKey: ' sk-good ',
      fetchImpl: respond(200, seen) as typeof fetch,
    })
    assert.deepEqual(result, { checked: true })
    assert.equal(seen[0]?.url, 'https://api.deepseek.com/models')
    assert.equal(seen[0]?.headers.Authorization, 'Bearer sk-good')
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('a refused key is reported where it was entered', async () => {
  const fixture = await createTempRepository()
  try {
    for (const status of [401, 403])
      await assert.rejects(
        checkProviderApiKey({
          root: fixture.root,
          providerName: 'DeepSeek',
          apiKey: 'sk-bad',
          fetchImpl: respond(status) as typeof fetch,
        }),
        /DeepSeek refused this key/,
      )
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('an unreachable or failing provider is not taken as a valid key', async () => {
  const fixture = await createTempRepository()
  try {
    await assert.rejects(
      checkProviderApiKey({
        root: fixture.root,
        providerName: 'DeepSeek',
        apiKey: 'sk-any',
        fetchImpl: (async () => {
          throw new TypeError('fetch failed')
        }) as typeof fetch,
      }),
      /Couldn’t reach DeepSeek/,
    )
    await assert.rejects(
      checkProviderApiKey({
        root: fixture.root,
        providerName: 'DeepSeek',
        apiKey: 'sk-any',
        fetchImpl: respond(503) as typeof fetch,
      }),
      /status 503/,
    )
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})

test('a provider without a known endpoint is saved unchecked', async () => {
  const fixture = await createTempRepository()
  try {
    const result = await checkProviderApiKey({
      root: fixture.root,
      providerName: 'Nobody',
      apiKey: 'sk-any',
      fetchImpl: (async () => {
        throw new Error('must not be called')
      }) as typeof fetch,
    })
    assert.deepEqual(result, { checked: false })
  } finally {
    await rm(fixture.root, { recursive: true, force: true })
  }
})
