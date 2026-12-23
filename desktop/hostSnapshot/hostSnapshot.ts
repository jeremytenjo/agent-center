import { mkdir } from 'node:fs/promises'
import path from 'node:path'

import { preparePromotion } from '../../src/core/git/previewPromotion/previewPromotion'

import {
  startUpdateLog,
  type HostUpdateSummary,
  type UpdateLogger,
} from '../hostUpdateLog/hostUpdateLog'

import {
  type HostSnapshot,
  readHostState,
  exists,
  type HostStatus,
  git,
  type Hooks,
  hostDirectory,
  type HostState,
  writeHostState,
  defaultUserData,
} from './hostState/hostState'
import { installDependencies, buildDesktop } from './hostBuild/hostBuild'
import {
  withUpdateLock,
  snapshotsInUse,
  removeSnapshot,
  pruneSnapshots,
} from './snapshotUsage/snapshotUsage'
/** Electron exits with this code to ask desktop/start.ts to start it again from the current snapshot. */
export const hostRestartExitCode = 75
/**
 * Electron exits with this code to ask desktop/start.ts to start it again in
 * the same mode: from source stays from source, a snapshot runs the current one.
 */
export const hostReloadExitCode = 76

/** The snapshot the host should start from, when it is present and installed. */
export async function resolveHostSnapshot(props: {
  userData: string
}): Promise<HostSnapshot | null> {
  const { current } = await readHostState(props)
  if (!current) return null
  return (await exists(path.join(current.path, 'node_modules'))) ? current : null
}

export async function hostStatus(props: {
  repo: string
  userData: string
  ref?: string
}): Promise<HostStatus> {
  const ref = props.ref ?? 'main'
  const state = await readHostState(props)
  const latestCommit = await git({
    repo: props.repo,
    args: ['rev-parse', '--verify', `${ref}^{commit}`],
  }).catch(() => null)
  let behind = 0
  if (latestCommit && state.current && latestCommit !== state.current.commit)
    behind = Number(
      await git({
        repo: props.repo,
        args: ['rev-list', '--count', `${state.current.commit}..${latestCommit}`],
      }).catch(() => '0'),
    )
  return {
    ...state,
    ref,
    latestCommit,
    behind,
    updateAvailable: Boolean(latestCommit && latestCommit !== state.current?.commit),
  }
}

/**
 * Pins the host to the latest commit of `ref`. The current snapshot becomes
 * the previous one and older snapshots are removed, except one a running app
 * still uses. Running apps keep their snapshot until they restart. Refuses
 * while `busy` reports a reason, or while another update is being prepared.
 */
export async function updateHostSnapshot(
  props: {
    repo: string
    userData: string
    ref?: string
    promotion?: unknown
    busy?: () => Promise<string | null>
    /** Also receives each line of the update's log, as the terminal does. */
    onLog?: UpdateLogger
  } & Hooks,
): Promise<HostState> {
  const reason = await props.busy?.()
  if (reason) throw new Error(reason)
  return withUpdateLock({
    userData: props.userData,
    run: async () => {
      // Inside the lock, so a refused second update never clears this log.
      const { log, describe, finish } = startUpdateLog({
        userData: props.userData,
        mirror: props.onLog,
      })
      try {
        const plan =
          props.promotion === undefined
            ? undefined
            : await preparePromotion({ repo: props.repo, request: props.promotion })
        const state = await prepareSnapshot({
          ...props,
          ref: plan?.commit ?? props.ref,
          beforePublish: plan?.apply,
          log,
          describe,
        })
        finish({
          ok: true,
          message: `Agent Center ${state.current?.commit.slice(0, 7) ?? ''} is ready.`,
        })
        return state
      } catch (error) {
        finish({
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        })
        throw error
      }
    },
  })
}

