import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'
import { StrictMode, useState } from 'react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../src/components/ui/select'

function Harness() {
  const [value, setValue] = useState('alpha')
  return (
    <Select value={value} onValueChange={setValue}>
      <SelectTrigger aria-label='Letter'>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value='alpha'>Alpha</SelectItem>
        <SelectItem value='beta'>Beta</SelectItem>
      </SelectContent>
    </Select>
  )
}

const listOpacity = () => {
  const content = document.querySelector<HTMLElement>('[data-slot=select-content]')
  return content ? getComputedStyle(content).opacity : null
}

// Development builds render under StrictMode, which attaches the list element twice.
test('a select list becomes visible under StrictMode on every opening', async () => {
  const screen = await render(
    <StrictMode>
      <Harness />
    </StrictMode>,
  )
  const trigger = screen.getByRole('combobox', { name: 'Letter' })
  await trigger.click()
  await expect.poll(listOpacity).toBe('1')
  await screen.getByRole('option', { name: 'Beta' }).click()
  await expect.element(trigger).toHaveTextContent('Beta')
  await expect.poll(listOpacity).toBe(null)

  await trigger.click()
  await expect.poll(listOpacity).toBe('1')
  await screen.getByRole('option', { name: 'Alpha' }).click()
  await expect.element(trigger).toHaveTextContent('Alpha')
})
