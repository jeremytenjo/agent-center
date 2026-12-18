import { peekJobSchedules } from '../../src/modules/jobs/core'

type Fetch = typeof fetch

/** How often the scheduler looks for due job runs. */
export const JOB_TICK_MS = 30_000

const HOST_HEADER = 'x-agent-center-host'

type Peek = Awaited<ReturnType<typeof peekJobSchedules>>

export type JobSchedulerStatus = {
  /** Whether Personal Assistant has at least one running job schedule. */
  active: boolean
  next?: { at: string; jobName: string }
}

/**
 * The global Personal Assistant job scheduler inside Agent Center. It runs in
 * the desktop host so schedules keep firing while every window is closed and
 * Agent Center sits in the menu bar.
 */
export function createJobScheduler(props: {
  /** Personal Assistant's global workspace root. */
  globalRoot: () => string
  /** The global server and its host token, starting a windowless one when needed. */
  serverFor: (directory: string) => Promise<{ url: string; hostToken?: string }>
  peek?: (props: { root: string; now: Date }) => Promise<Peek>
  fetch?: Fetch
  now?: () => Date
  reportError: (error: unknown) => void
  onStatus?: (status: JobSchedulerStatus) => void
}) {
  const peek = props.peek ?? peekJobSchedules
  const fetchImpl = props.fetch ?? fetch
  const now = props.now ?? (() => new Date())
  let timer: NodeJS.Timeout | undefined
  let running: Promise<void> | undefined
  let status: JobSchedulerStatus = { active: false }

  const fire = async (directory: string): Promise<void> => {
    const server = await props.serverFor(directory)
    if (!server.hostToken)
      throw new Error(
        `The global server for ${directory} has no host token, so it can't fire jobs.`,
      )
    const response = await fetchImpl(`${server.url}/api/jobs/scheduled-runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [HOST_HEADER]: server.hostToken },
      body: '{}',
      signal: AbortSignal.timeout(60_000),
    })
    if (!response.ok)
      throw new Error(
        `Jobs in ${directory}: the global server answered ${response.status}.`,
      )
    const body = (await response.json().catch(() => null)) as {
      runs?: { jobId?: string; error?: string }[]
    } | null
    body?.runs
      ?.filter((run) => Boolean(run.error))
      .forEach((run) =>
        props.reportError(
          new Error(`Job ${run.jobId ?? 'run'} in ${directory}: ${run.error}`),
        ),
      )
  }

  const peekRoot = async (root: string, at: Date): Promise<Peek | null> =>
    peek({ root, now: at }).catch((error: unknown) => {
      props.reportError(error)
      return null
    })

  const tick = async (): Promise<void> => {
    const root = props.globalRoot()
    const at = now()
    let current = await peekRoot(root, at)
    if (current?.due) {
      await fire(root).catch(props.reportError)
      current = await peekRoot(root, now())
    }
    status = {
      active: Boolean(current?.active),
      ...(current?.next ? { next: current.next } : {}),
    }
    props.onStatus?.(status)
  }

  /** One tick at a time: a slow server start never stacks ticks. */
  const runTick = (): Promise<void> => {
    running ??= tick().finally(() => {
      running = undefined
    })
    return running
  }

  return {
    start(): void {
      if (timer) return
      void runTick()
      timer = setInterval(() => void runTick(), JOB_TICK_MS)
      timer.unref?.()
    },
    stop(): void {
      if (timer) clearInterval(timer)
      timer = undefined
    },
    tick: runTick,
    status: (): JobSchedulerStatus => status,
    /** While a job has a running schedule, ⌘Q leaves Agent Center in the menu bar. */
    keepsRunning: (): boolean => status.active,
  }
}

export type JobScheduler = ReturnType<typeof createJobScheduler>

/**
 * Only Agent Center fires schedules: Agent Center Preview shares the global
 * root, and firing from both would race. `AGENT_CENTER_JOB_SCHEDULER=1` turns
 * it on in Preview for testing, `=0` turns it off anywhere.
 */
export function jobSchedulerEnabled(props: {
  build: 'dev' | 'everyday'
  env: Record<string, string | undefined>
}): { enabled: boolean } {
  const flag =
    props.env.AGENT_CENTER_JOB_SCHEDULER ?? props.env.AGENT_CENTER_RECIPE_SCHEDULER
  if (flag === '1') return { enabled: true }
  if (flag === '0') return { enabled: false }
  return { enabled: props.build !== 'dev' }
}
