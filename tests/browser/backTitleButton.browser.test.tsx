import { afterEach, expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import { BackTitleButton } from '../../src/components/ui/BackTitleButton/BackTitleButton'
import { expectEveryRequestMocked } from './utils/stubApi'

afterEach(expectEveryRequestMocked)

test('the title goes back as well as the arrow, inside its heading', async () => {
  let backs = 0
  const screen = await render(
    <BackTitleButton
      heading='h2'
      backLabel='Back to posts'
      title='Content Studio Settings'
      onBack={() => {
        backs += 1
      }}
    />,
  )
  const button = screen.getByRole('button', {
    name: 'Back to posts: Content Studio Settings',
  })
  await expect.element(button).toBeVisible()
  await expect
    .element(
      screen.getByRole('heading', { name: 'Content Studio Settings', exact: true }),
    )
    .toBeVisible()
  await screen.getByText('Content Studio Settings').click()
  expect(backs).toBe(1)
})
