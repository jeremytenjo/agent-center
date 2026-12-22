import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'
import { DockviewReact, themeDark } from 'dockview-react'
import 'dockview-react/dist/styles/dockview.css'
import '../../src/styles.css'
import { Tabs } from '../../src/components/ui/tabs'
import {
  PanelTabList,
  PanelTabTrigger,
} from '../../src/modules/workspace/ui/PanelTab/PanelTab'

test('sub tabs highlight the selected tab and leave the others clear', async () => {
  await render(
    <div className='dark' style={{ width: 600, height: 300 }}>
      <DockviewReact
        className='size-full agent-center-panel-tabs'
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

test('panel tabs show the selected tab as a bordered chip', async () => {
  await render(
    <div className='dark' style={{ width: 600, height: 300 }}>
      <DockviewReact
        className='size-full agent-center-panel-tabs'
        theme={themeDark}
        components={{ panel: () => <div>content</div> }}
        onReady={(event) => {
          event.api.addPanel({ id: 'first', component: 'panel', title: 'First' })
          event.api.addPanel({ id: 'second', component: 'panel', title: 'Second' })
        }}
      />
    </div>,
  )
  const style = (selector: string): CSSStyleDeclaration | null => {
    const tab = document.querySelector(selector)
    return tab ? getComputedStyle(tab) : null
  }
  await expect.poll(() => style('.dv-tab.dv-active-tab')).not.toBeNull()
  const active = style('.dv-tab.dv-active-tab')!
  const inactive = style('.dv-tab.dv-inactive-tab')!
  const token = (name: string): string => {
    const probe = document.createElement('div')
    probe.className = 'dark'
    probe.style.color = `var(${name})`
    document.body.append(probe)
    const value = getComputedStyle(probe).color
    probe.remove()
    return value
  }
  expect(active.backgroundColor).toBe(token('--popover'))
  expect(active.borderTopColor).toBe(token('--accent'))
  expect(active.borderTopWidth).toBe('1px')
  expect(active.borderTopLeftRadius).toBe('7px')
  expect(active.height).toBe('28px')
  expect(inactive.height).toBe('28px')
  const closeIcon = document.querySelector('.dv-active-tab .dv-default-tab-action svg')!
  expect(getComputedStyle(closeIcon).width).toBe('8px')
  expect(inactive.backgroundColor).toBe('rgba(0, 0, 0, 0)')
  expect(inactive.borderTopColor).toBe('rgba(0, 0, 0, 0)')
  expect(inactive.borderTopWidth).toBe('1px')
})

test('panel tab triggers outside Dockview match the panel tab look', async () => {
  await render(
    <div className='dark'>
      <Tabs defaultValue='posts'>
        <PanelTabList aria-label='Views'>
          <PanelTabTrigger value='posts'>Posts</PanelTabTrigger>
          <PanelTabTrigger value='opportunities'>Opportunities</PanelTabTrigger>
        </PanelTabList>
      </Tabs>
    </div>,
  )
  const style = (name: string): CSSStyleDeclaration =>
    getComputedStyle(document.querySelector(`[role=tab][data-state=${name}]`)!)
  const token = (name: string): string => {
    const probe = document.createElement('div')
    probe.className = 'dark'
    probe.style.color = `var(${name})`
    document.body.append(probe)
    const value = getComputedStyle(probe).color
    probe.remove()
    return value
  }
  const active = style('active')
  const inactive = style('inactive')
  expect(active.height).toBe('28px')
  expect(active.backgroundColor).toBe(token('--popover'))
  expect(active.borderTopColor).toBe(token('--accent'))
  expect(active.borderTopLeftRadius).toBe('7px')
  expect(inactive.backgroundColor).toBe('rgba(0, 0, 0, 0)')
})
