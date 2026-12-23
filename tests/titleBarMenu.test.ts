import assert from 'node:assert/strict'
import test from 'node:test'
import { buildTitleBarMenu } from '../desktop/buildTitleBarMenu/buildTitleBarMenu'
import {
  TITLE_BAR_MENU_ACTIONS,
  resolveTitleBarMenuActions,
} from '../src/utils/host/titleBarMenuActions/titleBarMenuActions'
import {
  dispatchTitleBarMenuAction,
  subscribeTitleBarMenuAction,
} from '../src/utils/host/titleBarMenuBridge/titleBarMenuBridge'
import { phoneProjectId } from '../src/modules/phoneAccess/server/phoneProjectId/phoneProjectId'
import { phoneProjectUrl } from '../src/modules/phoneAccess/ui/PhoneProjectQrDialog/PhoneProjectQrDialog'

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

test('Open on Phone… is offered when phoneQr is enabled and triggers open-phone-qr', () => {
  const actions: string[] = []
  const menu = buildTitleBarMenu({
    agentsOpen: true,
    composerView: true,
    phoneQr: true,
    onAction: (action) => actions.push(action),
    onReload: () => undefined,
  })
  assert.ok(labels(menu.items).includes('Open on Phone…'))
  menu.items
    .find((item) => item.label === 'Open on Phone…')
    ?.click?.({} as never, undefined as never, undefined as never)
  assert.deepEqual(actions, ['open-phone-qr'])

  const withoutPhone = buildTitleBarMenu({
    agentsOpen: true,
    onAction: () => undefined,
    onReload: () => undefined,
  })
  assert.ok(!labels(withoutPhone.items).includes('Open on Phone…'))
})

test('phoneProjectUrl matches the server phoneProjectId for deep-linking into a project', async () => {
  const directory = '/Users/example/Dev/agent-center'
  const expectedId = phoneProjectId({ directory }).id
  const { projectId, url } = await phoneProjectUrl({
    baseUrl: 'https://mac.tailnet.ts.net:8443/',
    directory,
  })
  assert.equal(projectId, expectedId)
  assert.equal(url, `https://mac.tailnet.ts.net:8443/p/${expectedId}/#/`)
})

test('command palette mirrors every title bar menu option from the shared catalog', () => {
  const fullProjectState = {
    agentsOpen: true,
    pinned: false,
    composerView: false,
    panelTabs: true,
    phoneQr: true,
  }
  const { actions: menuActions } = resolveTitleBarMenuActions({
    state: fullProjectState,
    surface: 'menu',
  })
  const { actions: paletteActions } = resolveTitleBarMenuActions({
    state: fullProjectState,
    surface: 'command-palette',
  })
  assert.deepEqual(
    paletteActions.map((action) => action.id),
    TITLE_BAR_MENU_ACTIONS.map((action) => action.id).filter(
      (id) => id !== 'open-phone-app-on-mac',
    ),
  )
  assert.deepEqual(
    paletteActions.map((action) => action.label),
    menuActions.map((action) => action.label),
  )
  assert.deepEqual(
    paletteActions.map((action) => action.label),
    [
      'Hide Agents Sidebar',
      'Pin to Top',
      'Composer View',
      'Panel Tabs…',
      'Open on Phone…',
      'Agent Center Settings',
      'Reload',
    ],
  )
})

test('command palette reflects live toggle labels when pinned, collapsed, or in Composer View', () => {
  const { actions } = resolveTitleBarMenuActions({
    state: {
      agentsOpen: false,
      pinned: true,
      composerView: true,
      panelTabs: true,
      phoneQr: false,
    },
    surface: 'command-palette',
  })
  assert.deepEqual(
    actions.map((action) => ({ id: action.id, label: action.label })),
    [
      { id: 'toggle-agents', label: 'Show Agents Sidebar' },
      { id: 'toggle-pin', label: 'Unpin from Top' },
      { id: 'toggle-composer-view', label: 'Exit Composer View' },
      { id: 'open-app-settings', label: 'Agent Center Settings' },
      { id: 'reload', label: 'Reload' },
    ],
  )
})

test('Open Phone App on This Mac is a command palette entry on every desktop page', () => {
  const paletteIds = (state: Parameters<typeof resolveTitleBarMenuActions>[0]['state']) =>
    resolveTitleBarMenuActions({ state, surface: 'command-palette' }).actions.map(
      (action) => action.id,
    )
  assert.ok(paletteIds({ phoneApp: true }).includes('open-phone-app-on-mac'))
  assert.ok(
    paletteIds({ agentsOpen: true, phoneApp: true }).includes('open-phone-app-on-mac'),
  )
  assert.ok(!paletteIds({ agentsOpen: true }).includes('open-phone-app-on-mac'))
  const menu = buildTitleBarMenu({
    phoneApp: true,
    onAction: () => undefined,
    onReload: () => undefined,
  })
  assert.ok(!labels(menu.items).includes('Open Phone App on This Mac'))
})

test('titleBarMenuBridge delivers dispatched actions to subscribers and cleans up', () => {
  const received: string[] = []
  const { unsubscribe } = subscribeTitleBarMenuAction({
    onAction: (action) => received.push(action),
  })
  dispatchTitleBarMenuAction({ action: 'open-panel-tabs' })
  dispatchTitleBarMenuAction({ action: 'reload' })
  unsubscribe()
  dispatchTitleBarMenuAction({ action: 'toggle-pin' })
  assert.deepEqual(received, ['open-panel-tabs', 'reload'])
})
