import { mkdtemp, mkdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runGitOrThrow } from '../runGit/runGit'

// Preview and the review dialog must not stage files or persist unreviewed blobs.
// Only a confirmed promotion needs its objects in the repository.
export async function withWorktreeSnapshot<T>(props: {
  root: string
  head: string
  paths: string[]
  persist?: boolean
  run: (props: { tree: string; git: (args: string[]) => Promise<string> }) => Promise<T>
}) {
  const dir = await mkdtemp(join(tmpdir(), 'ac-review-'))
  try {
    const env: Record<string, string> = {
      GIT_INDEX_FILE: join(dir, 'index'),
      GIT_LITERAL_PATHSPECS: '1',
    }
    if (!props.persist) {
      env.GIT_OBJECT_DIRECTORY = join(dir, 'objects')
      await mkdir(env.GIT_OBJECT_DIRECTORY)
      env.GIT_ALTERNATE_OBJECT_DIRECTORIES = await runGitOrThrow({
        root: props.root,
        args: ['rev-parse', '--path-format=absolute', '--git-path', 'objects'],
        isolateEnv: true,
      })
    }
    const git = (args: string[]) =>
      runGitOrThrow({ root: props.root, args, env, isolateEnv: true, trim: false })
    await git(['read-tree', props.head])
    if (props.paths.length) await git(['add', '-A', '--', ...props.paths])
    const tree = (await git(['write-tree'])).trim()
    return await props.run({ tree, git })
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}
