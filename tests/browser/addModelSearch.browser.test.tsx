import { expect, test, vi } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'
import { Popover } from 'radix-ui'
import { AddModelDropdown } from '../../src/pages/AgentModelsPage/AddModelDropdown/AddModelDropdown'

test('available models can be searched, focused and added with the keyboard', async () => {
  const onAdd = vi.fn()
  const models = [
    { id: 'sample-a', name: 'Sample A' },
    { id: 'sample-b', name: 'Sample B' },
  ]
  const screen = await render(
    <Popover.Root defaultOpen>
      <Popover.Trigger>Models</Popover.Trigger>
      <Popover.Content>
        <AddModelDropdown
          groups={[{ label: 'OpenAI', provider: 'openai', models: [] }]}
          available={{ OpenAI: models }}
          configuredModels={[]}
          errors={{}}
          importingKey={null}
          onAdd={onAdd}
        />
      </Popover.Content>
    </Popover.Root>,
  )
  const input = screen.getByRole('searchbox', { name: 'Search models' })
  await userEvent.type(input, 'Sample')
  await userEvent.keyboard('{ArrowDown}{ArrowDown}')
  await expect.element(screen.getByRole('button', { name: 'Sample B' })).toHaveFocus()
  await userEvent.keyboard('{Enter}')
  expect(onAdd).toHaveBeenCalledWith('OpenAI', models[1])
})
