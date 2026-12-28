import { existsSync, watch, type FSWatcher } from 'node:fs'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { withWorktreeSnapshot } from '../../src/core/git/worktreeSnapshot/worktreeSnapshot'
import { agentTrees } from '../../src/core/git/previewPromotion/previewPromotion'
import { runGitOrThrow } from '../../src/core/git/runGit/runGit'
import { removeLegacyPreviewSources } from '../../src/core/storage/migrateProjectData/migrateProjectData'

const directories = ['src', 'desktop', 'public', 'packages']
const files = ['index.html', 'vite.config.ts', 'tsconfig.json', 'package.json']
const sources = [...directories, ...files]
const git = (root: string, args: string[]) =>
  runGitOrThrow({ root, args, isolateEnv: true, trim: false })

// Only real source files enter the copy. In particular, don't traverse dependency
// links, generated desktop bundles, or links pointing out of a worktree.
async function readSources(root: string) {
  const contents = new Map<string, Buffer>()
  async function visit(folder: string): Promise<void> {
    const entries = await readdir(join(root, folder), { withFileTypes: true })
    await Promise.all(
      entries.map(async (entry) => {
        if (entry.name.startsWith('.') || entry.name === 'node_modules') return
        if (!folder && !sources.includes(entry.name)) return
        const name = join(folder, entry.name)
        if (entry.isDirectory()) await visit(name)
        if (entry.isFile()) contents.set(name, await readFile(join(root, name)))
      }),
    )
  }
  await visit('')
  return contents
}

async function sync(
  root: string,
  next: Map<string, Buffer>,
  previous = new Map<string, Buffer>(),
) {
  await Promise.all(
    [...previous.keys()]
      .filter((name) => !next.has(name))
      .map((name) => rm(join(root, name), { force: true })),
  )
  await Promise.all(
    [...next].map(async ([name, data]) => {
      if (previous.get(name)?.equals(data)) return
      const file = join(root, name)
      await mkdir(dirname(file), { recursive: true })
      await writeFile(file, data)
    }),
  )
}

async function overlay(props: {
  root: string
  path: string
  stage: string
  head: string
}) {
  const base = (await git(props.root, ['merge-base', 'HEAD', props.head])).trim()
  const extra = (
    await git(props.path, [
      'ls-files',
      '--others',
      '--exclude-standard',
      '-z',
      '--',
      ...sources,
    ])
  )
    .split('\0')
    .filter(Boolean)
  const patch = await git(props.path, [
    'diff',
    '--no-ext-diff',
    '--no-textconv',
    '--no-renames',
    '--binary',
    base,
    '--',
    ...sources,
  ])
  if (!patch && !extra.length) return
  // Preview opens the shared database. Keep migration work in the agent tree.
  if (
    /^diff --git .*?(databaseSchema|migration)|^\+.*\bmigrations\s*:/im.test(patch) ||
    extra.some((name) => /databaseSchema|migration/i.test(name))
  )
    throw new Error('Database changes require a reviewed checkout.')
  if (/^(new file mode|new mode) (120000|160000)/m.test(patch))
    throw new Error('Cannot preview links or submodules.')
  const additions = new Map<string, Buffer>()
  if (extra.length) {
    const tree = await readSources(props.path)
    extra.forEach((name) => {
      const data = tree.get(name)
      if (!data) return
      if (existsSync(join(props.stage, name)))
        throw new Error('Conflicting addition: ' + name)
      additions.set(name, data)
    })
  }
  // git apply checks the entire patch before writing. The stage lives outside
  // the repository so neither the checkout nor its index can be modified.
  const apply = (input: string) =>
    runGitOrThrow({
      root: props.stage,
      args: ['apply', '--no-index', '--whitespace=nowarn', '-'],
      input,
      isolateEnv: true,
    })
  if (patch) {
    try {
      await apply(patch)
    } catch (error) {
      // Main may already contain part of an agent edit. Let Git reconcile
      // the shared lines, then apply only the remaining changes to our copy.
      const main = (await git(props.root, ['rev-parse', 'HEAD'])).trim()
      if (main === base) throw error
      const paths = (
        await git(props.path, [
          'diff',
          '--no-renames',
          '--name-only',
          '-z',
          props.head,
          '--',
          ...sources,
        ])
      )
        .split('\0')
        .filter(Boolean)
      const remaining = await withWorktreeSnapshot({
        root: props.path,
        head: props.head,
        paths,
        run: async ({ tree, git }) => {
          const revision = (
            await git([
              'commit-tree',
              tree,
              '-p',
              props.head,
              '-m',
              'Preview worktree edits',
            ])
          ).trim()
          const merged = (
            await git(['merge-tree', '--write-tree', main, revision])
          ).trim()
          return git([
            'diff',
            '--no-ext-diff',
            '--no-textconv',
            '--no-renames',
            '--binary',
            main,
            merged,
            '--',
            ...sources,
          ])
        },
      })
      if (remaining) await apply(remaining)
    }
  }
  await sync(props.stage, additions)
}

