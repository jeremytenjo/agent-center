import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'

const require = createRequire(import.meta.url)

/**
 * Turbopack only imports files inside the project, and the plugin writes the
 * browser client it injects next to its own code. Run a copy of the plugin
 * from the project's cache folder so that client lands inside the project;
 * the preload resolves the copy's own dependencies from Agent Center.
 */
function projectInspectorPlugin(projectRoot) {
  const source = dirname(require.resolve('code-inspector-plugin'))
  const target = join(projectRoot, 'node_modules', '.cache', 'agent-center', 'code-inspector-plugin')
  const targetDist = join(target, 'dist')
  mkdirSync(targetDist, { recursive: true })
  for (const file of ['index.js']) {
    const from = join(source, file)
    const to = join(targetDist, file)
    if (!existsSync(to) || !readFileSync(to).equals(readFileSync(from))) copyFileSync(from, to)
  }
  globalThis.__agentCenterInspectorRedirects ??= []
  if (!globalThis.__agentCenterInspectorRedirects.some((entry) => entry.from === target))
    globalThis.__agentCenterInspectorRedirects.push({ from: target, to: join(source, 'index.js') })
  return createRequire(join(targetDist, 'index.js'))('./index.js')
}

// The plugin's class name is minified; its options name its own output folder.
function isInspectorPlugin(plugin) {
  const output = plugin?.options?.output
  return typeof output === 'string' && 'bundler' in plugin.options && output.includes('code-inspector')
}

function hasInspector(value) {
  try {
    return JSON.stringify(value ?? null).includes('code-inspector')
  } catch {
    return false
  }
}

/**
 * Add Code Inspector to a loaded Next.js dev config: webpack gets the plugin
 * for client builds and Turbopack gets the plugin's loader rules. A config
 * that already wires the inspector is left alone.
 */
export async function withNextInspector(config, settings, projectRoot) {
  const { codeInspectorPlugin } = projectInspectorPlugin(projectRoot)
  const options = { showSwitch: false, hotKeys: settings.hotKeys }
  const next = { ...config }
  const previousWebpack = next.webpack
  next.webpack = (webpackConfig, context) => {
    const result =
      typeof previousWebpack === 'function'
        ? (previousWebpack(webpackConfig, context) ?? webpackConfig)
        : webpackConfig
    if (
      context?.dev &&
      !context.isServer &&
      !result.plugins?.some(isInspectorPlugin)
    )
      result.plugins = [
        ...(result.plugins ?? []),
        codeInspectorPlugin({ bundler: 'webpack', ...options }),
      ]
    return result
  }
  if (!hasInspector(next.turbopack?.rules))
    next.turbopack = {
      ...next.turbopack,
      rules: {
        ...next.turbopack?.rules,
        ...codeInspectorPlugin({ bundler: 'turbopack', ...options }),
      },
    }
  return next
}
