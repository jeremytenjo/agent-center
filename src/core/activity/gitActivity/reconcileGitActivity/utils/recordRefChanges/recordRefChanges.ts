import type { GitObservation } from '../../../contract'
import type { GitSnapshot } from '../../reconcileGitActivity'

type Record = (
  event: Omit<GitObservation, 'occurredAt' | 'source'>,
  source?: GitObservation['source'],
) => void

/**
 * Records ref, HEAD and worktree changes since the previous snapshot that the
 * reflogs did not already report.
 */
export function recordRefChanges(props: {
  refs: GitSnapshot['refs']
  heads: GitSnapshot['heads']
  worktrees: string[]
  observedWorktrees: { id?: string }[]
  excludedCheckoutIds?: ReadonlySet<string>
  previous?: GitSnapshot
  observations: { event: GitObservation }[]
  record: Record
}): void {
  const { previous, record } = props
  const previouslyObserved = (entry: {
    source: string
    before?: string
    now?: string
  }) => {
    const tip = previous?.logs[entry.source]?.lastOid
    return tip !== undefined && tip === entry.now && tip !== entry.before
  }
  const transitions = new Set(
    props.observations.map(({ event }) =>
      JSON.stringify([event.ref, event.checkoutId, event.oid]),
    ),
  )
  Object.entries(props.refs).forEach(([ref, value]) => {
    const before = previous?.refs[ref]
    if (
      before?.oid === value.oid ||
      (!ref.startsWith('refs/tags/') &&
        (transitions.has(JSON.stringify([ref, undefined, value.oid])) ||
          previouslyObserved({ source: ref, before: before?.oid, now: value.oid })))
    )
      return
    const remote = ref.startsWith('refs/remotes/')
    record({
      kind: refChangeKind({ ref, initial: !previous, existed: Boolean(before) }),
      ref,
      oid: value.oid,
      previousOid: before?.oid,
      scope: remote ? 'remote-tracking' : 'local',
    })
  })
  Object.entries(previous?.refs ?? {}).forEach(([ref, before]) => {
    if (!(ref in props.refs))
      record({
        kind: ref.startsWith('refs/heads/')
          ? 'branch-deleted'
          : ref.startsWith('refs/remotes/')
            ? 'remote-ref-updated'
            : 'ref-updated',
        ref,
        previousOid: before.oid,
        scope: ref.startsWith('refs/remotes/') ? 'remote-tracking' : 'local',
      })
  })
  Object.entries(props.heads).forEach(([checkoutId, head]) => {
    const before = previous?.heads[checkoutId]
    if (before?.oid === head.oid && before?.branch === head.branch) return
    if (
      before?.branch !== head.branch ||
      (!transitions.has(JSON.stringify(['HEAD', checkoutId, head.oid])) &&
        !previouslyObserved({
          source: 'HEAD:' + checkoutId,
          before: before?.oid,
          now: head.oid,
        }))
    )
      record({
        kind: before ? 'head-changed' : 'head-observed',
        ref: 'HEAD',
        checkoutId,
        oid: head.oid,
        previousOid: before?.oid,
        sourceRef: head.branch,
        scope: 'local',
      })
  })
  props.worktrees
    .filter((id) => !previous?.worktrees.includes(id))
    .forEach((checkoutId) =>
      record(
        { kind: previous ? 'worktree-created' : 'worktree-discovered', checkoutId },
        'worktree-snapshot',
      ),
    )
  previous?.worktrees
    .filter(
      (id) =>
        !props.excludedCheckoutIds?.has(id) &&
        !props.observedWorktrees.some((entry) => entry.id === id),
    )
    .forEach((checkoutId) =>
      record({ kind: 'worktree-removed', checkoutId }, 'worktree-snapshot'),
    )
}

function refChangeKind(props: {
  ref: string
  initial: boolean
  existed: boolean
}): GitObservation['kind'] {
  if (props.initial) return 'ref-discovered'
  if (props.ref.startsWith('refs/remotes/')) return 'remote-ref-updated'
  if (props.ref.startsWith('refs/tags/'))
    return props.existed ? 'ref-updated' : 'tag-created'
  return props.existed ? 'branch-updated' : 'branch-created'
}
