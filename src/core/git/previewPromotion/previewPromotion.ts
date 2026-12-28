import { projectDataDirectory } from '../../storage/projectDataDirectory/projectDataDirectory'
import { existsSync } from 'node:fs'
import { realpath } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { runGitOrThrow, runGit } from '../runGit/runGit'
import { withWorktreeSnapshot } from '../worktreeSnapshot/worktreeSnapshot'
import { z } from 'zod'

const git = (root: string, args: string[]) =>
  runGitOrThrow({ root, args, isolateEnv: true })
export async function agentTrees(root: string) {
  if (!existsSync(join(root, '.git'))) return []
  const listing = await git(root, ['worktree', 'list', '--porcelain', '-z'])
  // Git lists worktrees by their real path; app data may sit behind a link.
  const parentPath = join(
    projectDataDirectory({ root: await realpath(root) }),
    'worktrees',
  )
  const parent = await realpath(parentPath).catch(() => parentPath)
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
  selected: z
    .array(
      z.object({
        branch: z.string(),
        head: hash,
        draft: hash.optional(),
        message: z
          .string()
          .trim()
          .min(1)
          .max(200)
          .regex(/^[^\r\n\0]+$/)
          .optional(),
      }),
    )
    .max(100),
})
export type PromotionSelection = z.infer<typeof selection>
export type PromotionCandidate = {
  branch: string
  head: string
  draft?: string
  commits: string[]
  files: string[]
  blocked?: string
}

async function worktreeChanges(root: string) {
  const dirty = await git(root, [
    'status',
    '--porcelain',
    '--no-renames',
    '-z',
    '--untracked-files=all',
  ])
  const records = dirty.split('\0').filter(Boolean)
  return {
    changed: records.map((line) => line.slice(3)),
    staged: records.some((line) => !line.startsWith(' ') && !line.startsWith('??')),
  }
}

async function reviewTree({
  repo,
  main,
  tree,
  expectedDraft,
}: {
  repo: string
  main: string
  tree: Awaited<ReturnType<typeof agentTrees>>[number]
  expectedDraft?: string
}) {
  const range = main + '..' + tree.head
  const [{ changed, staged }, log] = await Promise.all([
    worktreeChanges(tree.path),
    git(repo, ['log', '--format=%h %s', range]),
  ])
  if (!changed.length && !log) return
  const files = (
    await git(repo, [
      'diff',
      '--name-only',
      '--no-renames',
      '-z',
      main + '...' + tree.head,
    ])
  )
    .split('\0')
    .filter(Boolean)
  const names = [...new Set([...files, ...changed])]
  if (!names.length) return
  let blocked: string | undefined
  let draft: string | undefined
  let diff: string | undefined
  if (!tree.conversation || names.some((name) => name.startsWith('features/')))
    blocked = 'Use the feature merge review for this work.'
  else if (names.some((name) => /databaseSchema|migration/i.test(name)))
    blocked = 'Database changes need a separate review.'
  else if (changed.length) {
    if (staged) blocked = 'Finish staged changes in the agent worktree first.'
    else if (
      changed.some(
        (name) =>
          !/^(src|desktop|public|packages|tests|e2e)\/|^(index\.html|vite\.config\.ts|tsconfig\.json|package(-lock)?\.json)$/.test(
            name,
          ),
      )
    )
      blocked =
        'Ask the agent to review and commit files outside the app and tests first.'
    else
      draft = await withWorktreeSnapshot({
        root: tree.path,
        head: tree.head,
        paths: changed,
        run: async ({ tree: snapshot, git }) => {
          if (snapshot === expectedDraft) {
            diff = (
              await git([
                'diff',
                '--no-ext-diff',
                '--no-textconv',
                '--no-color',
                tree.head,
                snapshot,
              ])
            ).slice(0, 36_000)
          }
          return snapshot
        },
      })
  }
  return {
    candidate: {
      branch: tree.branch,
      head: tree.head,
      commits: log.split('\n').filter(Boolean),
      files: names,
      draft,
      blocked,
    },
    changed,
    diff,
  }
}

export async function promotionDiff(props: { repo: string; request: unknown }) {
  const { branch, head, draft } = z
    .object({ branch: z.string(), head: hash, draft: hash })
    .strict()
    .parse(props.request)
  const tree = (await agentTrees(props.repo)).find(
    (item) => item.branch === branch && item.head === head && item.conversation,
  )
  const review =
    tree &&
    (await reviewTree({
      repo: props.repo,
      main: 'refs/heads/main',
      tree,
      expectedDraft: draft,
    }))
  if (!review?.diff)
    throw new Error('Agent edits changed or are unavailable. Review the promotion again.')
  return { branch, files: review.changed, diff: review.diff }
}

export async function promotionCandidates(props: { repo: string; main: string }) {
  const trees = await agentTrees(props.repo)
  const candidates = await Promise.all(
    trees.map(async (tree) => {
      return (await reviewTree({ ...props, tree }))?.candidate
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
      selected.some(
        (s) => s.branch === item.branch && s.head === item.head && s.draft === item.draft,
      ),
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
  const trees = await agentTrees(props.repo)
  const drafts: { path: string; branch: string; head: string; revision: string }[] = []
  let commit = main
  for (const item of chosen) {
    let revision = item.head
    const message = item.draft
      ? selected.find((entry) => entry.branch === item.branch)?.message
      : undefined
    if (item.draft) {
      if (!message) throw new Error('Enter a commit message for the selected changes.')
      const source = trees.find(
        (tree) => tree.branch === item.branch && tree.head === item.head,
      )
      if (!source)
        throw new Error('The agent worktree changed. Review the promotion again.')
      revision = await withWorktreeSnapshot({
        root: source.path,
        head: item.head,
        paths: (await worktreeChanges(source.path)).changed,
        persist: true,
        run: async ({ tree, git }) => {
          if (tree !== item.draft)
            throw new Error('Agent edits changed. Review the promotion again.')
          return (await git(['commit-tree', tree, '-p', item.head, '-m', message])).trim()
        },
      })
      drafts.push({ path: source.path, branch: item.branch, head: item.head, revision })
    }
    const result = await runGit({
      root: props.repo,
      args: ['merge-tree', '--write-tree', commit, revision],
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
      revision,
      '-m',
      message ? 'Merge: ' + message : 'Merge ' + item.branch + ' into main',
    )
  }
  return {
    commit,
    apply: async () => {
      await validateSelection()
      await checkMain()
      // Advance only the reviewed conversation branch. Materialize its index
      // from the reviewed tree without ever writing to the agent's source files.
      for (const draft of drafts) {
        await git(draft.path, [
          'update-ref',
          'refs/heads/' + draft.branch,
          draft.revision,
          draft.head,
        ])
        await git(draft.path, ['read-tree', '-i', '-m', draft.head, draft.revision])
      }
      await gitHere('merge', '--ff-only', '--no-overwrite-ignore', commit)
    },
  }
}
