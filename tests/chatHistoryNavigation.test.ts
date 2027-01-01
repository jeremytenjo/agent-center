import assert from 'node:assert/strict'
import test from 'node:test'

import {
  closeAgentChat,
  closeAgentConversation,
  closeAgentFeature,
  writeAgentCenterParams,
  writeAgentConversationParam,
} from '../src/utils/navigation/agentFeatureUrl/agentFeatureUrl'

type Entry = { hash: string; state: unknown }

/** A window whose history behaves like a browser's: pushes drop forward entries. */
const installHistory = (hash: string) => {
  const entries: Entry[] = [{ hash, state: null }]
  let index = 0
  const events: { oldURL: string; newURL: string }[] = []
  const location = {
    get hash() {
      return entries[index]!.hash
    },
    set hash(next: string) {
      entries.splice(index + 1)
      entries.push({ hash: next, state: null })
      index += 1
    },
    get href() {
      return `http://localhost/${entries[index]!.hash}`
    },
  }
  const stub = {
    location,
    history: {
      get state() {
        return entries[index]!.state
      },
      replaceState: (state: unknown, _title: string, url: string) => {
        entries[index] = { hash: url, state }
      },
      back: () => {
        if (index > 0) index -= 1
      },
    },
    dispatchEvent: (event: { oldURL: string; newURL: string }) => {
      events.push({ oldURL: event.oldURL, newURL: event.newURL })
      return true
    },
  }
  ;(globalThis as unknown as { window?: unknown }).window = stub
  ;(globalThis as unknown as { HashChangeEvent?: unknown }).HashChangeEvent = class {
    oldURL: string
    newURL: string
    constructor(_type: string, init: { oldURL: string; newURL: string }) {
      this.oldURL = init.oldURL
      this.newURL = init.newURL
    }
  }
  return {
    hashes: () => entries.map((entry) => entry.hash),
    current: () => entries[index]!.hash,
    index: () => index,
    events,
  }
}

const removeWindow = (): void => {
  delete (globalThis as unknown as { window?: unknown }).window
  delete (globalThis as unknown as { HashChangeEvent?: unknown }).HashChangeEvent
}

test('closing a chat opened from the list goes back instead of stacking entries', () => {
  const history = installHistory('#/')
  try {
    writeAgentConversationParam({ conversationId: 'a' })
    closeAgentConversation()
    writeAgentConversationParam({ conversationId: 'a' })
    closeAgentConversation()
    assert.equal(history.current(), '#/')
    assert.equal(history.index(), 0)
    // Back from the list has nowhere to go; no closed chat is behind it.
    assert.deepEqual(history.hashes(), ['#/', '#/?conversation=a'])
  } finally {
    removeWindow()
  }
})

test('closing a chat that was not opened from the list replaces it', () => {
  const history = installHistory('#/?conversation=a')
  try {
    closeAgentConversation()
    assert.deepEqual(history.hashes(), ['#/'])
    assert.deepEqual(history.events, [
      { oldURL: 'http://localhost/#/?conversation=a', newURL: 'http://localhost/#/' },
    ])
  } finally {
    removeWindow()
  }
})

test('closing a feature agent and then its feature walks back to the list', () => {
  const history = installHistory('#/')
  try {
    writeAgentCenterParams({ featureId: 'f', agentId: null })
    writeAgentCenterParams({ featureId: 'f', agentId: 'x' })
    closeAgentChat()
    assert.equal(history.current(), '#/?agentFeature=f')
    closeAgentFeature()
    assert.equal(history.current(), '#/')
    assert.equal(history.index(), 0)
  } finally {
    removeWindow()
  }
})
