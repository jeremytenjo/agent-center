import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import { ComposerInput } from '../../src/modules/conversations/ui/ComposerInput/ComposerInput'

/** An auto-focused composer next to an open dialog, as the title bar popovers render. */
function Harness(props: { disabled: boolean }) {
  return (
    <div className='flex w-[480px] flex-col gap-2 p-4'>
      <ComposerInput
        value=''
        onChange={() => undefined}
        onCommand={() => undefined}
        ariaLabel='Message agent'
        disabled={props.disabled}
        autoFocus
      />
      <div role='dialog' aria-label='Notifications'>
        <button type='button'>Archive all</button>
      </div>
    </div>
  )
}

test('a re-enabled composer takes focus when nothing else holds it', async () => {
  const screen = await render(<Harness disabled />)
  const input = screen.getByRole('textbox', { name: 'Message agent' })
  await expect.element(input).not.toHaveFocus()
  await screen.rerender(<Harness disabled={false} />)
  await expect.element(input).toHaveFocus()
})

test('a re-enabled composer leaves focus in an open dialog', async () => {
  const screen = await render(<Harness disabled />)
  const dialogButton = screen.getByRole('button', { name: 'Archive all' })
  ;(dialogButton.element() as HTMLButtonElement).focus()
  await expect.element(dialogButton).toHaveFocus()
  await screen.rerender(<Harness disabled={false} />)
  await expect.element(dialogButton).toHaveFocus()
  await expect
    .element(screen.getByRole('textbox', { name: 'Message agent' }))
    .not.toHaveFocus()
})
