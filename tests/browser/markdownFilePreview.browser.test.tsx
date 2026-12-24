import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { SWRConfig } from 'swr'

import { stubApi, expectEveryRequestMocked } from './utils/stubApi'
import { MarkdownFilePreview } from '../../src/pages/WorkspacePage/FilePanel/MarkdownFilePreview/MarkdownFilePreview'

afterEach(() => {
  expectEveryRequestMocked()
  vi.unstubAllGlobals()
})

test('a Markdown preview renders the saved file without its front matter', async () => {
  stubApi(async ({ url }) => {
    if (url.startsWith('/api/project/file?'))
      return Response.json({
        text: '---\nstatus: approved\n---\n# M0.3 plan\n\n- **Pure Luau tests**\n',
        version: 'v1',
      })
    if (url.startsWith('/api/project/files?')) return Response.json({ entries: [] })
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <MarkdownFilePreview path='plans/M0.3.md' unsaved />
    </SWRConfig>,
  )
  await expect.element(screen.getByRole('heading', { name: 'M0.3 plan' })).toBeVisible()
  await expect.element(screen.getByText('Pure Luau tests')).toBeVisible()
  expect(screen.getByText('status: approved').elements()).toHaveLength(0)
  await expect
    .element(
      screen.getByText(
        'This preview shows the saved file. Save to see your latest edits.',
      ),
    )
    .toBeVisible()
})
