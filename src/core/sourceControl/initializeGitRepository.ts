import { runGitOrThrow } from '../git/runGit/runGit'
import { readGitCheckout } from './sourceControl'

/**
 * Turns the project folder into a Git repository (`git init`) when it is not in
 * one yet. Nothing is staged or committed: which files belong in the first
 * commit is the person's call, and a folder may hold secrets.
 */
export async function initializeGitRepository(props: {
  root: string
}): Promise<{ initialized: boolean }> {
  if ((await readGitCheckout({ root: props.root })).isRepo) return { initialized: false }
  await runGitOrThrow({ root: props.root, args: ['init'] })
  return { initialized: true }
}
