import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const layoutFiles = [
  'app/_layout.tsx',
  'app/_layout.ts',
  'app/_layout.jsx',
  'app/_layout.js',
  'src/app/_layout.tsx',
  'src/app/_layout.ts',
  'src/app/_layout.jsx',
  'src/app/_layout.js',
]
const metroConfigFiles = ['metro.config.js', 'metro.config.cjs', 'metro.config.mjs']
const entryFiles = [
  'App.tsx',
  'App.jsx',
  'App.js',
  'src/App.tsx',
  'index.tsx',
  'index.js',
]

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

function firstExisting(root: string, files: string[]): string | null {
  const found = files.find((file) => existsSync(join(root, file)))
  return found ? join(root, found) : null
}

function hasInspector(root: string, metroConfig: string | null): boolean {
  const dependencies = packageDependencies(root)
  if (
    Object.keys(dependencies).some(
      (name) =>
        name.includes('code-inspector-metro') ||
        name === '@code-inspector/metro' ||
        name === '@jeremytenjo/code-inspector-metro',
    )
  )
    return true
  if (!metroConfig) return false
  try {
    return readFileSync(metroConfig, 'utf8').includes('code-inspector')
  } catch {
    return false
  }
}

/**
 * Add Code Inspector to an Expo web preview without changing the project's
 * metro.config. The generated config wraps the project's own config and is
 * loaded through Expo's EXPO_OVERRIDE_METRO_CONFIG hook.
 */
export function prepareMetroInspector(props: {
  root: string
  agentCenterUrl: string
  editorPath: string
  hotKeys?: string[] | false
}): { env: Record<string, string>; warning?: string } {
  const environment: Record<string, string> = {
    AGENT_CENTER_INSPECTOR_URL: props.agentCenterUrl,
    CODE_EDITOR: props.editorPath,
  }
  const metroConfig = firstExisting(props.root, metroConfigFiles)
  if (hasInspector(props.root, metroConfig)) return { env: environment }
  if (existsSync(join(props.root, 'metro.config.ts')))
    return {
      env: environment,
      warning:
        'Code Inspector cannot wrap a TypeScript metro config without replacing it.',
    }
  const layout =
    firstExisting(props.root, layoutFiles) ?? firstExisting(props.root, entryFiles)
  if (!layout)
    return {
      env: environment,
      warning:
        'Code Inspector needs an Expo Router app/_layout file to attach to this preview.',
    }
  const directory = join(
    props.root,
    'node_modules',
    '.cache',
    'agent-center',
    `metro-${createHash('sha256').update(props.root).digest('hex').slice(0, 12)}`,
  )
  mkdirSync(directory, { recursive: true })
  const configPath = join(directory, 'metro.config.mjs')
  const adapter = new URL('../metro/index.mjs', import.meta.url).href
  const projectRequire = join(props.root, 'package.json')
  writeFileSync(
    configPath,
    `import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { withCodeInspectorMetro } from '${adapter}'

const projectRoot = ${JSON.stringify(props.root)}
const projectRequire = createRequire(${JSON.stringify(projectRequire)})
const projectConfigPath = ${metroConfig ? JSON.stringify(metroConfig) : 'null'}

// Expo loads this file with require() and awaits its default export, so the
// config is a promise rather than top-level await (require rejects that).
export default (async () => {
  let config
  if (projectConfigPath) {
    const loaded = await import(pathToFileURL(projectConfigPath).href)
    const exported = loaded.default ?? loaded
    config = typeof exported === 'function' ? await exported() : await exported
  } else {
    const { getDefaultConfig } = projectRequire('expo/metro-config')
    config = getDefaultConfig(projectRoot)
  }
  return withCodeInspectorMetro(config, {
    projectRoot,
    injectTo: ${JSON.stringify(layout)},
    showSwitch: false,
    hotKeys: ${JSON.stringify(props.hotKeys ?? (process.platform === 'darwin' ? ['metaKey', 'shiftKey'] : ['ctrlKey', 'shiftKey']))},
  })
})()
`,
  )
  return {
    env: {
      ...environment,
      EXPO_OVERRIDE_METRO_CONFIG: configPath,
    },
  }
}
