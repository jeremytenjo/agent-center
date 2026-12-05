import { existsSync } from 'node:fs'
import { readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

/**
 * One-shot migration from the former Feature Manager names to Agent Center.
 *
 * It renames every project state directory, rewrites the schema import in
 * project configs, and updates stored agent types and conversation snapshots.
 * It is idempotent and does not leave runtime compatibility paths behind.
 *
 * Usage: npm run migrate:agent-center -- [--root <path>] [--dry-run]
 */

const args = process.argv.slice(2)
const dryRun = args.includes('--dry-run')
const rootFlag = args.indexOf('--root')
const root = resolve(
  rootFlag >= 0 ? (args[rootFlag + 1] ?? process.cwd()) : process.cwd(),
)

const skipDirectories = new Set([
  'node_modules',
  '.git',
  'dist',
  'dist-embed',
  'release',
  '.build',
])

type Action = { action: string; path: string }

const actions: Action[] = []

const record = (props: { action: string; path: string }): void => {
  actions.push(props)
}

async function walk(props: {
  directory: string
  visit: (directory: string) => Promise<void>
}): Promise<void> {
  let entries
  try {
    entries = await readdir(props.directory, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (skipDirectories.has(entry.name)) continue
    const child = join(props.directory, entry.name)
    await props.visit(child)
    await walk({ directory: child, visit: props.visit })
  }
}

const inWorktree = (path: string): boolean => path.includes('worktrees')

/**
 * Merges legacy state into a directory the new build already created. Newer
 * target files win; a conflicting legacy file is kept beside it with a
 * `.pre-migration` suffix instead of being discarded.
 */
async function mergeDirectories(source: string, target: string): Promise<void> {
  for (const entry of await readdir(source, { withFileTypes: true })) {
    const from = join(source, entry.name)
    const to = join(target, entry.name)
    if (!existsSync(to)) {
      await rename(from, to)
      continue
    }
    if (entry.isDirectory() && (await stat(to)).isDirectory()) {
      await mergeDirectories(from, to)
      await rm(from, { recursive: true, force: true })
      continue
    }
    const backup = `${to}.pre-migration`
    if (!existsSync(backup)) await rename(from, backup)
    else await rm(from, { recursive: true, force: true })
  }
}

/** Reads the new state directory, or the legacy one during a dry run. */
const stateDirectory = (): string => {
  const current = join(root, '.agent-center')
  return existsSync(current) ? current : join(root, '.feature-manager')
}

async function migrateStateDirectories(): Promise<void> {
  const legacy: string[] = []
  await walk({
    directory: root,
    visit: async (directory) => {
      if (directory.endsWith(join('', '.feature-manager')) && !inWorktree(directory)) {
        legacy.push(directory)
      }
    },
  })
  // Deepest first so nesting does not invalidate the list.
  legacy.sort((left, right) => right.length - left.length)
  for (const directory of legacy) {
    const target = directory.replace(/\.feature-manager$/, '.agent-center')
    record({
      action: existsSync(target) ? 'merge state directory' : 'rename state directory',
      path: directory,
    })
    if (dryRun) continue
    if (existsSync(target)) {
      await mergeDirectories(directory, target)
      await rm(directory, { recursive: true, force: true })
    } else {
      await rename(directory, target)
    }
  }
}

async function collectSourceFiles(directory: string, out: string[]): Promise<void> {
  let entries
  try {
    entries = await readdir(directory, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (skipDirectories.has(entry.name) || entry.name === 'worktrees') continue
      await collectSourceFiles(join(directory, entry.name), out)
    } else if (/\.(ts|tsx|mts|cts)$/.test(entry.name)) {
      out.push(join(directory, entry.name))
    }
  }
}

/**
 * Rewrites the schema import in the project config, feature definitions, and
 * installed type declarations. Only Agent Center contract imports are touched.
 */
async function migrateImports(): Promise<void> {
  const files: string[] = []
  await collectSourceFiles(root, files)
  for (const file of files) {
    const source = await readFile(file, 'utf8')
    if (!source.includes('@feature-manager/schemas')) continue
    record({ action: 'rewrite schema import', path: file })
    if (!dryRun) {
      await writeFile(
        file,
        source.replace(/@feature-manager\/schemas/g, '@agent-center/schemas'),
      )
    }
  }
}

async function migrateAgentTypes(): Promise<void> {
  const file = join(stateDirectory(), 'agent-types.json')
  if (!existsSync(file)) return
  let parsed: { schemaVersion?: number; types?: { id?: string; builtIn?: boolean }[] }
  try {
    parsed = JSON.parse(await readFile(file, 'utf8'))
  } catch {
    record({ action: 'skip (invalid JSON)', path: file })
    return
  }
  if (!Array.isArray(parsed.types)) return
  const kept = parsed.types.filter((type) => type.id !== 'feature-manager')
  if (kept.length === parsed.types.length) return
  record({ action: 'drop legacy built-in agent type', path: file })
  if (!dryRun) {
    await writeFile(file, `${JSON.stringify({ ...parsed, types: kept }, null, 2)}\n`)
  }
}

async function migrateConversations(): Promise<void> {
  const directory = join(stateDirectory(), 'conversations')
  if (!existsSync(directory)) return
  const files = (await readdir(directory)).filter((name) => name.endsWith('.json'))
  for (const name of files) {
    const file = join(directory, name)
    let conversation: { typeId?: string; typeName?: string }
    try {
      conversation = JSON.parse(await readFile(file, 'utf8'))
    } catch {
      record({ action: 'skip (invalid JSON)', path: file })
      continue
    }
    if (conversation.typeId !== 'feature-manager') continue
    record({ action: 'update conversation type', path: file })
    if (!dryRun) {
      await writeFile(
        file,
        `${JSON.stringify(
          { ...conversation, typeId: 'feature-agent', typeName: 'Feature Agent' },
          null,
          2,
        )}\n`,
      )
    }
  }
}

async function migrateModelSettings(): Promise<void> {
  const file = join(stateDirectory(), 'agent-models.json')
  if (!existsSync(file)) return
  const source = await readFile(file, 'utf8')
  if (!source.includes('scripts/fm') && !source.includes('src/cli/fm.ts')) return
  record({ action: 'update CLI command override', path: file })
  if (!dryRun) {
    await writeFile(
      file,
      source
        .replace(/scripts\/fm\b/g, 'scripts/ac')
        .replace(/src\/cli\/fm\.ts/g, 'src/cli/ac.ts'),
    )
  }
}

await migrateStateDirectories()
await migrateImports()
await migrateAgentTypes()
await migrateConversations()
await migrateModelSettings()

if (actions.length === 0) {
  console.log(`Nothing to migrate under ${root}.`)
} else {
  for (const entry of actions) console.log(`${entry.action}: ${entry.path}`)
  console.log(
    dryRun
      ? `\n${actions.length} change(s) planned. Re-run without --dry-run to apply.`
      : `\n${actions.length} change(s) applied.`,
  )
}
