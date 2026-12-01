import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

/**
 * A commit of the working folder as it is now: tracked edits plus untracked
 * files that are not ignored. It is built in a temporary index, so the
 * branch, the real index, and the stash are left alone, and nothing points at
 * the commit, so git collects it later.
 */
export function workingTreeCommit(props: { repo: string }): { commit: string } {
  const directory = mkdtempSync(join(tmpdir(), 'ac-smoke-index-'))
  const env = { ...process.env, GIT_INDEX_FILE: join(directory, 'index') }
  const git = (args: string[]) =>
    execFileSync('git', args, { cwd: props.repo, env, encoding: 'utf8' }).trim()
  try {
    git(['read-tree', 'HEAD'])
    git(['add', '--all'])
    const tree = git(['write-tree'])
    return {
      commit: git([
        'commit-tree',
        tree,
        '-p',
        'HEAD',
        '-m',
        'Smoke test of the working folder',
      ]),
    }
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}
