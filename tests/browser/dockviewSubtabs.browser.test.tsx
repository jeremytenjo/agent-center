import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'
import { DockviewReact, themeDark } from 'dockview-react'
import 'dockview-react/dist/styles/dockview.css'
import '../../src/styles.css'

test('sub tabs highlight the selected tab and leave the others clear', async () => {
  await render(
    <div className='dark' style={{ width: 600, height: 300 }}>
      <DockviewReact
        className='size-full agent-center-subtabs'
        theme={themeDark}
        components={{ panel: () => <div>content</div> }}
        onReady={(event) => {
          event.api.addPanel({ id: 'first', component: 'panel', title: 'First' })
          event.api.addPanel({ id: 'second', component: 'panel', title: 'Second' })
        }}
      />
    </div>,
  )
  const background = (selector: string): string => {
    const tab = document.querySelector(selector)
    return tab ? getComputedStyle(tab).backgroundColor : ''
  }
  await expect.poll(() => background('.dv-tab.dv-active-tab')).not.toBe('')
  expect(background('.dv-tab.dv-inactive-tab')).toBe('rgba(0, 0, 0, 0)')
  expect(background('.dv-tab.dv-active-tab')).not.toBe('rgba(0, 0, 0, 0)')
  expect(background('.dv-tab.dv-active-tab')).not.toBe(
    getComputedStyle(document.body).backgroundColor,
  )
})
