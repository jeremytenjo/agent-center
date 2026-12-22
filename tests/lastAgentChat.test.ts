import assert from 'node:assert/strict'
import test from 'node:test'

import {
  restoreLastAgentChat,
  writeAgentCenterParams,
  writeAgentConversationParam,
} from '../src/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { setProjectStorageScope } from '../src/utils/project/projectStorage/projectStorage'

type StubWindow = {
  location: { hash: string }
  history: { replaceState: (data: unknown, title: string, url: string) => void }
  localStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
}

/** A window whose localStorage outlives it, like the app's between windows. */
const openWindow = (props: {
  hash: string
  storage: Map<string, string>
}): StubWindow => {
  const stub: StubWindow = {
    location: { hash: props.hash },
    history: {
      replaceState: (_data, _title, url) => {
        stub.location.hash = url
      },
    },
    localStorage: {
      getItem: (key) => props.storage.get(key) ?? null,
      setItem: (key, value) => void props.storage.set(key, value),
      removeItem: (key) => void props.storage.delete(key),
    },
  }
  ;(globalThis as unknown as { window?: StubWindow }).window = stub
  return stub
}

const closeWindow = (): void => {
  delete (globalThis as unknown as { window?: StubWindow }).window
}

test('a reopened project window shows its last open conversation', () => {
  const storage = new Map<string, string>()
  try {
    setProjectStorageScope({ scope: 'project-a' })
    openWindow({ hash: '#/workspace', storage })
    writeAgentConversationParam({ conversationId: 'conv-1' }, { replace: true })
    closeWindow()

    const reopened = openWindow({ hash: '#/workspace', storage })
    restoreLastAgentChat()
    assert.equal(reopened.location.hash, '#/workspace?conversation=conv-1')
  } finally {
    closeWindow()
    setProjectStorageScope({ scope: '' })
  }
})

test('a reopened project window shows its last feature agent chat', () => {
  const storage = new Map<string, string>()
  try {
    setProjectStorageScope({ scope: 'project-a' })
    openWindow({ hash: '#/workspace?conversation=conv-1', storage })
    writeAgentConversationParam({ conversationId: null }, { replace: true })
    writeAgentCenterParams(
      { featureId: 'feature-x', agentId: 'agent-1' },
      { replace: true },
    )
    closeWindow()

    const reopened = openWindow({ hash: '#/workspace', storage })
    restoreLastAgentChat()
    assert.equal(
      reopened.location.hash,
      '#/workspace?agentFeature=feature-x&agent=agent-1',
    )
  } finally {
    closeWindow()
    setProjectStorageScope({ scope: '' })
  }
})

test('restoring keeps a chat already in the URL, a closed chat, and other projects apart', () => {
  const storage = new Map<string, string>()
  try {
    setProjectStorageScope({ scope: 'project-a' })
    openWindow({ hash: '#/workspace', storage })
    writeAgentConversationParam({ conversationId: 'conv-1' }, { replace: true })

    // The URL already names a chat: keep it.
    const linked = openWindow({ hash: '#/workspace?conversation=conv-2', storage })
    restoreLastAgentChat()
    assert.equal(linked.location.hash, '#/workspace?conversation=conv-2')

    // Another project has its own last chat.
    setProjectStorageScope({ scope: 'project-b' })
    const other = openWindow({ hash: '#/workspace', storage })
    restoreLastAgentChat()
    assert.equal(other.location.hash, '#/workspace')

    // Closing the chat forgets it.
    setProjectStorageScope({ scope: 'project-a' })
    openWindow({ hash: '#/workspace?conversation=conv-1', storage })
    writeAgentConversationParam({ conversationId: null }, { replace: true })
    const reopened = openWindow({ hash: '#/workspace', storage })
    restoreLastAgentChat()
    assert.equal(reopened.location.hash, '#/workspace')
  } finally {
    closeWindow()
    setProjectStorageScope({ scope: '' })
  }
})
