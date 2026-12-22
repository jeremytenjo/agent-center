import assert from 'node:assert/strict'
import test from 'node:test'

import {
  leftConversation,
  readAgentConversationParam,
  withAgentCenterParams,
  writeAgentConversationParam,
} from '../src/utils/navigation/agentFeatureUrl/agentFeatureUrl'

type StubWindow = {
  location: { hash: string }
  history: { replaceState: (data: unknown, title: string, url: string) => void }
}

const installWindow = (props: {
  hash: string
}): { window: StubWindow; replaced: string[] } => {
  const replaced: string[] = []
  const stub: StubWindow = {
    location: { hash: props.hash },
    history: {
      replaceState: (_data, _title, url) => {
        replaced.push(url)
        stub.location.hash = url
      },
    },
  }
  ;(globalThis as unknown as { window?: StubWindow }).window = stub
  return { window: stub, replaced }
}

const removeWindow = (): void => {
  delete (globalThis as unknown as { window?: StubWindow }).window
}

test('conversation URL param is absent without a browser window', () => {
  removeWindow()
  assert.equal(readAgentConversationParam(), null)
})

test('reads a conversation id from the hash query', () => {
  installWindow({ hash: '#/?conversation=conv-123' })
  try {
    assert.equal(readAgentConversationParam(), 'conv-123')
  } finally {
    removeWindow()
  }
})

test('ignores a blank or missing conversation param', () => {
  installWindow({ hash: '#/features/agent-types/summary' })
  try {
    assert.equal(readAgentConversationParam(), null)
    installWindow({ hash: '#/?conversation=%20%20' })
    assert.equal(readAgentConversationParam(), null)
  } finally {
    removeWindow()
  }
})

test('writes the conversation param and preserves the path and other params', () => {
  const { window } = installWindow({ hash: '#/agent-center?agentFeature=agent-types' })
  try {
    writeAgentConversationParam({ conversationId: 'conv-9' })
    assert.equal(
      window.location.hash,
      '#/agent-center?agentFeature=agent-types&conversation=conv-9',
    )
  } finally {
    removeWindow()
  }
})

test('clears the conversation param without dropping the path', () => {
  const { window } = installWindow({ hash: '#/agent-center?conversation=conv-9' })
  try {
    writeAgentConversationParam({ conversationId: null })
    assert.equal(window.location.hash.includes('conversation='), false)
  } finally {
    removeWindow()
  }
})

test('replaces history instead of pushing when asked', () => {
  const { window, replaced } = installWindow({
    hash: '#/agent-center?conversation=conv-1',
  })
  try {
    writeAgentConversationParam({ conversationId: 'conv-2' }, { replace: true })
    assert.equal(replaced.length, 1)
    assert.equal(window.location.hash, '#/agent-center?conversation=conv-2')
  } finally {
    removeWindow()
  }
})

test('withAgentCenterParams carries the selected conversation into a navigation target', () => {
  installWindow({ hash: '#/?conversation=conv-7&agentFeature=agent-types' })
  try {
    assert.equal(
      withAgentCenterParams('#/features/agent-types/tasks'),
      '#/features/agent-types/tasks?agentFeature=agent-types&conversation=conv-7',
    )
  } finally {
    removeWindow()
  }
})

test('withAgentCenterParams leaves the target untouched without selection state', () => {
  installWindow({ hash: '#/' })
  try {
    assert.equal(
      withAgentCenterParams('#/features/agent-types/tasks'),
      '#/features/agent-types/tasks',
    )
  } finally {
    removeWindow()
  }
})

test('withAgentCenterParams never copies the conversation onto Email or Personal Assistant addresses', () => {
  installWindow({ hash: '#/email/work?thread=t-1&conversation=email-1' })
  try {
    assert.equal(
      withAgentCenterParams('#/email/work?thread=t-1'),
      '#/email/work?thread=t-1',
    )
    assert.equal(withAgentCenterParams('#/personal-assistant'), '#/personal-assistant')
    assert.equal(
      withAgentCenterParams('#/email/work?thread=t-1&conversation=email-2'),
      '#/email/work?thread=t-1&conversation=email-2',
    )
  } finally {
    removeWindow()
  }
})

test('going back from a conversation on the same page leaves it', () => {
  assert.equal(
    leftConversation({
      oldURL: 'http://localhost/p/a/#/?conversation=c-1',
      newURL: 'http://localhost/p/a/#/',
    }),
    true,
  )
  assert.equal(
    leftConversation({
      oldURL: 'http://localhost/#/?agentFeature=f&conversation=c-1',
      newURL: 'http://localhost/#/?agentFeature=f',
    }),
    true,
  )
})

test('moving to another page or another conversation does not leave the conversation', () => {
  assert.equal(
    leftConversation({
      oldURL: 'http://localhost/#/?conversation=c-1',
      newURL: 'http://localhost/#/hq',
    }),
    false,
  )
  assert.equal(
    leftConversation({
      oldURL: 'http://localhost/#/?conversation=c-1',
      newURL: 'http://localhost/#/?conversation=c-2',
    }),
    false,
  )
  assert.equal(leftConversation({ oldURL: '', newURL: '' }), false)
})
