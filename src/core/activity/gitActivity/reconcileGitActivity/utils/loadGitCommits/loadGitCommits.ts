import {
  readGitCommits,
  readGitCommitWithoutDiff,
  type IndexedGitCommit,
} from '../../../readGitRepository/readGitRepository'

/**
 * Reads commits in batches of 50. A failing batch is retried one commit at a
 * time, so a missing or oversized object does not drop its neighbors; a commit
 * that still fails is unavailable, and is stored without its diff when new.
 */
export async function loadGitCommits(props: {
  root: string
  revisions: string[]
  featuresPath: string
  shallowBoundaries: Set<string>
  indexed: (oid: string) => unknown
}): Promise<{ loaded: IndexedGitCommit[]; unavailable: string[] }> {
  const loaded: IndexedGitCommit[] = []
  const unavailable: string[] = []
  const read = async (revisions: string[]) =>
    (
      await readGitCommits({
        root: props.root,
        revisions,
        featuresPath: props.featuresPath,
        shallowBoundaries: props.shallowBoundaries,
      })
    ).commits
  for (let index = 0; index < props.revisions.length; index += 50) {
    const batch = props.revisions.slice(index, index + 50)
    try {
      loaded.push(...(await read(batch)))
    } catch {
      for (const oid of batch) {
        try {
          loaded.push(...(await read([oid])))
        } catch {
          unavailable.push(oid)
          if (props.indexed(oid)) continue
          const fallback = await readGitCommitWithoutDiff({
            root: props.root,
            oid,
          }).catch(() => undefined)
          if (fallback) loaded.push(fallback.commit)
        }
      }
    }
  }
  return { loaded, unavailable }
}
