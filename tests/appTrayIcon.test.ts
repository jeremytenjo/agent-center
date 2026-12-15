import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import test from 'node:test'

import { appTrayIconPath } from '../desktop/tray/appTrayIconPath/appTrayIconPath'

test('Agent Center Preview shows its own icon in the menu bar', () => {
  const home = path.resolve('.')
  const preview = appTrayIconPath({ home, build: 'dev' }).iconPath
  const everyday = appTrayIconPath({ home, build: 'everyday' }).iconPath
  assert.equal(preview, path.join(home, 'public', 'agent-center-dev-app-icon.png'))
  assert.equal(everyday, path.join(home, 'public', 'agent-center-logo.png'))
  assert.ok(existsSync(preview) && existsSync(everyday))
})
