import assert from 'node:assert/strict'
import test from 'node:test'

import { readPreviewPopupAction } from '../desktop/previewPopup/previewPopup'

test('keeps script-opened sign-in popups in the app', () => {
  assert.deepEqual(
    readPreviewPopupAction({
      url: 'https://accounts.google.com/o/oauth2/v2/auth',
      disposition: 'new-window',
    }),
    { action: 'window' },
  )
  assert.deepEqual(
    readPreviewPopupAction({ url: 'about:blank', disposition: 'new-window' }),
    { action: 'window' },
  )
})

test('sends plain links to the system browser and blocks other schemes', () => {
  assert.deepEqual(
    readPreviewPopupAction({
      url: 'https://example.com/docs',
      disposition: 'foreground-tab',
    }),
    { action: 'external' },
  )
  assert.deepEqual(
    readPreviewPopupAction({
      url: 'javascript:alert(1)',
      disposition: 'new-window',
    }),
    { action: 'deny' },
  )
  assert.deepEqual(
    readPreviewPopupAction({ url: 'file:///etc/hosts', disposition: 'new-window' }),
    { action: 'deny' },
  )
})