export async function refreshPreviewSources(props: {
  root: string
  destination: string
  previous?: Map<string, Buffer>
}) {
  const trees = await agentTrees(props.root)
  const stage = await mkdtemp(join(tmpdir(), 'ac-preview-'))
  const skipped: string[] = []
  try {
    await sync(stage, await readSources(props.root))
    for (const tree of trees) {
      try {
        await overlay({ root: props.root, path: tree.path, head: tree.head, stage })
      } catch (error) {
        skipped.push(tree.path)
        console.warn('Preview skipped', tree.path, String(error))
      }
    }
    const contents = await readSources(stage)
    await sync(props.destination, contents, props.previous)
    return { contents, skipped }
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}

export async function watchPreviewSources(props: { root: string }) {
  // A temporary folder outside the project, removed on close. Dependencies
  // resolve through a link to the checkout's node_modules; the ignore entry has
  // no trailing slash so it also matches the link, which keeps Tailwind from
  // scanning the dependency tree.
  const destination = await mkdtemp(join(tmpdir(), 'agent-center-preview-'))
  // Earlier Previews staged inside the checkout's `.agent-center/`.
  await removeLegacyPreviewSources({ root: props.root }).catch(() => undefined)
  await symlink(
    join(props.root, 'node_modules'),
    join(destination, 'node_modules'),
    'dir',
  )
  await writeFile(join(destination, '.gitignore'), 'node_modules\n')
  let previous: Map<string, Buffer> | undefined
  let watchers: FSWatcher[] = []
  let signature = ''
  let pending = true
  let running = false
  let stopped = false
  async function tick() {
    if (running || stopped) return
    running = true
    try {
      const trees = await agentTrees(props.root)
      const key = JSON.stringify(trees)
      if (key !== signature) {
        watchers.forEach((w) => w.close())
        watchers = []
        const changed = () => {
          pending = true
        }
        ;[props.root, ...trees.map((tree) => tree.path)].forEach((root) => {
          watchers.push(
            watch(root, (_, name) => {
              if (!name || files.includes(name)) changed()
            }),
          )
          directories.forEach((dir) => {
            const path = join(root, dir)
            if (existsSync(path))
              watchers.push(
                watch(path, { recursive: true }, (_, name) => {
                  if (!name?.startsWith('.build')) changed()
                }),
              )
          })
        })
        signature = key
        pending = true
      }
      if (!pending) return
      pending = false
      const result = await refreshPreviewSources({
        root: props.root,
        destination,
        previous,
      })
      previous = result.contents
    } finally {
      running = false
    }
  }
  await tick()
  const timer = setInterval(
    () =>
      void tick().catch((error) => {
        pending = true
        console.warn('Could not refresh Preview', error)
      }),
    1200,
  )
  return {
    destination,
    async close() {
      stopped = true
      clearInterval(timer)
      watchers.forEach((w) => w.close())
      while (running) await new Promise((resolve) => setTimeout(resolve, 50))
      await rm(destination, { recursive: true, force: true })
    },
  }
}
