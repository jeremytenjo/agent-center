import { runGit } from '../../../git/runGit/runGit'

/**
 * Resolve which project-relative paths Git ignores. Paths are sent with
 * NUL separators so names with spaces or newlines stay intact. `check-ignore`
 * exits 1 when nothing is ignored, so its output is read whatever the status.
 */
export async function readIgnoredPaths(props: {
  root: string
  paths: string[]
}): Promise<{ ignored: Set<string> }> {
  if (props.paths.length === 0) return { ignored: new Set<string>() }
  const result = await runGit({
    root: props.root,
    args: ['check-ignore', '--stdin', '-z'],
    input: props.paths.join('\0') + '\0',
  })
  return { ignored: new Set(result.stdout.split('\0').filter(Boolean)) }
}
