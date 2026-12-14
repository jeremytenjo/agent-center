import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { findNextConfig } from '../nextConfigOverlay/nextConfigOverlay'

function packageDependencies(root: string): Record<string, string> {
  try {
    const value = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
      devDependencies?: Record<string, string>
    }
    return { ...value.dependencies, ...value.devDependencies }
  } catch {
    return {}
  }
}

function hasInspector(root: string, config: string | null): boolean {
  if (
    Object.keys(packageDependencies(root)).some((name) => name.includes('code-inspector'))
  )
    return true
  if (!config) return false
  try {
    return readFileSync(config, 'utf8').includes('code-inspector')
  } catch {
    return false
  }
}

function resolveNextVersion(root: string): { major: number; minor: number } {
  const raw = packageDependencies(root).next ?? ''
  const cleaned = raw.replace(/^[^\d]*/, '').split('-')[0] ?? ''
  const [majorText, minorText] = cleaned.split('.')
  return {
    major: Number.parseInt(majorText ?? '0', 10) || 0,
    minor: Number.parseInt(minorText ?? '0', 10) || 0,
  }
}

function nextInspectorLayout(props: { major: number; minor: number }): {
  turbopackField: 'none' | 'experimental-turbo' | 'turbopack'
} {
  if (props.major < 15) return { turbopackField: 'none' }
  if (props.major === 15 && props.minor < 3)
    return { turbopackField: 'experimental-turbo' }
  return { turbopackField: 'turbopack' }
}

/** Add Code Inspector to a Next.js preview by wrapping next.config for the run. */
export function prepareNextInspector(props: {
  root: string
  agentCenterUrl: string
  editorPath: string
  script?: string | null
  custom?: boolean
  hotKeys?: string[] | false
}): { env: Record<string, string>; warning?: string; wrapperPath?: string } {
  const environment: Record<string, string> = {
    AGENT_CENTER_INSPECTOR_URL: props.agentCenterUrl,
    CODE_EDITOR: props.editorPath,
  }
  const userConfig = findNextConfig(props.root)
  if (hasInspector(props.root, userConfig)) return { env: environment }
  if (props.custom)
    return {
      env: environment,
      warning:
        'A custom preview command is configured, so the Next.js inspector config was not added.',
    }
  if (props.script) {
    let command = ''
    try {
      const value = JSON.parse(
        readFileSync(join(props.root, 'package.json'), 'utf8'),
      ) as { scripts?: Record<string, string> }
      command = value.scripts?.[props.script] ?? ''
    } catch {
      command = ''
    }
    if (!/\bnext\b/.test(command))
      return {
        env: environment,
        warning: `The ${props.script} script does not run Next.js, so the inspector config was not added.`,
      }
  }
  const version = resolveNextVersion(props.root)
  const layout = nextInspectorLayout(version)
  const directory = join(
    tmpdir(),
    'agent-center',
    'inspector',
    createHash('sha256').update(props.root).digest('hex').slice(0, 16),
  )
  mkdirSync(directory, { recursive: true })
  const wrapper = join(directory, 'next.config.mjs')
  const adapter = import.meta.resolve('code-inspector-plugin')
  const hotKeys =
    props.hotKeys ??
    (process.platform === 'darwin' ? ['metaKey', 'shiftKey'] : ['ctrlKey', 'shiftKey'])
  const backupRelative = userConfig
    ? join(
        'node_modules',
        '.cache',
        'agent-center',
        'next-inspector',
        `user-config${userConfig.slice(userConfig.lastIndexOf('.'))}`,
      )
    : null
  writeFileSync(
    wrapper,
    `import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { codeInspectorPlugin } from '${adapter}'

const projectRoot = ${JSON.stringify(props.root)}
const userConfigPath = ${backupRelative ? JSON.stringify(join(props.root, backupRelative)) : 'null'}
const projectRequire = createRequire(${JSON.stringify(join(props.root, 'package.json'))})

async function loadUserConfig(phase, context) {
  if (!userConfigPath) return {}
  let loaded
  if (userConfigPath.endsWith('.ts')) {
    const { transpileConfig } = projectRequire('next/dist/build/next-config-ts/transpile-config')
    loaded = await transpileConfig({ nextConfigPath: userConfigPath, cwd: projectRoot })
  } else {
    const module = await import(pathToFileURL(userConfigPath).href)
    loaded = module.default ?? module
  }
  if (typeof loaded === 'function') return await loaded(phase, context)
  return loaded ?? {}
}

function mergeInspector(config) {
  const hotKeys = ${JSON.stringify(hotKeys)}
  const inspector = { showSwitch: false, hotKeys }
  const plugin = codeInspectorPlugin({ bundler: 'webpack', ...inspector })
  const turbopackRules = codeInspectorPlugin({ bundler: 'turbopack', ...inspector })
  const base = { ...config }
  const previousWebpack = base.webpack
  base.webpack = (webpackConfig, context) => {
    let nextConfig = webpackConfig
    if (typeof previousWebpack === 'function')
      nextConfig = previousWebpack(webpackConfig, context) ?? webpackConfig
    if (context.dev && !context.isServer) nextConfig.plugins.push(plugin)
    return nextConfig
  }
  ${
    layout.turbopackField === 'turbopack'
      ? `base.turbopack = {
    ...base.turbopack,
    rules: { ...base.turbopack?.rules, ...turbopackRules },
  }`
      : layout.turbopackField === 'experimental-turbo'
        ? `base.experimental = {
    ...base.experimental,
    turbo: {
      ...base.experimental?.turbo,
      rules: { ...base.experimental?.turbo?.rules, ...turbopackRules },
    },
  }`
        : ''
  }
  return base
}

export default async function nextConfig(phase, context) {
  const user = await loadUserConfig(phase, context)
  return mergeInspector(user)
}
`,
  )
  return { env: environment, wrapperPath: wrapper }
}
