import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'
import { DockviewReact, themeDark, type DockviewApi } from 'dockview-react'
import 'dockview-react/dist/styles/dockview.css'
import {
  alignPinnedTabs,
  keepPinnedTabsLeft,
} from '../../src/pages/WorkspacePage/utils/alignPinnedTabs/alignPinnedTabs'
import { togglePinned } from '../../src/pages/WorkspacePage/utils/workspaceDockTabs/workspaceDockTabs'

async function renderDock(ids: string[]): Promise<DockviewApi> {
  let api: DockviewApi | null = null
  await render(
    <div style={{ width: 800, height: 300 }}>
      <DockviewReact
        theme={themeDark}
        components={{ panel: () => <div>content</div> }}
        onReady={(event) => {
          for (const id of ids) event.api.addPanel({ id, component: 'panel', title: id })
          api = event.api
        }}
      />
    </div>,
  )
  await expect.poll(() => api).not.toBeNull()
  return api!
}

const order = (api: DockviewApi): string[] =>
  api.groups[0]!.panels.map((panel) => panel.id)
const panel = (api: DockviewApi, id: string) => api.getPanel(id)!

test('pinning a tab moves it after the pinned tabs, and unpinning leads the rest', async () => {
  const api = await renderDock(['a', 'b', 'c', 'd'])
  panel(api, 'b').api.setActive()
  togglePinned({ api, panel: panel(api, 'c') })
  expect(order(api)).toEqual(['c', 'a', 'b', 'd'])
  togglePinned({ api, panel: panel(api, 'd') })
  expect(order(api)).toEqual(['c', 'd', 'a', 'b'])
  togglePinned({ api, panel: panel(api, 'c') })
  expect(order(api)).toEqual(['d', 'c', 'a', 'b'])
  expect(api.activePanel?.id).toBe('b')
})

test('the project tab and pinned tabs stay first after a move or a restored layout', async () => {
  const api = await renderDock(['a', 'project', 'b', 'c'])
  panel(api, 'c').api.updateParameters({ pinned: true })
  alignPinnedTabs({ api })
  expect(order(api)).toEqual(['project', 'c', 'a', 'b'])
  keepPinnedTabsLeft({ api })
  panel(api, 'a').api.moveTo({ group: api.groups[0]!, position: 'center', index: 0 })
  expect(order(api)).toEqual(['project', 'c', 'a', 'b'])
})
