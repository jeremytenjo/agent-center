import { afterEach, expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import { useAgentCenterBrowserLinks } from '../../src/utils/navigation/useAgentCenterBrowserLinks/useAgentCenterBrowserLinks'

const opened: string[] = []

afterEach(() => {
  opened.length = 0
})

function Page() {
  useAgentCenterBrowserLinks({
    open: ({ url }) => {
      opened.push(url)
      return { handled: true }
    },
  })
  return (
    <div className='flex flex-col gap-2 p-4'>
      <a href='https://x.com/agentcenter/status/1' target='_blank' rel='noreferrer'>
        View post
      </a>
      <a href='/api/project/media?path=a.pdf' target='_blank' rel='noreferrer'>
        Open attachment
      </a>
      <a href='https://example.com/docs'>Same tab</a>
      <a
        href='https://example.com/handled'
        target='_blank'
        rel='noreferrer'
        onClick={(event) => event.preventDefault()}
      >
        Handled link
      </a>
    </div>
  )
}

test('links to other sites that open a new tab go to the Agent Center browser', async () => {
  const screen = await render(<Page />)
  await screen.getByRole('link', { name: 'View post' }).click()
  expect(opened).toEqual(['https://x.com/agentcenter/status/1'])
})

test('app files, same-tab links and links a handler took keep their behavior', async () => {
  const screen = await render(<Page />)
  const stop = (event: Event) => event.preventDefault()
  // Keep the test page from navigating when a link is left alone.
  document.addEventListener('click', stop)
  try {
    await screen.getByRole('link', { name: 'Open attachment' }).click()
    await screen.getByRole('link', { name: 'Same tab' }).click()
    await screen.getByRole('link', { name: 'Handled link' }).click()
  } finally {
    document.removeEventListener('click', stop)
  }
  expect(opened).toEqual([])
})
