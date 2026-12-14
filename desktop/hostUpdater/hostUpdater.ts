import { promotionCandidates } from '../../src/core/git/previewPromotion/previewPromotion'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'

import type { AgentCenterBuild } from '../buildIdentity/buildIdentity'
import {
  hostStatus,
  markSnapshotInUse,
  readHostState,
  updateHostSnapshot,
  updateInProgress,
  updateSummary,
} from '../hostSnapshot/hostSnapshot'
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
 * Restarting the host would cut off a running agent. Agent runs keep a journal
 * under `.agent-center/agent-runtime/`; any journal still starting or running
 * with a live owner means wait.
 */
export function runningAgentReason(props: { roots: Iterable<string> }): string | null {
  for (const root of new Set(props.roots)) {
    const directory = path.join(root, '.agent-center', 'agent-runtime')
    let files: string[] = []
    try {
      files = readdirSync(directory).filter((file) => file.endsWith('.json'))
    } catch {
      continue
    }
    for (const file of files) {
      try {
        const journal = JSON.parse(readFileSync(path.join(directory, file), 'utf8')) as {
          status?: string
          ownerPid?: number
        }
        if (
          (journal.status === 'starting' || journal.status === 'running') &&
          Number.isInteger(journal.ownerPid) &&
          pidAlive(Number(journal.ownerPid))
        )
          return `An agent is still running in ${path.basename(root)}.`
      } catch {
        /* An unreadable journal is not a running agent. */
      }
    }
  }
  return null
}

/**
 * Moves Agent Center to the latest prepared snapshot without closing projects
 * by hand. An update is prepared in the background, here or by Agent Center
 * Preview (`npm run promote`). Agent Center restarts into a newer snapshot only
 * once the person asked for it here: an update started in this app, or Update
 * clicked for a snapshot promoted elsewhere. It then waits until no agent is
 * running, and the open project windows come back. A promotion never restarts
 * Agent Center by itself, and Agent Center Preview never restarts for one.
 */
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
  /** The person asked this app to update, so a ready snapshot restarts it. */
  let restartRequested = false
  let timer: ReturnType<typeof setInterval> | undefined
  const set = (next: HostUpdatePhase) => {
    if (JSON.stringify(next) === JSON.stringify(phase)) return
    phase = next
    props.onChange?.()
  }

  /** A newer, installed snapshot this app could restart into. */
  const readySnapshot = async (): Promise<boolean> => {
    const { current } = await readHostState({ userData: props.userData })
    if (!current || current.path === props.home) return false
    if (!existsSync(path.join(current.path, 'node_modules'))) return false
    return !(await updateInProgress({ userData: props.userData }))
  }
  /** Agent Center restarts once it was asked to, a newer snapshot is current and nothing runs. */
  const check = async (): Promise<void> => {
    if (props.build !== 'everyday' || restarting || preparing || !restartRequested) return
    if (!(await readySnapshot())) return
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
    /**
     * Prepares a snapshot of local main in the background. It resolves once the
     * build started; the phase reports progress and failures.
     */
    update: async (promotion?: unknown): Promise<void> => {
      if (promotion !== undefined && props.build !== 'dev')
        throw new Error('Only Preview can promote changes.')
      if (preparing) throw new Error('An update is already in progress.')
      if (props.build === 'everyday') {
        restartRequested = true
        // Promoted elsewhere and ready: Update only restarts into it.
        if (await readySnapshot()) return check()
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
      isHostProject: false,
      runningFromSnapshot: false,
      build: props.build,
    }
  const status = await hostStatus({ repo, userData: props.userData })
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
    updateAvailable: status.updateAvailable,
    /** Agent Center has a newer snapshot ready and restarts into it when idle. */
    restartPending:
      props.build === 'everyday' &&
      Boolean(status.current) &&
      status.current?.path !== props.home,
    preparing: await updateInProgress({ userData: props.userData }),
    update: props.update,
    /** The latest update's output, for the title bar's update log. */
    updateLog: await readUpdateLog({ userData: props.userData }),
  }
}
