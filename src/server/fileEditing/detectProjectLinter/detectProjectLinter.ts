import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

export type ProjectLinterName = 'eslint' | 'biome' | 'oxlint'
export type ProjectLinterChoice = {
  name: ProjectLinterName
  configPath?: string
  source: 'script' | 'config' | 'dependency' | 'fallback'
}
export type LinterExecutable = {
  executable: string
  kind: 'node' | 'native'
}

type PackageJson = {
  scripts?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  eslintConfig?: unknown
}

function readPackage(props: { root: string }): PackageJson | null {
  try {
    const value: unknown = JSON.parse(
      readFileSync(join(props.root, 'package.json'), 'utf8'),
    )
    if (!value || typeof value !== 'object' || Array.isArray(value)) return null
    return value as PackageJson
  } catch {
    return null
  }
}

function tokensFor(props: { command: string }): string[] {
  return (
    props.command
      .match(/"[^"]*"|'[^']*'|\S+/g)
      ?.map((token) => token.replace(/^(['"])(.*)\1$/, '$2')) ?? []
  )
}

function linterName(props: { token: string }): ProjectLinterName | null {
  const name = props.token
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.(?:cmd|ps1|exe|cjs|mjs|js)$/i, '')
  if (name === 'eslint' || name === 'biome' || name === 'oxlint') return name
  return null
}

function flagValue(props: { tokens: string[]; flags: string[] }): string | undefined {
  let value: string | undefined
  props.tokens.forEach((token, index) => {
    props.flags.forEach((flag) => {
      if (token === flag) value = props.tokens[index + 1]
      else if (token.startsWith(`${flag}=`)) value = token.slice(flag.length + 1)
    })
  })
  return value
}

function linterFromCommand(props: {
  root: string
  command: string
}): { name: ProjectLinterName; configPath?: string } | null {
  const tokens = tokensFor({ command: props.command })
  let name: ProjectLinterName | null = null
  tokens.forEach((token, index) => {
    if (name) return
    const direct = linterName({ token })
    if (direct) {
      name = direct
      return
    }
    const base = token.split(/[\\/]/).pop()
    if (base === 'next' && tokens[index + 1] === 'lint') name = 'eslint'
  })
  if (!name) return null
  const flags =
    name === 'biome'
      ? ['--config-path']
      : name === 'oxlint'
        ? ['--config', '-c']
        : ['--config', '-c']
  const config = flagValue({ tokens, flags })
  return {
    name,
    ...(config ? { configPath: resolve(props.root, config) } : {}),
  }
}

function scriptPriority(props: { name: string }): number {
  if (/^lint$/i.test(props.name)) return 0
  if (/^lint:/i.test(props.name)) return 1
  if (/lint/i.test(props.name)) return 2
  return 3
}

function linterFromScripts(props: {
  root: string
  packageJson: PackageJson | null
}): ProjectLinterChoice | null {
  const scripts = Object.entries(props.packageJson?.scripts ?? {})
    .map(([name, command], index) => ({
      name,
      command,
      index,
      priority: scriptPriority({ name }),
    }))
    .sort((left, right) => left.priority - right.priority || left.index - right.index)
  for (const script of scripts) {
    const linter = linterFromCommand({
      root: props.root,
      command: script.command,
    })
    if (linter)
      return {
        ...linter,
        source: 'script',
      }
  }
  return null
}

function linterFromConfig(root: string): ProjectLinterChoice | null {
  const biome = ['biome.json', 'biome.jsonc'].find((file) => existsSync(join(root, file)))
  if (biome)
    return {
      name: 'biome',
      configPath: join(root, biome),
      source: 'config',
    }
  const eslint = [
    'eslint.config.js',
    'eslint.config.mjs',
    'eslint.config.cjs',
    'eslint.config.ts',
    'eslint.config.mts',
    'eslint.config.cts',
    '.eslintrc',
    '.eslintrc.js',
    '.eslintrc.cjs',
    '.eslintrc.json',
    '.eslintrc.yml',
    '.eslintrc.yaml',
  ].find((file) => existsSync(join(root, file)))
  if (eslint)
    return {
      name: 'eslint',
      configPath: join(root, eslint),
      source: 'config',
    }
  const oxlint = ['.oxlintrc.json', '.oxlintrc.jsonc', 'oxlint.json'].find((file) =>
    existsSync(join(root, file)),
  )
  if (oxlint)
    return {
      name: 'oxlint',
      configPath: join(root, oxlint),
      source: 'config',
    }
  return null
}

function linterFromDependencies(
  packageJson: PackageJson | null,
): ProjectLinterChoice | null {
  const dependencies = {
    ...packageJson?.dependencies,
    ...packageJson?.devDependencies,
    ...packageJson?.peerDependencies,
  }
  if (packageJson?.eslintConfig || dependencies.eslint)
    return { name: 'eslint', source: 'dependency' }
  if (dependencies['@biomejs/biome']) return { name: 'biome', source: 'dependency' }
  if (dependencies.oxlint) return { name: 'oxlint', source: 'dependency' }
  return null
}

export function detectProjectLinter(props: { root: string; target?: string }): {
  linter: ProjectLinterChoice
} {
  const rootDir = resolve(props.root)
  const dirs: string[] = []
  if (props.target) {
    let current = resolve(dirname(props.target))
    while (
      current === rootDir ||
      current.startsWith(`${rootDir}/`) ||
      current.startsWith(`${rootDir}\\`)
    ) {
      dirs.push(current)
      if (current === rootDir) break
      const parent = dirname(current)
      if (parent === current) break
      current = parent
    }
  }
  if (!dirs.includes(rootDir)) dirs.push(rootDir)

  for (const dir of dirs) {
    const packageJson = readPackage({ root: dir })
    const found =
      linterFromScripts({ root: dir, packageJson }) ??
      linterFromConfig(dir) ??
      linterFromDependencies(packageJson)
    if (found) return { linter: found }
  }
  return {
    linter: {
      name: 'oxlint' as const,
      source: 'fallback' as const,
    },
  }
}

function executableKind(executable: string): 'node' | 'native' {
  try {
    const descriptor = openSync(executable, 'r')
    const buffer = Buffer.alloc(64)
    readSync(descriptor, buffer, 0, buffer.length, 0)
    closeSync(descriptor)
    if (/^#!\s*.*\bnode\b/.test(buffer.toString('utf8'))) return 'node'
  } catch {
    /* Fall back to the extension. */
  }
  return /\.(?:c?js|mjs)$/i.test(executable) ? 'node' : 'native'
}

function resolvePackageBinary(props: {
  root: string
  packageName: string
}): LinterExecutable | null {
  try {
    const require = createRequire(join(props.root, 'package.json'))
    const manifestPath = require.resolve(`${props.packageName}/package.json`)
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      bin?: string | Record<string, string>
    }
    const binName = props.packageName.split('/').pop()!
    const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.[binName]
    if (!bin) return null
    const executable = resolve(dirname(manifestPath), bin)
    if (!existsSync(executable)) return null
    return { executable, kind: executableKind(executable) }
  } catch {
    return null
  }
}

export function resolveBundledOxlint(): LinterExecutable | null {
  try {
    const require = createRequire(import.meta.url)
    const manifestPath = require.resolve('oxlint/package.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      bin?: string | Record<string, string>
    }
    const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.oxlint
    if (!bin) return null
    const executable = resolve(dirname(manifestPath), bin)
    if (!existsSync(executable)) return null
    return { executable, kind: executableKind(executable) }
  } catch {
    return null
  }
}

export function resolveLinterExecutable(props: {
  root: string
  name: ProjectLinterName
}): LinterExecutable | null {
  const packageName = props.name === 'biome' ? '@biomejs/biome' : props.name
  const project = resolvePackageBinary({
    root: props.root,
    packageName,
  })
  if (project) return project
  return props.name === 'oxlint' ? resolveBundledOxlint() : null
}
