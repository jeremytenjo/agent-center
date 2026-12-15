import assert from 'node:assert/strict'
import test from 'node:test'
import { buildTitleBarMenu } from '../desktop/buildTitleBarMenu/buildTitleBarMenu'

function labels(items: ReturnType<typeof buildTitleBarMenu>['items']): string[] {
  return items.flatMap((item) => (item.label ? [item.label] : []))
}

test('Composer View is offered on project pages until it is enabled', () => {
  const actions: string[] = []
  const onAction = (action: string) => actions.push(action)
  const onReload = () => undefined

  const off = buildTitleBarMenu({ agentsOpen: true, onAction, onReload })
  assert.ok(labels(off.items).includes('Composer View'))
  off.items
    .find((item) => item.label === 'Composer View')
    ?.click?.({} as never, undefined as never, undefined as never)
  assert.deepEqual(actions, ['toggle-composer-view'])

  const on = buildTitleBarMenu({
    agentsOpen: true,
    composerView: true,
    onAction,
    onReload,
  })
  assert.ok(!labels(on.items).includes('Composer View'))
})

test('Composer View is not offered outside a project page', () => {
  const menu = buildTitleBarMenu({
    onAction: () => undefined,
    onReload: () => undefined,
  })
  assert.ok(!labels(menu.items).includes('Composer View'))
})

test('Panel Tabs… opens the in-page checklist on project pages', () => {
  const actions: string[] = []
  const menu = buildTitleBarMenu({
    agentsOpen: true,
    panelTabs: true,
    onAction: (action) => actions.push(action),
    onReload: () => undefined,
  })
  menu.items
    .find((item) => item.label === 'Panel Tabs…')
    ?.click?.({} as never, undefined as never, undefined as never)
  assert.deepEqual(actions, ['open-panel-tabs'])
})

test('Panel Tabs… is not offered in Composer View or outside a project', () => {
  const run = (state: Parameters<typeof buildTitleBarMenu>[0]) =>
    labels(buildTitleBarMenu(state).items)
  const noop = { onAction: () => undefined, onReload: () => undefined }
  assert.ok(!run({ panelTabs: true, ...noop }).includes('Panel Tabs…'))
  assert.ok(
    !run({ agentsOpen: true, composerView: true, panelTabs: true, ...noop }).includes(
      'Panel Tabs…',
    ),
  )
})
