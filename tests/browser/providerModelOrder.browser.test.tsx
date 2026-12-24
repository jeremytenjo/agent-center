import { stubApi as mockApi, expectEveryRequestMocked } from './utils/stubApi'
import { afterEach, expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'
import { ProviderModelsList } from '../../src/pages/AgentModelsPage/ProviderModelsList/ProviderModelsList'
import { AgentModelsPage } from '../../src/pages/AgentModelsPage/AgentModelsPage'
import { AgentModelSelect } from '../../src/modules/providers/ui/AgentModelSelect/AgentModelSelect'
import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '../../src/schemas/agentModel.schema'

const model = (id: string): AgentModelSummary => ({
  id,
  label: id.toUpperCase(),
  shortName: id.toUpperCase(),
  description: '',
  provider: 'custom',
  providerName: 'Example',
  model: id,
  runtime: 'codex',
  auth: { type: 'cli' },
  command: null,
  efforts: ['medium'],
  defaultEffort: 'medium',
  enabled: true,
  hasApiKey: false,
  ready: true,
  commandAvailable: true,
  resolvedCommand: 'codex',
})
const initialSettings = (): AgentModelSettingsView => ({
  codexAccountId: null,
  claudeAccount: 'machine',
  configuredProviders: ['Example'],
  defaultModelId: 'b',
  defaultEffort: 'medium',
  commitMessageModelId: 'b',
  commitMessageEffort: 'medium',
  guideModelId: 'b',
  guideEffort: 'medium',
  planningModelId: 'b',
  planningEffort: 'medium',
  providerDefaults: { Example: 'b' },
  typeDefaults: {},
  models: ['a', 'b', 'c', 'd'].map(model),
})

afterEach(() => vi.unstubAllGlobals())

test('drag and menu reorder the models, and changing default pins it first', async () => {
  const settings = initialSettings()
  const orders: string[][] = []
  mockApi(async ({ url: input, init }) => {
    if (input === '/gateway/capabilities') return new Response('<!doctype html>')
    const path = new URL(input, location.origin).pathname
    if (path === '/api/agent-models/provider/reorder') {
      const { modelIds } = JSON.parse(String(init?.body)) as { modelIds: string[] }
      orders.push(modelIds)
      settings.models = modelIds.map(model)
      return Response.json(settings)
    }
    if (path === '/api/agent-models/c/provider-default') {
      settings.providerDefaults.Example = 'c'
      return Response.json(settings)
    }
    if (path === '/api/agent-models') return Response.json(settings)
    if (path === '/api/agent-models/available')
      return Response.json({ providers: {}, errors: {} })
    if (path === '/api/agent-types') return Response.json({ types: [] })
    if (path === '/api/provider-source')
      return Response.json({
        scope: 'project',
        source: { type: 'own' },
        providerRoot: '/example',
        overriddenDefaults: [],
      })
  })
  const screen = await render(<AgentModelsPage />)
  const rows = screen.getByRole('list', { name: 'Models' }).getByRole('listitem')
  const labels = () =>
    rows
      .elements()
      .map((row) =>
        row
          .querySelector('button[aria-label^="Actions for"]')
          ?.getAttribute('aria-label'),
      )
  await expect
    .poll(labels)
    .toEqual(['Actions for B', 'Actions for A', 'Actions for C', 'Actions for D'])
  await expect.element(rows.first().getByText('Default')).toBeVisible()
  await screen.getByTitle('Drag to reorder D').dropTo(rows.nth(1), { steps: 12 })
  await expect
    .poll(labels)
    .toEqual(['Actions for B', 'Actions for D', 'Actions for A', 'Actions for C'])
  expect(orders).toEqual([['b', 'd', 'a', 'c']])

  await screen.getByRole('button', { name: 'Actions for D' }).click()
  await expect
    .element(screen.getByRole('menuitem', { name: 'Move up' }))
    .toHaveAttribute('aria-disabled', 'true')
  await screen.getByRole('menuitem', { name: 'Move down' }).click()
  await expect
    .poll(labels)
    .toEqual(['Actions for B', 'Actions for A', 'Actions for D', 'Actions for C'])
  expect(orders.at(-1)).toEqual(['b', 'a', 'd', 'c'])

  await screen.getByRole('combobox', { name: 'Default model for Example' }).click()
  await screen.getByRole('option', { name: 'C', exact: true }).click()
  await expect
    .poll(labels)
    .toEqual(['Actions for C', 'Actions for B', 'Actions for A', 'Actions for D'])
  await expect.element(rows.first().getByText('Default')).toBeVisible()
  await screen.getByRole('button', { name: 'Actions for C' }).click()
  await expect
    .element(screen.getByRole('menuitem', { name: 'Move up' }))
    .not.toBeInTheDocument()
  await userEvent.keyboard('{Escape}')
})

test('model drag handles also reorder with the keyboard', async () => {
  const onReorder = vi.fn()
  const screen = await render(
    <ProviderModelsList
      models={['b', 'a', 'c', 'd'].map(model)}
      defaultId='b'
      busy={false}
      canDelete
      onEdit={() => {}}
      onDelete={() => {}}
      onReorder={onReorder}
    />,
  )
  const handle = screen.getByRole('button', { name: 'Drag to reorder D' })
  const element = handle.element() as HTMLElement
  element.focus()
  await expect.element(handle).toHaveFocus()
  await userEvent.keyboard('{Enter}')
  await expect.element(handle).toHaveAttribute('aria-grabbed', 'true')
  await userEvent.keyboard('{ArrowUp}')
  await expect
    .poll(() =>
      document
        .querySelector('li:has(button[aria-label="Actions for C"])')
        ?.classList.contains('bg-accent/60'),
    )
    .toBe(true)
  await userEvent.keyboard('{Enter}')
  await expect.poll(() => onReorder.mock.calls.length).toBe(1)
  expect(onReorder).toHaveBeenCalledWith(['b', 'a', 'd', 'c'])
})

test('the conversation model picker pins the provider default above custom order', async () => {
  const settings = initialSettings()
  const screen = await render(
    <AgentModelSelect
      models={settings.models}
      defaultModelId='b'
      modelId='a'
      providerDefaults={settings.providerDefaults}
      onChange={() => {}}
    />,
  )
  await screen.getByRole('button', { name: /Model: A/ }).click()
  const options = screen.getByRole('option')
  await expect.element(options.first()).toHaveAttribute('title', 'B')
  expect(options.elements().map((option) => option.getAttribute('title'))).toEqual([
    'B',
    'A',
    'C',
    'D',
  ])
  await screen.getByRole('combobox', { name: 'Search models' }).fill('Example')
  await expect.element(options.first()).toHaveAttribute('title', 'B')
})

afterEach(expectEveryRequestMocked)
