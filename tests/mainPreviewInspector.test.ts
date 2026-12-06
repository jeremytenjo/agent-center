import { strict as assert } from 'node:assert'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { promisify } from 'node:util'

import { withInspectorPreload } from '../src/server/inspector/previewPreload/previewPreload'
import { readPreviewEnvironment } from '../src/server/terminalPlugin/previewEnvironment/previewEnvironment'

const run = promisify(execFile)
const preloadDirectory = fileURLToPath(
  new URL('../src/server/inspector/previewPreload/', import.meta.url),
)
const registerUrl = pathToFileURL(join(preloadDirectory, 'register.mjs')).href
const settings = JSON.stringify({ hotKeys: ['metaKey', 'shiftKey'] })

/** Run a script in a Node process that has the main preview preload. */
async function withPreload(script: string, cwd: string): Promise<string> {
  const { stdout } = await run(process.execPath, ['--input-type=module', '-e', script], {
    cwd,
    env: {
      ...process.env,
      // Dev servers run with NODE_ENV=development; the plugin is inert otherwise.
      NODE_ENV: 'development',
      NODE_OPTIONS: `--import=${registerUrl}`,
      AGENT_CENTER_INSPECTOR_PRELOAD: settings,
    },
  })
  return stdout.trim()
}

test('the inspector preload is appended to NODE_OPTIONS once', () => {
  const first = withInspectorPreload({
    nodeOptions: '--max-old-space-size=4096',
  }).nodeOptions
  assert.match(first, /^--max-old-space-size=4096 --import=file:.*register\.mjs$/)
  assert.equal(withInspectorPreload({ nodeOptions: first }).nodeOptions, first)
})

