import assert from 'node:assert/strict'
import test from 'node:test'

import { readPreviewPopupAction } from '../desktop/previewPopup/previewPopup'

test('opens script-opened sign-in popups as in-app tabs', () => {
  assert.deepEqual(
    readPreviewPopupAction({
      url: 'https://accounts.google.com/o/oauth2/v2/auth',
      disposition: 'new-window',
    }),
    { action: 'tab' },
  )
  assert.deepEqual(
    readPreviewPopupAction({ url: 'about:blank', disposition: 'new-window' }),
    { action: 'tab' },
  )
})

test('opens plain links as in-app tabs and blocks other schemes', () => {
  assert.deepEqual(
    readPreviewPopupAction({
      url: 'https://example.com/docs',
      disposition: 'foreground-tab',
    }),
    { action: 'tab' },
  )
  assert.deepEqual(
    readPreviewPopupAction({
      url: 'https://example.com/docs',
      disposition: 'background-tab',
    }),
    { action: 'background-tab' },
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
