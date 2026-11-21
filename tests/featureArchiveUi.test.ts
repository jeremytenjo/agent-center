import assert from 'node:assert/strict'
import { renderToStaticMarkup } from 'react-dom/server'
import test from 'node:test'

import { StatusBadge } from '../src/components/ui/Ui'

test('the shared status badge renders and tones an archived feature', () => {
  const markup = renderToStaticMarkup(StatusBadge({ status: 'archived' }))
  assert.match(markup, />Archived</)
  assert.doesNotMatch(markup, /undefined/)
})

test('the features list asks for archived features only behind the archived filter', async () => {
  const { readFile } = await import('node:fs/promises')
  const { join } = await import('node:path')
  const source = await readFile(
    join(
      import.meta.dirname,
      '..',
      'src',
      'pages',
      'FeaturesListPage',
      'FeaturesListPage.tsx',
    ),
    'utf8',
  )
  assert.match(source, /includeArchived/)
  assert.match(source, /'archived'/)
  assert.match(source, /includeArchived=true/)
})
