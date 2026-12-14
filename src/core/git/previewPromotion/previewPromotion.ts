import { existsSync } from 'node:fs'
import { realpath } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { runGitOrThrow, runGit } from '../runGit/runGit'
import { z } from 'zod'

const git = (root: string, args: string[]) =>
  runGitOrThrow({ root, args, isolateEnv: true })
export async function agentTrees(root: string) {
  if (!existsSync(join(root, '.git'))) return []
  const listing = await git(root, ['worktree', 'list', '--porcelain', '-z'])
  const parent = join(await realpath(root), '.agent-center', 'worktrees')
  return listing.split('\0\0').flatMap((record) => {
    const [location, head, branch] = record.split('\0')
    const path = location.slice('worktree '.length)
    const id = relative(parent, path).split(sep)
    if (
      id.length !== 2 ||
      id.includes('..') ||
      branch !== 'branch refs/heads/ac/' + id.join('/') ||
      !existsSync(join(path, '.git'))
    )
      return []
    return [
      {
        path,
        head: head.slice(5),
        branch: 'ac/' + id.join('/'),
        conversation: id[0] === 'conversations',
      },
    ]
  })
}

const hash = z.string().regex(/^[0-9a-f]{40,64}$/)
const selection = z.object({
  main: hash,
  selected: z.array(z.object({ branch: z.string(), head: hash })).max(100),
})
export type PromotionSelection = z.infer<typeof selection>
export type PromotionCandidate = {
  branch: string
  head: string
  commits: string[]
  files: string[]
  blocked?: string
}

export async function promotionCandidates(props: { repo: string; main: string }) {
  const trees = await agentTrees(props.repo)
  const candidates = await Promise.all(
    trees.map(async (tree) => {
      const range = props.main + '..' + tree.head
      const [dirty, log] = await Promise.all([
        git(tree.path, [
          'status',
          '--porcelain',
          '--no-renames',
          '-z',
          '--untracked-files=all',
        ]),
        git(props.repo, ['log', '--format=%h %s', range]),
      ])
      if (!dirty && !log) return
      const files = (
        await git(props.repo, [
          'diff',
          '--name-only',
          '--no-renames',
          '-z',
          props.main + '...' + tree.head,
        ])
      )
        .split('\0')
        .filter(Boolean)
      const changed = dirty
        .split('\0')
        .filter(Boolean)
        .map((line) => line.slice(3))
      const names = [...new Set([...files, ...changed])]
      if (!names.length) return
      const blocked =
        !tree.conversation || names.some((name) => name.startsWith('features/'))
          ? 'Use the feature merge review for this work.'
          : dirty
            ? 'Waiting for the agent to commit its changes.'
            : names.some((name) => /databaseSchema|migration/i.test(name))
              ? 'Database changes need a separate review.'
              : undefined
      return {
        branch: tree.branch,
        head: tree.head,
        commits: log.split('\n').filter(Boolean),
        files: names,
        blocked,
      }
    }),
  )
  return {
    candidates: candidates.filter((item): item is NonNullable<typeof item> =>
      Boolean(item),
    ),
  }
}

// Build the complete merge in Git's object store. Only the final fast-forward
// touches the checkout, so a conflict in any selection leaves main unchanged.
export async function preparePromotion(props: { repo: string; request: unknown }) {
  const { main, selected } = selection.parse(props.request)
  const gitHere = (...args: string[]) => git(props.repo, args)
  const checkMain = async () => {
    if ((await gitHere('rev-parse', 'refs/heads/main')) !== main)
      throw new Error('Local main changed. Review the promotion again.')
    if (selected.length && (await gitHere('symbolic-ref', '--short', 'HEAD')) !== 'main')
      throw new Error('Switch the Agent Center checkout to main before merging changes.')
  }
  await checkMain()
  if (!selected.length) return { commit: main, apply: checkMain }
  const validateSelection = async () => {
    const { candidates } = await promotionCandidates({ repo: props.repo, main })
    const chosen = candidates.filter((item) =>
      selected.some((s) => s.branch === item.branch && s.head === item.head),
    )
    if (chosen.length !== selected.length || chosen.some((item) => item.blocked))
      throw new Error(
        'The selected work changed or is no longer ready. Review the promotion again.',
      )
    if (await gitHere('diff', '--cached', '--name-only'))
      throw new Error('Finish the staged changes in the Agent Center checkout first.')
    return chosen
  }
  const chosen = await validateSelection()
  let commit = main
  for (const item of chosen) {
    const result = await runGit({
      root: props.repo,
      args: ['merge-tree', '--write-tree', commit, item.head],
      isolateEnv: true,
    })
    if (!result.ok)
      throw new Error(
        'Cannot merge ' +
          item.branch +
          '. ' +
          (result.stderr ||
            result.stdout
              .split('\n')
              .filter((line) => line.startsWith('CONFLICT'))
              .join(' ') ||
            'Resolve the conflicts and try again.'),
      )
    const tree = result.stdout.split('\n')[0]
    commit = await gitHere(
      'commit-tree',
      tree,
      '-p',
      commit,
      '-p',
      item.head,
      '-m',
      'Merge ' + item.branch + ' into main',
    )
  }
  return {
    commit,
    apply: async () => {
      await validateSelection()
      await checkMain()
      await gitHere('merge', '--ff-only', '--no-overwrite-ignore', commit)
    },
  }
}
