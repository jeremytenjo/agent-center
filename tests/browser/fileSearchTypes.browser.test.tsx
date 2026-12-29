import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'
import { SWRConfig } from 'swr'

import { FileSearch } from '../../src/modules/workspace/ui/FileSearch/FileSearch'
import { expectEveryRequestMocked, stubApi } from './utils/stubApi'

afterEach(expectEveryRequestMocked)

const files = [
  'src/components/ComposerInput.tsx',
  'src/core/composer/composerItems.ts',
  'src/lib/composerFocus/composerFocus.ts',
  'docs/composer.md',
]

test('file search narrows results to the file type chosen from its chips', async () => {
  stubApi(async ({ url }) => {
    if (url.startsWith('/api/project/file-search'))
      return Response.json({ files, truncated: false })
    return undefined
  })
  const onSelect = vi.fn()
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <FileSearch open onOpenChange={() => undefined} onSelect={onSelect} />
    </SWRConfig>,
  )
  const search = screen.getByRole('combobox', { name: 'Search files' })
  await userEvent.type(search, 'composer')
  const types = screen.getByRole('group', { name: 'File types' })
  await expect.element(types.getByRole('button', { name: '.ts 2' })).toBeVisible()
  await expect
    .element(types.getByRole('button', { name: 'All' }))
    .toHaveAttribute('aria-pressed', 'true')

  await types.getByRole('button', { name: '.tsx 1' }).click()
  const list = screen.getByRole('listbox', { name: 'Files' })
  await expect
    .element(list.getByRole('option'))
    .toHaveAttribute('title', 'src/components/ComposerInput.tsx')
  // The chip keeps the keyboard in the search, so Enter opens the one result.
  await expect.element(search).toHaveFocus()
  await userEvent.keyboard('{Enter}')
  expect(onSelect).toHaveBeenCalledWith('src/components/ComposerInput.tsx')
})

test('choosing the active type again shows every type', async () => {
  stubApi(async ({ url }) => {
    if (url.startsWith('/api/project/file-search'))
      return Response.json({ files, truncated: false })
    return undefined
  })
  const screen = await render(
    <SWRConfig value={{ provider: () => new Map() }}>
      <FileSearch open onOpenChange={() => undefined} onSelect={() => undefined} />
    </SWRConfig>,
  )
  const types = screen.getByRole('group', { name: 'File types' })
  const md = types.getByRole('button', { name: '.md 1' })
  await md.click()
  await expect
    .element(screen.getByRole('option'))
    .toHaveAttribute('title', 'docs/composer.md')
  await md.click()
  await expect.element(md).toHaveAttribute('aria-pressed', 'false')
  await expect.poll(() => screen.getByRole('option').elements().length).toBe(4)
})
