import { afterEach, expect, test } from 'vitest'
import { page } from 'vitest/browser'
import { render } from 'vitest-browser-react'

import { ChatAttachment } from '../../src/modules/conversations/ui/ChatAttachment/ChatAttachment'

const urls: string[] = []
const fileUrl = (body: string, type: string): string => {
  const url = URL.createObjectURL(new Blob([body], { type }))
  urls.push(url)
  return url
}

afterEach(async () => {
  for (const url of urls.splice(0)) URL.revokeObjectURL(url)
  await page.viewport(1280, 800)
})

test('a desktop window previews a file attachment in a dialog', async () => {
  const src = fileUrl('Warehouse associate application notes', 'text/plain')
  const screen = await render(<ChatAttachment src={src} name='notes.txt' />)
  await screen.getByRole('button', { name: 'Open attachment notes.txt' }).click()
  const dialog = screen.getByRole('dialog')
  await expect.element(dialog.getByRole('heading', { name: 'notes.txt' })).toBeVisible()
  await expect
    .element(dialog.getByText('Warehouse associate application notes'))
    .toBeVisible()
  await expect.element(dialog.getByRole('button', { name: 'Download' })).toBeEnabled()
})

test('a phone hands a file attachment to its browser', async () => {
  await page.viewport(390, 844)
  const src = fileUrl('%PDF-1.4', 'application/pdf')
  const screen = await render(<ChatAttachment src={src} name='Resume.pdf' />)
  await expect
    .element(screen.getByRole('link', { name: 'Resume.pdf' }))
    .toHaveAttribute('href', src)
  await expect
    .element(screen.getByRole('button', { name: 'Open attachment Resume.pdf' }))
    .not.toBeInTheDocument()
})
