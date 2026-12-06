import { strict as assert } from 'node:assert'
import { test } from 'node:test'

import { projectArgument } from '../desktop/projectArgument/projectArgument'

test('reads the requested project from a launch', () => {
  assert.equal(
    projectArgument({ argv: ['Electron', '.', '--project=/p/shop'] }),
    '/p/shop',
  )
  assert.equal(
    projectArgument({ argv: ['Electron', '.', '--project', '/p/shop'] }),
    '/p/shop',
  )
  // A second launch arrives with switches first and plain arguments last.
  assert.equal(
    projectArgument({
      argv: ['Electron', '--project', '--allow-file-access', '.', '/p/shop'],
    }),
    undefined,
  )
  assert.equal(
    projectArgument({
      argv: ['Electron', '--allow-file-access', '--project=/p/shop', '.'],
    }),
    '/p/shop',
  )
  assert.equal(projectArgument({ argv: ['Electron', '.'] }), undefined)
  assert.equal(projectArgument({ argv: ['Electron', '--project='] }), undefined)
})
