import { afterEach, expect, test, vi } from 'vitest'
import { stubApi, expectEveryRequestMocked } from './utils/stubApi'

afterEach(() => vi.unstubAllGlobals())
afterEach(expectEveryRequestMocked)

test('replacing a stub cannot hide an unexpected request', async () => {
  stubApi(() => undefined)
  const response = await fetch('/api/content', {
    method: 'POST',
    body: JSON.stringify({ operation: 'unexpected' }),
  })
  expect(response.status).toBe(501)
  stubApi(() => undefined)
  expect(expectEveryRequestMocked).toThrow('POST /api/content (operation: unexpected)')
})

test('a page catching a rejected request cannot hide a handler failure', async () => {
  stubApi(() => {
    throw new Error('invalid fixture')
  })
  await expect(fetch('/api/health')).rejects.toThrow('invalid fixture')
  expect(expectEveryRequestMocked).toThrow('GET /api/health: Error: invalid fixture')
})
