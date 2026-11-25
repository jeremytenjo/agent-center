import { existsSync } from 'node:fs'
import { readdir, readFile, rename, writeFile } from 'node:fs/promises'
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
    if (existsSync(target)) {
      record({ action: 'skip (target exists)', path: directory })
      continue
    }
    record({ action: 'rename state directory', path: directory })
    if (!dryRun) await rename(directory, target)
  }
}

async function migrateConfigs(): Promise<void> {
  const configs: string[] = []
  const candidates = [join(root, 'agent-center.config.ts')]
  await walk({
    directory: root,
    visit: async (directory) => {
      const candidate = join(directory, 'agent-center.config.ts')
      if (existsSync(candidate)) configs.push(candidate)
    },
  })
  for (const candidate of new Set([...candidates, ...configs])) {
    if (!existsSync(candidate)) continue
    const source = await readFile(candidate, 'utf8')
    if (!source.includes('@feature-manager/schemas')) continue
    record({ action: 'rewrite schema import', path: candidate })
    if (!dryRun) {
      await writeFile(
        candidate,
        source.replace(/@feature-manager\/schemas/g, '@agent-center/schemas'),
      )
    }
  }
}

async function migrateAgentTypes(): Promise<void> {
  const file = join(stateDirectory(), 'agent-types.json')
  if (!existsSync(file)) return
  const parsed = JSON.parse(await readFile(file, 'utf8')) as {
    schemaVersion?: number
    types?: { id?: string; builtIn?: boolean }[]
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
    const conversation = JSON.parse(await readFile(file, 'utf8')) as {
      typeId?: string
      typeName?: string
    }
    if (conversation.typeId !== 'feature-manager') continue
    record({ action: 'update conversation type', path: file })
    if (!dryRun) {
      await writeFile(
        file,
        `${JSON.stringify(
          { ...conversation, typeId: 'agent-center', typeName: 'Agent Center' },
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
await migrateConfigs()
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
