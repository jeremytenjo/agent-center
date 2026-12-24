import { gitObjectId } from '../../../contract'
import { readGit } from '../../../readGitRepository/readGitRepository'
import type { GitSnapshot } from '../../reconcileGitActivity'

/**
 * Walks up to `limit` commits back from the unknown revisions, stopping at the
 * previous snapshot's tips unless a pending frontier or a deepened history
 * needs a full walk. Returns `rev-list --parents` lines and unavailable objects.
 */
export async function walkGitTopology(props: {
  root: string
  unknown: string[]
  previous?: GitSnapshot
  deepened: boolean
  indexed: (oid: string) => unknown
  limit: number
}): Promise<{ topology: string[]; unavailable: string[] }> {
  if (!props.unknown.length) return { topology: [], unavailable: [] }
  const { previous } = props
  // batch-check tolerates missing objects and does not attempt a promisor fetch.
  const { present, missing } = await inspectGitObjects({
    root: props.root,
    revisions: props.unknown,
  })
  const unavailable = missing
  if (!present.length) return { topology: [], unavailable }
  try {
    const known = props.deepened
      ? []
      : [
          ...new Set([
            ...Object.values(previous?.refs ?? {}).flatMap((ref) =>
              ref.commit ? [ref.commit] : [],
            ),
            ...Object.values(previous?.heads ?? {}).flatMap((head) =>
              head.oid ? [head.oid] : [],
            ),
          ]),
        ]
          .filter(props.indexed)
          .slice(0, 1024)
    // Finish the already pending frontier independently of a newer baseline.
    const stop = previous?.frontier.length || previous?.unavailable.length ? [] : known
    const { stdout } = await readGit({
      root: props.root,
      args: [
        'rev-list',
        '--topo-order',
        '--parents',
        '--ignore-missing',
        '--missing=print',
        '--max-count=' + props.limit,
        '--stdin',
      ],
      input: [...present, ...stop.map((oid) => '^' + oid)].join('\n') + '\n',
    })
    const lines = stdout.trim().split('\n')
    unavailable.push(
      ...lines
        .filter((line) => line.startsWith('?'))
        .map((line) => line.slice(1))
        .filter((oid) => gitObjectId.test(oid)),
    )
    return {
      topology: lines.filter((line) => gitObjectId.test(line.split(' ')[0])),
      unavailable,
    }
  } catch {
    // Missing ancestors can prevent Git from sorting the walk. The
    // individual objects still provide their own metadata and parents.
    return { topology: present.slice(0, props.limit), unavailable }
  }
}

async function inspectGitObjects(props: { root: string; revisions: string[] }) {
  // Command arguments are bounded and consist solely of validated full OIDs.
  const present: string[] = []
  const missing: string[] = []
  for (let index = 0; index < props.revisions.length; index += 2048) {
    const batch = props.revisions.slice(index, index + 2048)
    const { stdout } = await readGit({
      root: props.root,
      args: ['cat-file', '--batch-check=%(objectname) %(objecttype)'],
      input: batch.join('\n') + '\n',
    })
    const objects = new Set(
      stdout
        .split('\n')
        .flatMap((line) => (line.endsWith(' commit') ? [line.split(' ')[0]] : [])),
    )
    batch.forEach((oid) => (objects.has(oid) ? present : missing).push(oid))
  }
  return { present, missing }
}
