import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

export type ProjectFormatterName = 'prettier' | 'biome' | 'oxfmt'
export type ProjectFormatterChoice = {
  name: ProjectFormatterName
  configPath?: string
  source: 'script' | 'config' | 'dependency' | 'fallback'
}
export type FormatterExecutable = {
  executable: string
  kind: 'node' | 'native'
}

type PackageJson = {
  scripts?: Record<string, string>
  dependencies?: Record<string, string>
  devDependencies?: Record<string, string>
  peerDependencies?: Record<string, string>
  prettier?: unknown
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

function formatterName(props: { token: string }): ProjectFormatterName | null {
  const name = props.token
    .split(/[\\/]/)
    .pop()
    ?.replace(/\.(?:cmd|ps1|exe|cjs|mjs|js)$/i, '')
  if (name === 'prettier' || name === 'biome' || name === 'oxfmt') return name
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

function formatterFromCommand(props: {
  root: string
  command: string
}): { name: ProjectFormatterName; configPath?: string } | null {
  const tokens = tokensFor({ command: props.command })
  let name: ProjectFormatterName | null = null
  tokens.forEach((token) => {
    if (name) return
    name = formatterName({ token })
  })
  if (!name) return null
  const flag =
    name === 'biome' ? '--config-path' : name === 'oxfmt' ? '--config' : '--config'
  const config = flagValue({
    tokens,
    flags: name === 'oxfmt' ? [flag, '-c'] : [flag],
  })
  return {
    name,
    ...(config ? { configPath: resolve(props.root, config) } : {}),
  }
}

function scriptPriority(props: { name: string }): number {
  if (/^(?:prettify|format|fmt)$/i.test(props.name)) return 0
  if (/^(?:prettify|format|fmt):/i.test(props.name)) return 1
  if (/(?:format|prett)/i.test(props.name)) return 2
  return 3
}

function formatterFromScripts(props: {
  root: string
  packageJson: PackageJson | null
}): ProjectFormatterChoice | null {
  const scripts = Object.entries(props.packageJson?.scripts ?? {})
    .map(([name, command], index) => ({
      name,
      command,
      index,
      priority: scriptPriority({ name }),
    }))
    .sort((left, right) => left.priority - right.priority || left.index - right.index)
  for (const script of scripts) {
    const formatter = formatterFromCommand({
      root: props.root,
      command: script.command,
    })
    if (formatter)
      return {
        ...formatter,
        source: 'script',
      }
  }
  return null
}

function formatterFromConfig(root: string): ProjectFormatterChoice | null {
  const biome = ['biome.json', 'biome.jsonc'].find((file) => existsSync(join(root, file)))
  if (biome)
    return {
      name: 'biome',
      configPath: join(root, biome),
      source: 'config',
    }
  const prettier = [
    '.prettierrc',
    '.prettierrc.json',
    '.prettierrc.json5',
    '.prettierrc.yml',
    '.prettierrc.yaml',
    '.prettierrc.js',
    '.prettierrc.cjs',
    '.prettierrc.mjs',
    '.prettierrc.ts',
    '.prettierrc.mts',
    '.prettierrc.cts',
    'prettier.config.js',
    'prettier.config.cjs',
    'prettier.config.mjs',
    'prettier.config.ts',
    'prettier.config.mts',
    'prettier.config.cts',
  ].find((file) => existsSync(join(root, file)))
  if (prettier)
    return {
      name: 'prettier',
      configPath: join(root, prettier),
      source: 'config',
    }
  const oxfmt = ['.oxfmtrc.json', '.oxfmtrc.jsonc'].find((file) =>
    existsSync(join(root, file)),
  )
  if (oxfmt)
    return {
      name: 'oxfmt',
      configPath: join(root, oxfmt),
      source: 'config',
    }
  return null
}

function formatterFromDependencies(
  packageJson: PackageJson | null,
): ProjectFormatterChoice | null {
  const dependencies = {
    ...packageJson?.dependencies,
    ...packageJson?.devDependencies,
    ...packageJson?.peerDependencies,
  }
  if (packageJson?.prettier) return { name: 'prettier', source: 'dependency' }
  if (dependencies.prettier) return { name: 'prettier', source: 'dependency' }
  if (dependencies['@biomejs/biome']) return { name: 'biome', source: 'dependency' }
  if (dependencies.oxfmt) return { name: 'oxfmt', source: 'dependency' }
  return null
}

export function detectProjectFormatter(props: { root: string }): {
  formatter: ProjectFormatterChoice
} {
  const packageJson = readPackage({ root: props.root })
  const formatter = formatterFromScripts({ root: props.root, packageJson }) ??
    formatterFromConfig(props.root) ??
    formatterFromDependencies(packageJson) ?? {
      name: 'oxfmt' as const,
      source: 'fallback' as const,
    }
  return { formatter }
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
}): FormatterExecutable | null {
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

function bundledOxfmt(): FormatterExecutable | null {
  try {
    const require = createRequire(import.meta.url)
    const manifestPath = require.resolve('oxfmt/package.json')
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8')) as {
      bin?: string | Record<string, string>
    }
    const bin = typeof manifest.bin === 'string' ? manifest.bin : manifest.bin?.oxfmt
    if (!bin) return null
    const executable = resolve(dirname(manifestPath), bin)
    if (!existsSync(executable)) return null
    return { executable, kind: executableKind(executable) }
  } catch {
    return null
  }
}

export function resolveFormatterExecutable(props: {
  root: string
  name: ProjectFormatterName
}): FormatterExecutable | null {
  const packageName = props.name === 'biome' ? '@biomejs/biome' : props.name
  const project = resolvePackageBinary({
    root: props.root,
    packageName,
  })
  if (project) return project
  return props.name === 'oxfmt' ? bundledOxfmt() : null
}
