import { realpath } from 'node:fs/promises'
import type { GitObservation } from '../../../contract'
import {
  readGit,
  readGitReflog,
  type readGitRepository,
} from '../../../readGitRepository/readGitRepository'
import type { GitSnapshot } from '../../reconcileGitActivity'

/** Reads every ref's reflog and each checkout's HEAD log since the previous snapshot. */
export async function readGitLogs(props: {
  metadata: Awaited<ReturnType<typeof readGitRepository>>
  common: string
  root: string
  checkouts: { root: string; checkoutId: string }[]
  previous?: GitSnapshot
}): Promise<{
  logs: GitSnapshot['logs']
  observations: { key: string; event: GitObservation }[]
  reflogGap: boolean
}> {
  const { metadata, common, previous } = props
  const logSources = [
    ...Object.keys(metadata.refs).map((ref) => ({
      source: ref,
      ref,
      directory: common,
      checkoutId: undefined as string | undefined,
    })),
    ...(await Promise.all(
      props.checkouts.map(async (checkout) => ({
        source: 'HEAD:' + checkout.checkoutId,
        directory:
          checkout.root === props.root
            ? metadata.gitDir
            : (await readGitRepositoryIdentity({ root: checkout.root, common })).gitDir,
        ref: 'HEAD',
        checkoutId: checkout.checkoutId,
      })),
    )),
  ]
  const logs: GitSnapshot['logs'] = {}
  const observations: { key: string; event: GitObservation }[] = []
  let reflogGap = previous?.reflogGap ?? false
  // Bound concurrent file handles even in repositories with many remote refs.
  for (let index = 0; index < logSources.length; index += 32) {
    await Promise.all(
      logSources.slice(index, index + 32).map(async (source) => {
        const log = await readGitReflog({
          directory: source.directory,
          ref: source.ref,
          checkoutId: source.checkoutId,
          previous: previous?.logs[source.source],
        })
        if (log.cursor) logs[source.source] = log.cursor
        observations.push(...log.observations)
        reflogGap ||= Boolean(log.capped)
      }),
    )
  }
  return { logs, observations, reflogGap }
}

async function readGitRepositoryIdentity(props: { root: string; common: string }) {
  const { stdout } = await readGit({
    root: props.root,
    args: [
      'rev-parse',
      '--path-format=absolute',
      '--git-common-dir',
      '--absolute-git-dir',
    ],
  })
  const [common, gitDir] = stdout.trimEnd().split('\n')
  if (!gitDir || (await realpath(common)) !== props.common)
    throw new Error('Git worktree identity changed during collection.')
  return { gitDir }
}