test('the main preview environment carries the inspector preload', async () => {
  const root = await mkdtemp(join(tmpdir(), 'main-preview-inspector-'))
  try {
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ dependencies: { next: '16' } }),
    )
    await writeFile(
      join(root, 'agent-center.config.ts'),
      "export default { preview: { port: 3003, env: { NODE_OPTIONS: '--enable-source-maps' } } }",
    )
    const { env } = await readPreviewEnvironment({
      root,
      agentCenterUrl: 'http://127.0.0.1:5199',
    })
    assert.match(
      env.NODE_OPTIONS ?? '',
      /^--enable-source-maps --import=file:.*register\.mjs$/,
    )
    const { hotKeys } = JSON.parse(env.AGENT_CENTER_INSPECTOR_PRELOAD ?? '') as {
      hotKeys: string[]
    }
    assert.ok(hotKeys.includes('shiftKey'))
    assert.ok(hotKeys.includes(process.platform === 'darwin' ? 'metaKey' : 'ctrlKey'))
    assert.equal(env.EXPO_OVERRIDE_METRO_CONFIG, undefined)
    const plain = await readPreviewEnvironment({ root })
    assert.equal(plain.env.AGENT_CENTER_INSPECTOR_PRELOAD, undefined)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('an Expo main preview also gets the Metro config override', async () => {
  const root = await mkdtemp(join(tmpdir(), 'main-preview-expo-'))
  try {
    await writeFile(
      join(root, 'package.json'),
      JSON.stringify({ dependencies: { expo: '58' } }),
    )
    await writeFile(join(root, 'App.tsx'), 'export default function App() {}')
    const { env } = await readPreviewEnvironment({
      root,
      agentCenterUrl: 'http://127.0.0.1:5199',
    })
    assert.ok(env.EXPO_OVERRIDE_METRO_CONFIG)
    const config = await readFile(env.EXPO_OVERRIDE_METRO_CONFIG, 'utf8')
    // Expo require()s this file, which rejects top-level await.
    assert.doesNotMatch(config, /^(let|const) .*= await /m)
    assert.match(config, /export default \(async \(\) => \{/)
    assert.match(env.NODE_OPTIONS ?? '', /register\.mjs/)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the preload adds Code Inspector to a Vite dev config as Vite loads it', async () => {
  const root = await mkdtemp(join(tmpdir(), 'main-preview-vite-'))
  try {
    await writeFile(join(root, 'package.json'), JSON.stringify({ type: 'module' }))
    await writeFile(
      join(root, 'vite.config.mjs'),
      "export default { plugins: [{ name: 'project-plugin' }] }",
    )
    const vite = pathToFileURL(fileURLToPath(import.meta.resolve('vite'))).href
    const load = (command: string) => `
      const { loadConfigFromFile } = await import(${JSON.stringify(vite)})
      const loaded = await loadConfigFromFile({ command: '${command}', mode: 'development' }, 'vite.config.mjs', process.cwd())
      console.log(JSON.stringify(loaded.config.plugins.flat(Infinity).map((plugin) => plugin.name)))
    `
    const serve = JSON.parse(await withPreload(load('serve'), root)) as string[]
    assert.ok(
      serve.some((name) => name.includes('code-inspector')),
      serve.join(', '),
    )
    assert.ok(serve.includes('project-plugin'))
    const build = JSON.parse(await withPreload(load('build'), root)) as string[]
    assert.deepEqual(build, ['project-plugin'])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the preload adds Code Inspector to a Next.js dev config from inside the project', async () => {
  const root = await mkdtemp(join(tmpdir(), 'main-preview-next-'))
  try {
    await mkdir(join(root, 'node_modules'), { recursive: true })
    const adapter = pathToFileURL(join(preloadDirectory, 'nextInspector.mjs')).href
    const output = await withPreload(
      `
      const { withNextInspector } = await import(${JSON.stringify(adapter)})
      const config = await withNextInspector({ turbopack: { rules: { '*.svg': { loaders: [] } } } }, ${settings}, process.cwd())
      const webpackConfig = { plugins: [] }
      config.webpack(webpackConfig, { dev: true, isServer: false })
      config.webpack(webpackConfig, { dev: true, isServer: false })
      const kept = await withNextInspector(config, ${settings}, process.cwd())
      console.log(JSON.stringify({
        rules: Object.keys(config.turbopack.rules),
        inspectorRules: JSON.stringify(config.turbopack.rules).includes('code-inspector'),
        webpackPlugins: webpackConfig.plugins.length,
        keptRules: Object.keys(kept.turbopack.rules).length === Object.keys(config.turbopack.rules).length,
      }))
      `,
      root,
    )
    const result = JSON.parse(output) as {
      rules: string[]
      inspectorRules: boolean
      webpackPlugins: number
      keptRules: boolean
    }
    assert.ok(result.rules.includes('*.svg'))
    assert.equal(result.inspectorRules, true)
    assert.equal(result.webpackPlugins, 1)
    assert.equal(result.keptRules, true)
    // Turbopack only imports the injected client from inside the project.
    assert.ok(
      existsSync(
        join(
          root,
          'node_modules/.cache/agent-center/code-inspector-plugin/dist/index.js',
        ),
      ),
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the preload replaces hotKeys of a project-wired Next.js inspector with the configured ones', async () => {
  const root = await mkdtemp(join(tmpdir(), 'main-preview-next-own-'))
  try {
    await mkdir(join(root, 'node_modules'), { recursive: true })
    const adapter = pathToFileURL(join(preloadDirectory, 'nextInspector.mjs')).href
    // A project that wires code-inspector itself, pinned to Alt.
    const output = await withPreload(
      `
      const { withNextInspector } = await import(${JSON.stringify(adapter)})
      const inspectorLoader = (hotKeys) => ({
        loader: '/project/node_modules/@code-inspector/webpack/dist/loader.js',
        options: { bundler: 'turbopack', hotKeys, hideConsole: true, close: false },
      })
      const config = {
        turbopack: {
          rules: {
            '*.svg': { loaders: ['svg-loader'] },
            '**/*.{jsx,tsx,js,ts}': { loaders: [inspectorLoader(['altKey']), inspectorLoader(['altKey'])] },
          },
        },
      }
      const next = await withNextInspector(config, ${settings}, process.cwd())
      console.log(JSON.stringify({
        svg: next.turbopack.rules['*.svg'],
        hotKeys: next.turbopack.rules['**/*.{jsx,tsx,js,ts}'].loaders.map((loader) => loader.options.hotKeys),
        originalHotKeys: config.turbopack.rules['**/*.{jsx,tsx,js,ts}'].loaders[0].options.hotKeys,
      }))
      `,
      root,
    )
    const result = JSON.parse(output) as {
      svg: { loaders: string[] }
      hotKeys: string[][]
      originalHotKeys: string[]
    }
    assert.deepEqual(result.svg, { loaders: ['svg-loader'] })
    assert.deepEqual(result.hotKeys, [
      ['metaKey', 'shiftKey'],
      ['metaKey', 'shiftKey'],
    ])
    // The project's own config object is not mutated.
    assert.deepEqual(result.originalHotKeys, ['altKey'])
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('the preload preserves CJS require.extensions and coexists with other module loaders', async () => {
  const root = await mkdtemp(join(tmpdir(), 'main-preview-cjs-'))
  try {
    await writeFile(
      join(root, 'check.cjs'),
      "module.exports = { hasJsHook: typeof require.extensions['.js'] === 'function' }",
    )
    const output = await withPreload(
      `
      import { createRequire } from 'node:module'
      const require = createRequire(import.meta.url)
      const result = require(${JSON.stringify(join(root, 'check.cjs'))})
      console.log(JSON.stringify(result))
      `,
      root,
    )
    assert.deepEqual(JSON.parse(output), { hasJsHook: true })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
