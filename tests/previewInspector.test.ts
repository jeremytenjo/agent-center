import { strict as assert } from 'node:assert'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { detectPreviewFramework } from '../src/server/inspector/detectPreviewFramework/detectPreviewFramework'
import {
  installNextConfigOverlay,
  removeNextConfigOverlay,
} from '../src/server/inspector/nextConfigOverlay/nextConfigOverlay'
import { prepareMetroInspector } from '../src/server/inspector/prepareMetroInspector/prepareMetroInspector'
import { preparePreviewInspector } from '../src/server/inspector/preparePreviewInspector/preparePreviewInspector'

const editorPath = '/tmp/agent-center-inspector-editor.cjs'
const agentCenterUrl = 'http://127.0.0.1:5199'

async function project(
  files: Record<string, string>,
  dependencies: Record<string, string> = {},
): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'agent-center-inspector-'))
  await writeFile(join(root, 'package.json'), JSON.stringify({ dependencies }))
  for (const [path, content] of Object.entries(files)) {
    const target = join(root, path)
    await mkdir(join(target, '..'), { recursive: true })
    await writeFile(target, content)
  }
  return root
}

test('detects the preview framework from package.json and config files', async () => {
  const expo = await project(
    { 'app/_layout.tsx': 'export default function Layout() {}' },
    { expo: '58' },
  )
  const next = await project({ 'next.config.js': 'module.exports = {}' }, { next: '15' })
  const vite = await project({ 'vite.config.ts': 'export default {}' }, { vite: '7' })
  try {
    assert.equal(detectPreviewFramework({ root: expo }).framework, 'expo')
    assert.equal(detectPreviewFramework({ root: next }).framework, 'next')
    assert.equal(detectPreviewFramework({ root: vite }).framework, 'vite')
  } finally {
    await rm(expo, { recursive: true, force: true })
    await rm(next, { recursive: true, force: true })
    await rm(vite, { recursive: true, force: true })
  }
})

test('generates an Expo metro override when the project has no inspector', async () => {
  const root = await project(
    {
      'app/_layout.tsx': 'export default function Layout() {}',
    },
    { expo: '58' },
  )
  try {
    const result = prepareMetroInspector({ root, agentCenterUrl, editorPath })
    assert.equal(result.env.CODE_EDITOR, editorPath)
    assert.equal(result.env.AGENT_CENTER_INSPECTOR_URL, agentCenterUrl)
    const configPath = result.env.EXPO_OVERRIDE_METRO_CONFIG
    assert.ok(configPath)
    const config = await readFile(configPath, 'utf8')
    assert.match(config, /withCodeInspectorMetro/)
    assert.match(config, /app\/_layout\.tsx/)
    assert.match(config, /hotKeys: \[.*shiftKey/)
    assert.match(config, /hotKeys: \[.*(metaKey|ctrlKey)/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('leaves an existing code inspector setup alone', async () => {
  const root = await project(
    {
      'metro.config.js': 'export default withCodeInspectorMetro({})',
    },
    { expo: '58', '@jeremytenjo/code-inspector-metro': '2.0.9-metro.8' },
  )
  try {
    const result = prepareMetroInspector({ root, agentCenterUrl, editorPath })
    assert.equal(result.env.EXPO_OVERRIDE_METRO_CONFIG, undefined)
    assert.equal(result.env.CODE_EDITOR, editorPath)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('adds the Vite inspector config to a Vite preview', async () => {
  const root = await project(
    { 'vite.config.ts': 'export default { plugins: [] }' },
    { vite: '7' },
  )
  try {
    const result = await preparePreviewInspector({ root, agentCenterUrl })
    assert.equal(result.framework, 'vite')
    assert.match(result.env.CODE_EDITOR, /open-in-agent-center\.cjs$/)
    assert.deepEqual(result.args?.slice(0, 1), ['--config'])
    const configPath = result.args?.[1]
    assert.ok(configPath)
    const config = await readFile(configPath, 'utf8')
    assert.match(config, /codeInspectorPlugin/)
    assert.match(config, /hotKeys: \[.*shiftKey/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('adds the Next.js inspector config to a Next preview', async () => {
  const root = await project(
    { 'next.config.js': 'module.exports = {}' },
    { next: '15.1.0' },
  )
  try {
    const result = await preparePreviewInspector({ root, agentCenterUrl })
    assert.equal(result.framework, 'next')
    assert.match(result.env.CODE_EDITOR, /open-in-agent-center\.cjs$/)
    assert.ok(result.nextWrapperPath)
    const config = await readFile(result.nextWrapperPath!, 'utf8')
    assert.match(config, /codeInspectorPlugin/)
    assert.match(config, /experimental/)
    assert.match(config, /const hotKeys = \["metaKey","shiftKey"\]/)
    const overlay = installNextConfigOverlay({
      root,
      wrapperPath: result.nextWrapperPath!,
    })
    try {
      assert.ok(existsSync(join(root, 'next.config.mjs')))
      const installed = await readFile(join(root, 'next.config.mjs'), 'utf8')
      assert.match(installed, /agent-center-next-inspector/)
      assert.equal(existsSync(join(root, 'next.config.js')), false)
    } finally {
      removeNextConfigOverlay(overlay)
      assert.ok(existsSync(join(root, 'next.config.js')))
      assert.equal(existsSync(join(root, 'next.config.mjs')), false)
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('uses the project inspector shortcut for the preview hotkey', async () => {
  const root = await project(
    { 'app/_layout.tsx': 'export default function Layout() {}' },
    { expo: '58' },
  )
  try {
    await mkdir(join(root, '.agent-center'), { recursive: true })
    await writeFile(
      join(root, '.agent-center', 'keyboard-shortcuts.json'),
      JSON.stringify({ shortcuts: { 'code-inspector': 'alt+shift' } }),
    )
    const result = await preparePreviewInspector({
      root,
      agentCenterUrl,
      settingsRoot: root,
    })
    const config = await readFile(result.env.EXPO_OVERRIDE_METRO_CONFIG!, 'utf8')
    assert.match(config, /hotKeys: \["altKey","shiftKey"\]/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
