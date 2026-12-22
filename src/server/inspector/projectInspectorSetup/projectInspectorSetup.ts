import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

import { readKeyboardShortcuts } from '../../../core/repositories/keyboardShortcuts/keyboardShortcuts'
import {
  codeInspectorHotKeys,
  resolveKeyboardShortcuts,
} from '../../../utils/navigation/keyboardShortcuts/keyboardShortcuts'
import {
  FRAMEWORK_LABELS,
  waitingInspectorSteps,
  type ProjectInitStep,
} from '../../../utils/project/projectInitialization/projectInitialization'
import { createEditorHelper } from '../createEditorHelper/createEditorHelper'
import { detectPreviewFramework } from '../detectPreviewFramework/detectPreviewFramework'
import { prepareMetroInspector } from '../prepareMetroInspector/prepareMetroInspector'

const require = createRequire(import.meta.url)
const VITE_CONFIGS = [
  'vite.config.ts',
  'vite.config.mts',
  'vite.config.js',
  'vite.config.mjs',
  'vite.config.cjs',
  'vite.config.cts',
]

/**
 * Copy the plugin into the project's cache so Turbopack can import the client
 * it injects. The preview preload (previewPreload/nextInspector.mjs) uses the
 * same folder and refreshes the copy when it runs.
 */
function copyNextInspectorClient(props: { root: string }): { copied: boolean } {
  if (!existsSync(join(props.root, 'node_modules'))) return { copied: false }
  const from = require.resolve('code-inspector-plugin')
  const to = join(
    props.root,
    'node_modules',
    '.cache',
    'agent-center',
    'code-inspector-plugin',
    'dist',
    'index.js',
  )
  mkdirSync(dirname(to), { recursive: true })
  if (!existsSync(to) || !readFileSync(to).equals(readFileSync(from)))
    copyFileSync(from, to)
  return { copied: true }
}

/** Vite configs that load through CommonJS are not wrapped by the preload. */
function viteConfigLoadsAsCommonJs(props: { root: string }): {
  commonJs: boolean
} {
  const config = VITE_CONFIGS.find((file) => existsSync(join(props.root, file)))
  if (!config) return { commonJs: false }
  if (config.endsWith('.cjs') || config.endsWith('.cts')) return { commonJs: true }
  if (!config.endsWith('.js') && !config.endsWith('.ts')) return { commonJs: false }
  try {
    const value = JSON.parse(readFileSync(join(props.root, 'package.json'), 'utf8')) as {
      type?: string
    }
    // Vite bundles a .js or .ts config to CommonJS outside "type": "module".
    return { commonJs: value.type !== 'module' }
  } catch {
    return { commonJs: false }
  }
}

/**
 * Detect the project's framework and prepare what inspect element needs in the
 * main preview, without changing the project's files. A project without a
 * supported framework is set up later, when its preview first starts with one.
 */
export async function setupProjectInspector(props: {
  root: string
  agentCenterUrl: string
}): Promise<{ steps: ProjectInitStep[] }> {
  const { framework } = detectPreviewFramework({ root: props.root })
  if (framework === 'unknown') return waitingInspectorSteps()
  const detected: ProjectInitStep = {
    id: 'framework',
    label: 'Detect framework',
    status: 'done',
    detail: FRAMEWORK_LABELS[framework],
  }
  const inspector = (
    status: ProjectInitStep['status'],
    detail: string,
  ): { steps: ProjectInitStep[] } => ({
    steps: [
      detected,
      { id: 'inspector', label: 'Prepare inspect element', status, detail },
    ],
  })
  const { shortcuts } = await readKeyboardShortcuts({ root: props.root })
  const hotKeys = codeInspectorHotKeys({
    binding: resolveKeyboardShortcuts({ overrides: shortcuts })['code-inspector'],
    mac: process.platform === 'darwin',
  })
  if (!hotKeys) return inspector('skipped', 'The Inspect element shortcut is off')
  if (framework === 'webpack')
    return inspector('warning', 'Webpack previews are not supported yet')
  if (framework === 'vite')
    return viteConfigLoadsAsCommonJs({ root: props.root }).commonJs
      ? inspector(
          'warning',
          'vite.config loads as CommonJS, so inspect element may not attach',
        )
      : inspector('done', 'Added to Vite when the preview starts')
  if (framework === 'next')
    return copyNextInspectorClient({ root: props.root }).copied
      ? inspector('done', 'Inspector client ready in node_modules/.cache')
      : inspector('done', 'Inspector client is copied when the preview starts')
  const metro = prepareMetroInspector({
    root: props.root,
    agentCenterUrl: props.agentCenterUrl,
    editorPath: createEditorHelper().path,
    hotKeys,
  })
  return metro.warning
    ? inspector('warning', metro.warning)
    : inspector('done', 'Metro config override ready')
}
