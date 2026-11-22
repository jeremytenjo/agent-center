import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const configFiles = [
  'vite.config.ts',
  'vite.config.js',
  'vite.config.mjs',
  'vite.config.cjs',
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

/** Add Code Inspector to a Vite preview by wrapping the project's own config. */
export function prepareViteInspector(props: {
  root: string
  agentCenterUrl: string
  editorPath: string
  script?: string | null
  custom?: boolean
  hotKeys?: string[] | false
}): { env: Record<string, string>; args?: string[]; warning?: string } {
  const environment: Record<string, string> = {
    AGENT_CENTER_INSPECTOR_URL: props.agentCenterUrl,
    CODE_EDITOR: props.editorPath,
  }
  const config = configFiles
    .map((file) => join(props.root, file))
    .find((file) => existsSync(file))
  if (hasInspector(props.root, config ?? null)) return { env: environment }
  if (props.custom)
    return {
      env: environment,
      warning:
        'A custom preview command is configured, so the Vite inspector config was not added.',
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
    if (!command.includes('vite'))
      return {
        env: environment,
        warning: `The ${props.script} script does not run Vite, so the inspector config was not added.`,
      }
  }
  const directory = join(
    tmpdir(),
    'agent-center',
    'inspector',
    createHash('sha256').update(props.root).digest('hex').slice(0, 16),
  )
  mkdirSync(directory, { recursive: true })
  const wrapper = join(directory, 'vite.config.mjs')
  const adapter = import.meta.resolve('code-inspector-plugin')
  writeFileSync(
    wrapper,
    `import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { codeInspectorPlugin } from '${adapter}'

const projectRequire = createRequire(${JSON.stringify(join(props.root, 'package.json'))})
const { loadConfigFromFile } = await import(
  pathToFileURL(projectRequire.resolve('vite')).href
)
const configPath = ${config ? JSON.stringify(config) : 'null'}
let base = {}
if (configPath) {
  const loaded = await loadConfigFromFile(
    { command: 'serve', mode: 'development' },
    configPath,
    ${JSON.stringify(props.root)},
  )
  base = loaded?.config ?? {}
}

export default {
  ...base,
  plugins: [
    codeInspectorPlugin({
      bundler: 'vite',
      showSwitch: false,
      hotKeys: ${JSON.stringify(props.hotKeys ?? (process.platform === 'darwin' ? ['metaKey', 'shiftKey'] : ['ctrlKey', 'shiftKey']))},
    }),
    ...(base.plugins ?? []),
  ],
}
`,
  )
  return {
    env: environment,
    args: ['--config', wrapper],
  }
}
