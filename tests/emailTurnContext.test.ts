import assert from 'node:assert/strict'
import test from 'node:test'

import { toEmailMessage } from '../src/modules/email/core/emailOperations/utils/gmailMessages/gmailMessages'
import { getEmailTurnContext } from '../src/modules/email/core/getEmailTurnContext/getEmailTurnContext'

test('linked email context loads every reply again and includes the full text', async () => {
  const subject = { accountId: 'work', threadId: 'thread-1' }
  const firstBody = 'a'.repeat(64_000) + 'Original message ending'
  const readMessage = async (body: string) =>
    (
      await toEmailMessage({
        fullText: true,
        message: {
          id: 'message-1',
          threadId: subject.threadId,
          payload: {
            mimeType: 'text/plain',
            body: { data: Buffer.from(body).toString('base64url') },
          },
        },
      })
    ).message
  const messages = [await readMessage(firstBody)]
  const readThread: NonNullable<
    Parameters<typeof getEmailTurnContext>[0]['readThread']
  > = async (props) => {
    assert.deepEqual(props, { root: '/settings', ...subject, fullText: true })
    return { messages }
  }

  const first = await getEmailTurnContext({ root: '/settings', subject, readThread })
  assert.ok(first.context.includes(firstBody))
  messages.push(await readMessage('A new reply'))
  const next = await getEmailTurnContext({ root: '/settings', subject, readThread })
  assert.ok(next.context.includes(firstBody))
  assert.ok(next.context.includes('A new reply'))
  assert.ok(next.context.indexOf(firstBody) < next.context.indexOf('A new reply'))
})

test('an unavailable linked thread fails the turn with a clear error', async () => {
  await assert.rejects(
    getEmailTurnContext({
      root: '/settings',
      subject: { accountId: 'work', threadId: 'thread-1' },
      readThread: async () => {
        throw new Error('Unavailable')
      },
    }),
    /Could not load the linked email thread/,
  )
})
