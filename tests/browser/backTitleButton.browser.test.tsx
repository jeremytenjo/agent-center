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

test('does not truncate the heading title when the header has room, and truncates when narrow', async () => {
  const screen = await render(
    <div>
      <div className='flex w-[600px] items-center gap-2 px-4 py-2'>
        <BackTitleButton
          heading='h2'
          backLabel='Back to posts'
          title='Content Studio Settings'
          titleClassName='text-base font-semibold'
          onBack={() => {}}
        />
      </div>
      <div className='flex w-[120px] items-center gap-2 px-4 py-2'>
        <BackTitleButton
          heading='h2'
          backLabel='Back to posts'
          title='Content Studio Settings'
          titleClassName='text-base font-semibold'
          onBack={() => {}}
        />
      </div>
    </div>,
  )
  const [wideTitle, narrowTitle] = screen.getByText('Content Studio Settings').elements()
  expect(wideTitle.scrollWidth).toBeLessThanOrEqual(wideTitle.clientWidth)
  expect(narrowTitle.scrollWidth).toBeGreaterThan(narrowTitle.clientWidth)
})
