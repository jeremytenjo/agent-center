import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { page, userEvent } from 'vitest/browser'

import { AgentComposer } from '../../src/modules/conversations/ui/AgentComposer/AgentComposer'
import type { ComposerCommand } from '../../src/modules/conversations/ui/ComposerInput/ComposerInput'

type Handlers = {
  onSend: (value: string) => void
  onCommand: (command: ComposerCommand) => void
  onStop: () => void
  onAddAttachments: (files: File[]) => void
}

/** The composer as a conversation uses it: it owns the draft and attachments. */
function Composer(props: {
  handlers: Handlers
  running?: boolean
  sendDisabled?: boolean
}) {
  const [value, setValue] = useState('')
  const [attachments, setAttachments] = useState<File[]>([])
  return (
    <div className='w-[480px] p-4'>
      <AgentComposer
        variant='compact'
        value={value}
        onChange={setValue}
        onCommand={props.handlers.onCommand}
        attachments={attachments}
        onAddAttachments={(files) => {
          props.handlers.onAddAttachments(files)
          setAttachments((current) => [...current, ...files])
        }}
        onRemoveAttachment={(index) =>
          setAttachments((current) => current.filter((_, item) => item !== index))
        }
        onReplaceAttachment={() => undefined}
        onSend={() => {
          props.handlers.onSend(value)
          setValue('')
        }}
        sendDisabled={
          Boolean(props.sendDisabled) || (!value.trim() && attachments.length === 0)
        }
        stopAvailable={Boolean(props.running)}
        onStop={props.handlers.onStop}
        ariaLabel='Message this agent'
      />
    </div>
  )
}

async function renderComposer(props: { running?: boolean; sendDisabled?: boolean } = {}) {
  const handlers: Handlers = {
    onSend: vi.fn(),
    onCommand: vi.fn(),
    onStop: vi.fn(),
    onAddAttachments: vi.fn(),
  }
  const screen = await render(<Composer handlers={handlers} {...props} />)
  const input = screen.getByRole('textbox', { name: 'Message this agent' })
  await input.click()
  return { screen, input, handlers }
}

test('Enter sends the message and Shift+Enter starts a new line', async () => {
  const { input, handlers } = await renderComposer()
  await userEvent.keyboard('First line{Shift>}{Enter}{/Shift}second line')
  await expect.element(input).toHaveValue('First line\nsecond line')
  expect(handlers.onSend).not.toHaveBeenCalled()
  await userEvent.keyboard('{Enter}')
  expect(handlers.onSend).toHaveBeenCalledWith('First line\nsecond line')
  await expect.element(input).toHaveValue('')
})

test('phone composer attaches through the one Attach files button, without a camera button', async () => {
  await page.viewport(390, 844)
  try {
    const { screen } = await renderComposer()
    await expect
      .element(screen.getByRole('button', { name: 'Attach files' }))
      .toBeVisible()
    await expect
      .element(screen.getByRole('button', { name: 'Take photo' }))
      .not.toBeInTheDocument()
  } finally {
    await page.viewport(1280, 800)
  }
})

test('Enter picks the open suggestion instead of sending', async () => {
  const { screen, input, handlers } = await renderComposer()
  await userEvent.keyboard('/cle')
  await expect.element(screen.getByRole('option', { name: /\/clear/ })).toBeVisible()
  await userEvent.keyboard('{Enter}')
  expect(handlers.onCommand).toHaveBeenCalledWith('clear')
  expect(handlers.onSend).not.toHaveBeenCalled()
  await expect.element(input).toHaveValue('')
})

test('Enter does nothing while sending is not allowed', async () => {
  const { handlers } = await renderComposer({ sendDisabled: true })
  await userEvent.keyboard('Hello{Enter}')
  expect(handlers.onSend).not.toHaveBeenCalled()
})

test('Escape stops a running agent only when the draft is empty', async () => {
  const { handlers } = await renderComposer({ running: true })
  await userEvent.keyboard('half a thought{Escape}')
  expect(handlers.onStop).not.toHaveBeenCalled()
  await userEvent.keyboard('{Control>}a{/Control}{Meta>}a{/Meta}{Backspace}{Escape}')
  expect(handlers.onStop).toHaveBeenCalledTimes(1)
})

test('pasting an image attaches it to the message', async () => {
  const { screen, input, handlers } = await renderComposer()
  const png = Uint8Array.from(
    atob(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    ),
    (char) => char.charCodeAt(0),
  )
  const data = new DataTransfer()
  data.items.add(new File([png], '', { type: 'image/png' }))
  input.element().dispatchEvent(
    new ClipboardEvent('paste', {
      clipboardData: data,
      bubbles: true,
      cancelable: true,
    }),
  )
  await expect.poll(() => vi.mocked(handlers.onAddAttachments).mock.calls.length).toBe(1)
  const [files] = vi.mocked(handlers.onAddAttachments).mock.calls[0]!
  expect(files[0]?.name).toMatch(/^pasted-\d+-1\.png$/)
  // The message can now be sent with only the image.
  await expect.element(screen.getByRole('button', { name: 'Send message' })).toBeEnabled()
})

test('dropping a file onto the composer attaches it and highlights the drop target', async () => {
  const { screen, input, handlers } = await renderComposer()
  const form = input.element().closest('form')!
  const data = new DataTransfer()
  data.items.add(new File(['hello'], 'notes.txt', { type: 'text/plain' }))
  const fire = (type: string): boolean =>
    form.dispatchEvent(
      new DragEvent(type, { dataTransfer: data, bubbles: true, cancelable: true }),
    )
  fire('dragenter')
  await expect.poll(() => form.dataset.dragging).toBe('true')
  // Accepting dragover is what lets the browser drop here instead of opening the file.
  expect(fire('dragover')).toBe(false)
  expect(fire('drop')).toBe(false)
  await expect.poll(() => vi.mocked(handlers.onAddAttachments).mock.calls.length).toBe(1)
  const [files] = vi.mocked(handlers.onAddAttachments).mock.calls[0]!
  expect(files[0]?.name).toBe('notes.txt')
  await expect.poll(() => form.dataset.dragging).toBeUndefined()
  await expect.element(screen.getByRole('button', { name: 'Send message' })).toBeEnabled()
})

test('a dropped empty file is ignored', async () => {
  const { input, handlers } = await renderComposer()
  const form = input.element().closest('form')!
  const data = new DataTransfer()
  data.items.add(new File([], 'promised.png', { type: 'image/png' }))
  form.dispatchEvent(
    new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true }),
  )
  await new Promise((resolve) => setTimeout(resolve, 50))
  expect(handlers.onAddAttachments).not.toHaveBeenCalled()
})
