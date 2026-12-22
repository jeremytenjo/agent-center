import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import { useOptimisticMessages } from '../../src/modules/conversations/lib/useOptimisticMessages/useOptimisticMessages'

let actions: ReturnType<typeof useOptimisticMessages> | null = null

function Pane(props: { storeKey?: string }) {
  const optimistic = useOptimisticMessages({
    recorded: [],
    ...(props.storeKey ? { storeKey: props.storeKey } : {}),
  })
  actions = optimistic
  return (
    <ul>
      {optimistic.messages.map((message) => (
        <li key={message.id}>
          {message.text}
          {message.failed ? ` (failed: ${message.failed})` : ''}
        </li>
      ))}
    </ul>
  )
}

test('a send in flight is still shown after the pane closes and opens again', async () => {
  const first = await render(<Pane storeKey='project:in-flight' />)
  const id = actions!.append({ text: 'Show me alternatives' })
  await expect.element(first.getByText('Show me alternatives')).toBeVisible()
  const { markFailed } = actions!
  await first.unmount()

  // The request fails while nothing is mounted; reopening shows the failure.
  markFailed(id, 'The conversation request failed.')
  const second = await render(<Pane storeKey='project:in-flight' />)
  await expect
    .element(
      second.getByText('Show me alternatives (failed: The conversation request failed.)'),
    )
    .toBeVisible()
  actions!.remove(id)
  await expect.element(second.getByText('Show me alternatives')).not.toBeInTheDocument()
})

test('without a store key the messages stay local to the mount', async () => {
  const first = await render(<Pane />)
  actions!.append({ text: 'Local only' })
  await expect.element(first.getByText('Local only')).toBeVisible()
  await first.unmount()
  const second = await render(<Pane />)
  await expect.element(second.getByText('Local only')).not.toBeInTheDocument()
})