async function prepareSnapshot(
  props: {
    repo: string
    userData: string
    ref?: string
    log: UpdateLogger
    beforePublish?: () => Promise<void>
    describe?: (summary: HostUpdateSummary) => void
  } & Hooks,
): Promise<HostState> {
  const status = await hostStatus(props)
  if (!status.latestCommit)
    throw new Error(`There is no local ${status.ref} branch to run Agent Center from.`)
  if (!status.updateAvailable && status.current && (await exists(status.current.path))) {
    props.log(`Agent Center already runs ${status.current.commit.slice(0, 7)}.`)
    return { current: status.current, previous: status.previous }
  }
  const commit = status.latestCommit
  props.describe?.(
    await updateSummary({
      repo: props.repo,
      from: status.current?.commit ?? null,
      to: commit,
    }),
  )
  props.log(
    `Building Agent Center from ${status.ref} at ${commit.slice(0, 7)}` +
      (status.current ? ` (was ${status.current.commit.slice(0, 7)})` : ''),
  )
  const target = path.join(hostDirectory(props.userData), commit.slice(0, 12))
  if (await exists(target)) {
    if ((await snapshotsInUse(props)).has(target))
      throw new Error(
        'Agent Center is still running from this version; restart it first.',
      )
    const stale: HostSnapshot = { commit, path: target, createdAt: '' }
    await removeSnapshot({ repo: props.repo, snapshot: stale })
  }
  await mkdir(hostDirectory(props.userData), { recursive: true })
  props.log(`Checking out ${commit.slice(0, 7)} into ${target}`)
  await git({ repo: props.repo, args: ['worktree', 'add', '--detach', target, commit] })
  try {
    await installDependencies({
      target,
      candidates: [status.current?.path, props.repo].filter(Boolean) as string[],
      install: props.install,
      log: props.log,
    })
    await (props.prepare ?? buildDesktop)({ path: target, log: props.log })
    await props.beforePublish?.()
  } catch (error) {
    props.log('Removing the unfinished snapshot')
    await removeSnapshot({
      repo: props.repo,
      snapshot: { commit, path: target, createdAt: '' },
    })
    throw error
  }
  const next: HostState = {
    current: { commit, path: target, createdAt: new Date().toISOString() },
    previous: status.current,
  }
  await writeHostState({ userData: props.userData, state: next })
  props.log('Removing old snapshots')
  await pruneSnapshots({
    repo: props.repo,
    userData: props.userData,
    keep: [next.current?.path, next.previous?.path],
  })
  return next
}

const summaryLimit = 30

/**
 * The commits an update brings in, newest first: those after the running
 * snapshot, or the latest few for a first build. Never fails the update.
 */
export async function updateSummary(props: {
  repo: string
  from: string | null
  to: string
}): Promise<HostUpdateSummary> {
  const range = props.from ? `${props.from}..${props.to}` : props.to
  try {
    const [log, count] = await Promise.all([
      git({
        repo: props.repo,
        args: ['log', `--max-count=${summaryLimit}`, '--format=%h%x09%s', range],
      }),
      props.from
        ? git({ repo: props.repo, args: ['rev-list', '--count', range] })
        : Promise.resolve(''),
    ])
    const changes = log
      .split('\n')
      .filter(Boolean)
      .map((line) => {
        const [commit = '', ...subject] = line.split('\t')
        return { commit, subject: subject.join('\t') }
      })
    return {
      from: props.from,
      to: props.to,
      changes,
      total: Number(count) || changes.length,
    }
  } catch {
    return { from: props.from, to: props.to, changes: [], total: 0 }
  }
}

/** Swaps the current snapshot with the previous one. */
export async function rollbackHostSnapshot(props: {
  userData: string
  busy?: () => Promise<string | null>
}): Promise<HostState> {
  const reason = await props.busy?.()
  if (reason) throw new Error(reason)
  const state = await readHostState(props)
  if (!state.previous || !(await exists(state.previous.path)))
    throw new Error('There is no earlier Agent Center version to roll back to.')
  const next: HostState = { current: state.previous, previous: state.current }
  await writeHostState({ userData: props.userData, state: next })
  return next
}

if (process.argv[1]?.endsWith(path.join('hostSnapshot', 'hostSnapshot.ts'))) {
  const repo = path.resolve(path.dirname(process.argv[1]), '..', '..')
  const userData = defaultUserData()
  const command = process.argv[2] ?? 'status'
  // `promote` is what Agent Center Preview calls it: Agent Center picks the new
  // snapshot up and restarts into it once no agent is running.
  const run =
    command === 'update' || command === 'promote'
      ? updateHostSnapshot({ repo, userData, onLog: (line) => console.error(line) })
      : command === 'rollback'
        ? rollbackHostSnapshot({ userData })
        : hostStatus({ repo, userData })
  run.then(
    (value) => console.log(JSON.stringify(value, null, 2)),
    (error: unknown) => {
      console.error(error instanceof Error ? error.message : String(error))
      process.exitCode = 1
    },
  )
}
