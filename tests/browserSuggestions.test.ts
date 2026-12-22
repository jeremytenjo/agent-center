import assert from 'node:assert/strict'
import test from 'node:test'
import { isSearchSuggestionQuery } from '../src/modules/browser/core/addressSuggestions/addressSuggestions'
import { getBrowserSuggestions } from '../src/server/browserSuggestions/browserSuggestions'

test('search suggestions exclude website addresses and short input', () => {
  assert.equal(isSearchSuggestionQuery({ value: 'premier league' }).eligible, true)
  assert.equal(isSearchSuggestionQuery({ value: 'a' }).eligible, false)
  assert.equal(
    isSearchSuggestionQuery({ value: 'https://example.com/a' }).eligible,
    false,
  )
  assert.equal(isSearchSuggestionQuery({ value: 'alice@example.com' }).eligible, false)
})

test('search suggestions are bounded, validated and fail gracefully', async (context) => {
  let requests = 0
  context.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
    requests++
    const url = new URL(String(input))
    assert.equal(url.searchParams.get('q'), 'premier')
    return new Response(
      JSON.stringify([
        'premier',
        ['premier league', 'premier league', '', 4, 'premier table'],
      ]),
      { status: 200 },
    )
  })
  assert.deepEqual(await getBrowserSuggestions({ query: 'premier' }), {
    suggestions: ['premier league', 'premier table'],
  })
  assert.deepEqual(await getBrowserSuggestions({ query: 'https://example.com' }), {
    suggestions: [],
  })
  assert.equal(requests, 1)
})
