import assert from 'node:assert/strict'
import test from 'node:test'

import { browserFavoritesPath } from '../desktop/browserFavoritesPath/browserFavoritesPath'

const userData = '/tmp/agent-center-user'

test('keeps each project in its own favorites file', () => {
  const avatar = browserFavoritesPath({ userData, project: '/dev/avatar' })
  const mailboxi = browserFavoritesPath({ userData, project: '/dev/mailboxi' })
  assert.notEqual(avatar, mailboxi)
  assert.match(avatar, /browser-favorites\/[a-f0-9]{16}\.json$/)
  assert.match(mailboxi, /browser-favorites\/[a-f0-9]{16}\.json$/)
  assert.equal(browserFavoritesPath({ userData, project: '/dev/avatar' }), avatar)
})

test('falls back to a home scope without a project', () => {
  assert.match(
    browserFavoritesPath({ userData, project: '' }),
    /browser-favorites\/[a-f0-9]{16}\.json$/,
  )
  assert.equal(
    browserFavoritesPath({ userData, project: '' }),
    browserFavoritesPath({ userData, project: 'home' }),
  )
})
