import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'
import { PanelTabsMenu } from '../../src/app/shells/DesktopTitleBar/PanelTabsMenu/PanelTabsMenu'
import {
  publishPanelTabs,
  readHiddenPanels,
} from '../../src/utils/navigation/useHiddenPanels/useHiddenPanels'

test('the panel tab checklist stays open while tabs are toggled', async () => {
  window.localStorage.clear()
  publishPanelTabs([
    { id: 'main', label: 'Browser', locked: true },
    { id: 'notes', label: 'Notes' },
    { id: 'files', label: 'Files' },
  ])
  const screen = await render(
    <div className='relative'>
      <PanelTabsMenu open onOpenChange={() => {}} />
    </div>,
  )
  const notes = screen.getByRole('menuitemcheckbox', { name: 'Notes' })
  await expect.element(notes).toHaveAttribute('aria-checked', 'true')
  await notes.click()
  await expect.element(notes).toHaveAttribute('aria-checked', 'false')
  await screen.getByRole('menuitemcheckbox', { name: 'Files' }).click()
  expect(readHiddenPanels()).toEqual(['notes', 'files'])
  await expect
    .element(screen.getByRole('menuitemcheckbox', { name: 'Browser' }))
    .toHaveAttribute('data-disabled')
})
