import { existsSync, readFileSync } from 'node:fs'
import { chmod, mkdir, rename, writeFile } from 'node:fs/promises'
import { isAbsolute, join, resolve } from 'node:path'
import { z } from 'zod'

import { projectSettingsRoot } from '../../storage/projectDataDirectory/projectDataDirectory'

/**
 * Where a project's AI provider accounts come from: the Agent Center global
 * accounts, another project's accounts, or the project's own accounts.
 */
export const providerSourceSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('global') }).strict(),
  z.object({ type: z.literal('own') }).strict(),
  z.object({ type: z.literal('project'), path: z.string().min(1).max(4096) }).strict(),
])
export type ProviderSource = z.infer<typeof providerSourceSchema>

const MAX_SHARE_DEPTH = 8

const samePath = (props: { a: string; b: string }): boolean =>
  resolve(props.a) === resolve(props.b)

/** The pseudo project root that owns the Agent Center global provider accounts. */
export function globalProviderRoot(): { root: string | null } {
  const root = process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT?.trim()
  return { root: root ? resolve(root) : null }
}

/**
 * The directory that holds a root's private settings. The desktop app keeps
 * each project's settings in its app data folder (named by the registered
 * project id), so another project's settings can be found when it shares its
 * accounts.
 */
export function settingsRootFor(props: { root: string }): { settingsRoot: string } {
  const global = globalProviderRoot().root
  if (global && samePath({ a: props.root, b: global })) return { settingsRoot: global }
  const own = process.env.AGENT_CENTER_SETTINGS_ROOT
  const projectRoot = process.env.AC_ROOT
  if (own && projectRoot && samePath({ a: props.root, b: projectRoot }))
    return { settingsRoot: own }
  if (process.env.AGENT_CENTER_PROJECT_SETTINGS_DIR)
    return { settingsRoot: projectSettingsRoot({ root: props.root }) }
  return { settingsRoot: own || props.root }
}

const sourceFile = (props: { root: string }): string =>
  join(settingsRootFor(props).settingsRoot, '.agent-center', 'provider-source.json')

/**
 * The provider source a root has chosen. Without a choice, every project uses
 * the global accounts when the desktop app provides them. Provider settings a
 * project saved earlier stay on disk and return when it chooses its own accounts.
 */
export function readProviderSource(props: { root: string }): {
  source: ProviderSource
  explicit: boolean
} {
  const global = globalProviderRoot().root
  if (global && samePath({ a: props.root, b: global }))
    return { source: { type: 'own' }, explicit: false }
  try {
    const parsed = providerSourceSchema.safeParse(
      JSON.parse(readFileSync(sourceFile(props), 'utf8')),
    )
    if (parsed.success) return { source: parsed.data, explicit: true }
  } catch {
    /* A missing or unreadable choice falls back to the default. */
  }
  return { source: global ? { type: 'global' } : { type: 'own' }, explicit: false }
}

/** Whether a project has provider settings of its own saved, used or not. */
export function hasOwnProviderSettings(props: { root: string }): { saved: boolean } {
  return {
    saved: existsSync(
      join(settingsRootFor(props).settingsRoot, '.agent-center', 'agent-models.json'),
    ),
  }
}

/** Follows shared projects to the root whose accounts this root uses. */
export function resolveProviderRoot(props: { root: string }): {
  providerRoot: string
  chain: string[]
} {
  const global = globalProviderRoot().root
  const chain: string[] = []
  let current = resolve(props.root)
  for (let depth = 0; depth < MAX_SHARE_DEPTH; depth++) {
    chain.push(current)
    const source = readProviderSource({ root: current }).source
    if (source.type === 'own') return { providerRoot: current, chain }
    if (source.type === 'global') return { providerRoot: global ?? current, chain }
    const next = resolve(source.path)
    if (chain.some((path) => samePath({ a: path, b: next })))
      return { providerRoot: current, chain }
    current = next
  }
  return { providerRoot: current, chain }
}

export async function writeProviderSource(props: {
  root: string
  source: ProviderSource
}): Promise<{ source: ProviderSource; providerRoot: string }> {
  const source = providerSourceSchema.parse(props.source)
  const global = globalProviderRoot().root
  if (global && samePath({ a: props.root, b: global }))
    throw new Error('The Agent Center accounts always use their own providers.')
  if (source.type === 'global' && !global)
    throw new Error('Global provider accounts are available in the desktop app.')
  if (source.type === 'project') {
    if (!isAbsolute(source.path) || !existsSync(join(source.path, '.git')))
      throw new Error('Choose another Agent Center project to share accounts with.')
    if (samePath({ a: source.path, b: props.root }))
      throw new Error('A project cannot share accounts with itself.')
    const target = resolveProviderRoot({ root: source.path })
    if (target.chain.some((path) => samePath({ a: path, b: props.root })))
      throw new Error('That project already uses this project’s accounts.')
  }
  const file = sourceFile({ root: props.root })
  const directory = join(
    settingsRootFor({ root: props.root }).settingsRoot,
    '.agent-center',
  )
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, `${JSON.stringify(source, null, 2)}\n`, { mode: 0o600 })
  await chmod(temporary, 0o600)
  await rename(temporary, file)
  return { source, providerRoot: resolveProviderRoot({ root: props.root }).providerRoot }
}
