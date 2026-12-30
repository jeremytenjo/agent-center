import { useState } from 'react'
import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import {
  ModelFallbackList,
  type ModelFallback,
} from '../../src/modules/providers/ui/ModelFallbackList/ModelFallbackList'
import type { AgentModelSummary } from '../../src/schemas/agentModel.schema'

const model = (
  id: string,
  extra: Partial<AgentModelSummary> = {},
): AgentModelSummary => ({
  id,
  label: id.toUpperCase(),
  shortName: id.toUpperCase(),
  description: '',
  provider: 'custom',
  providerName: `Provider ${id}`,
  model: id,
  runtime: 'codex',
  auth: { type: 'cli' },
  command: null,
  efforts: ['low', 'medium', 'high'],
  defaultEffort: 'medium',
  enabled: true,
  hasApiKey: false,
  ready: true,
  commandAvailable: true,
  resolvedCommand: 'codex',
  ...extra,
})

const models = [model('a'), model('b'), model('c'), model('d', { ready: false })]

function Harness(props: {
  initial: ModelFallback[]
  onChange: (next: ModelFallback[]) => void
}) {
  const [value, setValue] = useState(props.initial)
  return (
    <ModelFallbackList
      label='Fallback models'
      models={models}
      primaryModelId='a'
      value={value}
      onChange={(next) => {
        props.onChange(next)
        setValue(next)
      }}
    />
  )
}

const rowModels = (screen: Awaited<ReturnType<typeof render>>) =>
  screen
    .getByRole('list', { name: 'Fallback models' })
    .getByRole('listitem')
    .elements()
    .map((row) =>
      row.querySelector('button[aria-label^="Remove"]')?.getAttribute('aria-label'),
    )

test('adds fallbacks without the primary model, reorders by drag and removes them', async () => {
  const onChange = vi.fn()
  const screen = await render(<Harness initial={[]} onChange={onChange} />)
  await expect.element(screen.getByRole('list')).not.toBeInTheDocument()

  const add = screen.getByRole('button', { name: 'Add fallback model' })
  await add.click()
  await add.click()
  await add.click()
  expect(onChange).toHaveBeenLastCalledWith([
    { modelId: 'b', effort: 'medium' },
    { modelId: 'c', effort: 'medium' },
    { modelId: 'd', effort: 'medium' },
  ])
  await expect.element(add).toBeDisabled()
  await expect.poll(() => rowModels(screen)).toEqual(['Remove B', 'Remove C', 'Remove D'])
  await expect.element(screen.getByText('Needs setup')).toBeVisible()

  const rows = screen.getByRole('list', { name: 'Fallback models' }).getByRole('listitem')
  await screen.getByTitle('Drag to reorder D').dropTo(rows.first(), { steps: 12 })
  await expect.poll(() => rowModels(screen)).toEqual(['Remove D', 'Remove B', 'Remove C'])

  await screen.getByRole('combobox', { name: 'Fallback 2 effort' }).click()
  await screen.getByRole('option', { name: 'High' }).click()
  expect(onChange).toHaveBeenLastCalledWith([
    { modelId: 'd', effort: 'medium' },
    { modelId: 'b', effort: 'high' },
    { modelId: 'c', effort: 'medium' },
  ])

  await screen.getByRole('button', { name: 'Remove D' }).click()
  await expect.poll(() => rowModels(screen)).toEqual(['Remove B', 'Remove C'])
  await expect.element(add).toBeEnabled()
})

test('a row offers its own model and the unused ones, never the primary, and filters them', async () => {
  const onChange = vi.fn()
  const screen = await render(
    <Harness
      initial={[
        { modelId: 'b', effort: 'low' },
        { modelId: 'c', effort: 'high' },
      ]}
      onChange={onChange}
    />,
  )
  await screen.getByRole('combobox', { name: 'Fallback 1 model' }).click()
  const options = screen.getByRole('option')
  await expect
    .poll(() => options.elements().map((option) => option.textContent))
    .toEqual(['BProvider b', 'DProvider d'])
  await screen.getByRole('combobox', { name: 'Filter models' }).fill('provider d')
  await expect
    .poll(() => options.elements().map((option) => option.textContent))
    .toEqual(['DProvider d'])
  await screen.getByRole('option', { name: /^D/ }).click()
  expect(onChange).toHaveBeenLastCalledWith([
    { modelId: 'd', effort: 'low' },
    { modelId: 'c', effort: 'high' },
  ])
})
