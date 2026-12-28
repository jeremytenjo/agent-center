import { projectDataDirectory } from '../../src/core/storage/projectDataDirectory/projectDataDirectory'
import { promotionCandidates } from '../../src/core/git/previewPromotion/previewPromotion'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import type { AgentCenterBuild } from '../buildIdentity/buildIdentity'
import {
  hostStatus,
  updateHostSnapshot,
  updateSummary,
} from '../hostSnapshot/hostSnapshot'
import {
  markSnapshotInUse,
  updateInProgress,
} from '../hostSnapshot/snapshotUsage/snapshotUsage'
import { readHostState } from '../hostSnapshot/hostState/hostState'
import { readUpdateLog } from '../hostUpdateLog/hostUpdateLog'
import {
  findAgentCenterRepository,
  isHostRepository,
} from '../../src/core/repositories/selfProject/selfProject'

/**
 * Where an update of Agent Center stands. `preparing` builds the next
 * snapshot in the background; `waiting` has one ready and restarts into it once
 * no agent is running.
 */
export type HostUpdatePhase =
  | { phase: 'idle' }
  | { phase: 'preparing' }
  | { phase: 'waiting'; reason: string }
  | { phase: 'failed'; message: string }

const pidAlive = (pid: number): boolean => {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * Agent runs keep a journal under `.agent-center/agent-runtime/`; a journal
 * still starting or running with a live owner is a running agent.
 */
export function runningAgentCount(props: { root: string }): { count: number } {
  const directory = path.join(projectDataDirectory({ root: props.root }), 'agent-runtime')
  let files: string[] = []
  try {
    files = readdirSync(directory).filter((file) => file.endsWith('.json'))
  } catch {
    return { count: 0 }
  }
  return {
    count: files.filter((file) => {
      try {
        const journal = JSON.parse(readFileSync(path.join(directory, file), 'utf8')) as {
          status?: string
          ownerPid?: number
        }
        return (
          (journal.status === 'starting' || journal.status === 'running') &&
          Number.isInteger(journal.ownerPid) &&
          pidAlive(Number(journal.ownerPid))
        )
      } catch {
        /* An unreadable journal is not a running agent. */
        return false
      }
    }).length,
  }
}

/** Restarting the host would cut off a running agent; any one means wait. */
export function runningAgentReason(props: { roots: Iterable<string> }): string | null {
  const busy = [...new Set(props.roots)].find(
    (root) => runningAgentCount({ root }).count > 0,
  )
  return busy ? `An agent is still running in ${path.basename(busy)}.` : null
}

// A newer main commit alone is never an installable update.
function readyPromotion(props: {
  home: string
  current: { path: string } | null
  preparing: boolean
}) {
  return (
    !props.preparing &&
    props.current !== null &&
    props.current.path !== props.home &&
    existsSync(path.join(props.current.path, 'node_modules'))
  )
}

/** Preview prepares updates. The everyday build only switches to a promoted
 * snapshot after the person requests it and all agents are idle. */
export function createHostUpdater(props: {
  build: AgentCenterBuild
  /** The code this app runs from. */
  home: string
  userData: string
  /** Why restarting now would interrupt work, such as a running agent. */
  busy: () => string | null
  /** Saves the open windows and restarts into the current snapshot. */
  restart: () => void
  /** Called when the phase changes, so windows can refresh their controls. */
  onChange?: () => void
  intervalMs?: number
}) {
  let phase: HostUpdatePhase = { phase: 'idle' }
  let preparing = false
  let restarting = false
  let requestedSnapshot: string | undefined
  let timer: ReturnType<typeof setInterval> | undefined
  const set = (next: HostUpdatePhase) => {
    if (JSON.stringify(next) === JSON.stringify(phase)) return
    phase = next
    props.onChange?.()
  }

  const readySnapshot = async () => {
    const { current } = await readHostState({ userData: props.userData })
    const preparing = await updateInProgress({ userData: props.userData })
    return readyPromotion({ home: props.home, current, preparing })
      ? current?.path
      : undefined
  }
  const check = async (): Promise<void> => {
    if (props.build !== 'everyday' || restarting || !requestedSnapshot) return
    if ((await readySnapshot()) !== requestedSnapshot) {
      requestedSnapshot = undefined
      set({ phase: 'idle' })
      return
    }
    if (restarting) return
    const reason = props.busy()
    if (reason) {
      set({ phase: 'waiting', reason })
      return
    }
    restarting = true
    props.restart()
  }

  return {
    phase: (): HostUpdatePhase => (preparing ? { phase: 'preparing' } : phase),
    /** Starts checking for a prepared snapshot; Agent Center also marks its own as in use. */
    start: async (): Promise<void> => {
      if (props.build === 'everyday')
        await markSnapshotInUse({
          userData: props.userData,
          snapshotPath: props.home,
        }).catch(() => undefined)
      timer = setInterval(
        () => void check().catch(() => undefined),
        props.intervalMs ?? 10_000,
      )
      timer.unref?.()
    },
    stop: (): void => {
      if (timer) clearInterval(timer)
    },
    update: async (promotion?: unknown): Promise<void> => {
      if (promotion !== undefined && props.build !== 'dev')
        throw new Error('Only Preview can promote changes.')
      if (preparing) throw new Error('An update is already in progress.')
      if (props.build === 'everyday') {
        requestedSnapshot = await readySnapshot()
        if (!requestedSnapshot) throw new Error('No promoted update is ready.')
        return check()
      }
      const { repo } = await findAgentCenterRepository({ hostHome: props.home })
      if (!repo) throw new Error('Agent Center is not running from a git checkout.')
      preparing = true
      phase = { phase: 'idle' }
      props.onChange?.()
      void updateHostSnapshot({ repo, userData: props.userData, promotion })
        .then(() => {
          preparing = false
          props.onChange?.()
          return check()
        })
        .catch((error: unknown) => {
          preparing = false
          set({
            phase: 'failed',
            message: error instanceof Error ? error.message : String(error),
          })
        })
    },
    /** Checks right away instead of at the next interval. */
    check,
  }
}

export type PhoneHostUpdateStatus = {
  available: boolean
  preparing: boolean
  phase: HostUpdatePhase['phase']
  reason?: string
  message?: string
  currentCommit?: string
}

/** Lightweight update state for paired phones: only whether a promoted snapshot is ready. */
export async function readPhoneHostUpdateStatus(props: {
  build: AgentCenterBuild
  home: string
  userData: string
  phase: HostUpdatePhase
}): Promise<PhoneHostUpdateStatus> {
  const { current } = await readHostState({ userData: props.userData })
  const preparing =
    props.phase.phase === 'preparing' ||
    (await updateInProgress({ userData: props.userData }))
  const available =
    props.build === 'everyday' && readyPromotion({ home: props.home, current, preparing })
  return {
    available,
    preparing,
    phase: preparing ? 'preparing' : props.phase.phase,
    ...(props.phase.phase === 'waiting' ? { reason: props.phase.reason } : {}),
    ...(props.phase.phase === 'failed' ? { message: props.phase.message } : {}),
    ...(current?.commit ? { currentCommit: current.commit.slice(0, 7) } : {}),
  }
}

/** What the title bar needs to offer host updates on the Agent Center project. */
export async function readHostView(props: {
  build: AgentCenterBuild
  home: string
  userData: string
  target: { project: string; projectsScreen: boolean }
  update: HostUpdatePhase
}) {
  const { repo } = await findAgentCenterRepository({ hostHome: props.home })
  if (!repo)
    return {
      available: false as const,
      isHostProject: false as const,
      runningFromSnapshot: false as const,
      build: props.build,
    }
  const status = await hostStatus({ repo, userData: props.userData })
  const preparing = await updateInProgress({ userData: props.userData })
  const restartPending =
    props.build === 'everyday' &&
    readyPromotion({ home: props.home, current: status.current, preparing })
  const promotion =
    props.build === 'dev' && status.latestCommit
      ? {
          main: status.latestCommit,
          candidates: (await promotionCandidates({ repo, main: status.latestCommit }))
            .candidates,
          summary: status.updateAvailable
            ? await updateSummary({
                repo,
                from: status.current?.commit ?? null,
                to: status.latestCommit,
              })
            : undefined,
        }
      : undefined
  return {
    promotion,
    available: true as const,
    build: props.build,
    repo,
    runningFromSnapshot: status.current?.path === props.home,
    isHostProject:
      Boolean(props.target.project) &&
      !props.target.projectsScreen &&
      (await isHostRepository({ root: props.target.project, hostHome: props.home })),
    current: status.current,
    previous: status.previous,
    latestCommit: status.latestCommit,
    behind: status.behind,
    updateAvailable: props.build === 'dev' ? status.updateAvailable : restartPending,
    restartPending,
    preparing,
    update: props.update,
    /** The latest update's output, for the title bar's update log. */
    updateLog: await readUpdateLog({ userData: props.userData }),
  }
}
