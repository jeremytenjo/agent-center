import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'
import { userEvent } from 'vitest/browser'

import {
  commandBarFilter,
  CommandBarSearchInput,
  CommandBarWebSearchEmpty,
  CommandBarWebSearchGroup,
} from '../../src/app/shells/CommandBar/CommandBarWebSearch/CommandBarWebSearch'
import {
  Command,
  CommandGroup,
  CommandItem,
  CommandList,
} from '../../src/components/ui/command'

function renderCommandPalette(props: {
  onSearchWeb: (input: { query: string }) => void
}) {
  return render(
    <Command loop filter={commandBarFilter}>
      <CommandBarSearchInput />
      <CommandList>
        <CommandBarWebSearchEmpty />
        <CommandGroup heading='Posts'>
          <CommandItem value="Building a native macOS video player because QuickTime won't play MKV">
            Building a native macOS video player because QuickTime won&apos;t play MKV
          </CommandItem>
        </CommandGroup>
        <CommandBarWebSearchGroup onSearchWeb={props.onSearchWeb} />
      </CommandList>
    </Command>,
  )
}

test('shows Search Google at the bottom even when commands match, and triggers on click or Enter', async () => {
  const searched: string[] = []
  const screen = await renderCommandPalette({
    onSearchWeb: ({ query }) => searched.push(query),
  })

  const input = screen.getByPlaceholder('Type a command, post, or tab…')
  // Empty query hides the Google search option.
  await expect.element(screen.getByText(/Search Google for/)).not.toBeInTheDocument()

  // Query that matches a command still shows Search Google at the very bottom.
  await userEvent.fill(input, 'video')
  await expect
    .element(screen.getByText(/Building a native macOS video player/))
    .toBeVisible()
  await expect.element(screen.getByText(/Search Google for/)).toBeVisible()

  const options = Array.from(document.querySelectorAll('[cmdk-item=""]'))
  expect(options.length).toBe(2)
  expect(options[0]?.textContent).toContain('Building a native macOS video player')
  expect(options[1]?.textContent).toContain('Search Google for')

  await userEvent.click(screen.getByText(/Search Google for/))
  expect(searched).toEqual(['video'])

  // Query with no matching commands auto-selects Search Google so Enter runs it.
  await userEvent.clear(input)
  await userEvent.fill(input, 'digger moviefas')
  await expect.element(screen.getByText(/Search Google for/)).toBeVisible()
  await userEvent.keyboard('{Enter}')
  expect(searched).toEqual(['video', 'digger moviefas'])
})
