import { useState } from 'react'
import { expect, test } from 'vitest'
import { render } from 'vitest-browser-react'

import { ContentBodyEditor } from '../../src/modules/content/ui/ContentStudio/ContentEditorParts/ContentEditorParts'

function Harness(props: { initial?: string; onUpdate?: (value: string | null) => void }) {
  const [shortVersion, setShortVersion] = useState(props.initial ?? '')
  return (
    <ContentBodyEditor
      entryBody='Long form post body.'
      shortVersion={shortVersion}
      busy={false}
      setBody={() => undefined}
      setShortVersion={(next) => {
        setShortVersion(next ?? '')
        props.onUpdate?.(next)
      }}
      resolveImageUrl={() => undefined}
      uploadImage={async () => ({ src: '' })}
      onUploadError={() => undefined}
    />
  )
}

test('Short version tab shows a 280-character max editor with live counter', async () => {
  const updates: (string | null)[] = []
  const screen = await render(<Harness onUpdate={(value) => updates.push(value)} />)

  await screen.getByRole('tab', { name: 'Short version', exact: true }).click()
  const box = screen.getByRole('textbox', { name: 'Short version' })
  await expect.element(box).toBeVisible()
  await expect.element(box).toHaveAttribute('maxlength', '280')
  await expect.element(screen.getByText('0 / 280')).toBeVisible()

  await box.fill('Short summary of the launch.')
  await expect.element(screen.getByText('28 / 280')).toBeVisible()
  expect(updates.at(-1)).toBe('Short summary of the launch.')

  await box.fill('a'.repeat(300))
  await expect.element(screen.getByText('280 / 280')).toBeVisible()
  expect(updates.at(-1)?.length).toBe(280)

  await box.fill('')
  await expect.element(screen.getByText('0 / 280')).toBeVisible()
  expect(updates.at(-1)).toBeNull()
})
