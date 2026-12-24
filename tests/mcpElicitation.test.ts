import assert from 'node:assert/strict'
import test from 'node:test'

import {
  elicitationAcceptContent,
  elicitationResult,
  isPersonRequest,
} from '../src/server/agents/codexAppServer/mcpElicitation/mcpElicitation'
import { translateProviderEvent } from '../src/server/agents/providerEvents/providerEvents'

test('Codex MCP elicitations are answered by the person, other requests are refused', () => {
  assert.equal(isPersonRequest({ method: 'mcpServer/elicitation/request' }), true)
  assert.equal(isPersonRequest({ method: 'item/commandExecution/requestApproval' }), true)
  assert.equal(isPersonRequest({ method: 'item/tool/call' }), false)
})

test('an elicitation becomes an mcp approval with its server, message and page', () => {
  const { events } = translateProviderEvent({
    provider: 'codex',
    input: {
      id: 7,
      method: 'mcpServer/elicitation/request',
      params: {
        serverName: 'Figma',
        threadId: 't',
        mode: 'url',
        elicitationId: 'e1',
        message: 'Sign in to continue.',
        url: 'https://example.com/sign-in',
      },
    },
  })
  assert.deepEqual(events, [
    {
      kind: 'approval',
      id: '7',
      approvalKind: 'mcp',
      title: 'Figma needs your confirmation',
      reason: 'Sign in to continue.',
      server: 'Figma',
      url: 'https://example.com/sign-in',
    },
  ])
})

test('accepting fills each field from its default, a yes-or-no field with yes', () => {
  assert.deepEqual(
    elicitationAcceptContent({
      requestedSchema: {
        type: 'object',
        properties: {
          confirm: { type: 'boolean' },
          notify: { type: 'boolean', default: false },
          scope: { type: 'string', enum: ['game', 'account'] },
          note: { type: 'string' },
        },
      },
    }),
    { confirm: true, notify: false, scope: 'game' },
  )
  assert.deepEqual(elicitationAcceptContent({ requestedSchema: undefined }), {})
  assert.deepEqual(elicitationResult({ decision: 'decline', content: { a: 1 } }), {
    action: 'decline',
    content: null,
  })
  assert.deepEqual(elicitationResult({ decision: 'acceptForSession' }), {
    action: 'accept',
    content: {},
  })
})
