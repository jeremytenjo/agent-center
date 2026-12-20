/** How often the scheduler looks for due work. */
export const SCHEDULER_TICK_MS = 30_000

export const HOST_HEADER = 'x-agent-center-host'

export type SchedulerServer = { url: string; hostToken?: string }

export type ScheduledItem = { at: string; label: string }

/** What one source has scheduled, read without starting a server. */
export type SchedulePeek = {
  /** Directories with work due now; each gets its server started and `fire` called. */
  due: string[]
  /** Whether anything is scheduled at all. */
  active: boolean
  next?: ScheduledItem
}

/**
 * One kind of scheduled work, such as Personal Assistant jobs or scheduled
 * posts. `peek` decides cheaply what is due; `fire` asks that directory's
 * server to do it with the desktop host token.
 */
export type ScheduleSource = {
  id: string
  peek: (props: { now: Date }) => Promise<SchedulePeek>
  fire: (props: {
    directory: string
    server: { url: string; hostToken: string }
    fetch: typeof fetch
    reportError: (error: unknown) => void
  }) => Promise<void>
}

export type SchedulerStatus = {
  /** Whether any source has something scheduled. */
  active: boolean
  next?: ScheduledItem
}

/**
 * Agent Center's one background scheduler. It runs in the desktop host so
 * schedules keep firing while every window is closed and Agent Center sits in
 * the menu bar. Each source owns its schedule data and its server route; the
 * scheduler owns the tick, the one-tick-at-a-time guard and server startup.
 */
export function createScheduler(props: {
  sources: ScheduleSource[]
  /** A directory's server and its host token, starting a windowless one when needed. */
  serverFor: (directory: string) => Promise<SchedulerServer>
  fetch?: typeof fetch
  now?: () => Date
  tickMs?: number
  reportError: (error: unknown) => void
  onStatus?: (status: SchedulerStatus) => void
}) {
  const fetchImpl = props.fetch ?? fetch
  const now = props.now ?? (() => new Date())
  let timer: NodeJS.Timeout | undefined
  let running: Promise<void> | undefined
  let status: SchedulerStatus = { active: false }

  const peek = (source: ScheduleSource, at: Date): Promise<SchedulePeek | null> =>
    source.peek({ now: at }).catch((error: unknown) => {
      props.reportError(error)
      return null
    })

  const fire = async (source: ScheduleSource, directory: string): Promise<void> => {
    const server = await props.serverFor(directory)
    if (!server.hostToken)
      throw new Error(
        `The server for ${directory} has no host token, so it can't run ${source.id} schedules.`,
      )
    await source.fire({
      directory,
      server: { url: server.url, hostToken: server.hostToken },
      fetch: fetchImpl,
      reportError: props.reportError,
    })
  }

  const tickSource = async (source: ScheduleSource): Promise<SchedulePeek | null> => {
    const current = await peek(source, now())
    if (!current?.due.length) return current
    // One directory at a time, so a burst never starts every project server at once.
    for (const directory of current.due)
      await fire(source, directory).catch(props.reportError)
    return peek(source, now())
  }

  const tick = async (): Promise<void> => {
    const peeks = (await Promise.all(props.sources.map(tickSource))).filter(
      (item): item is SchedulePeek => item !== null,
    )
    const next = peeks
      .flatMap((item) => (item.next ? [item.next] : []))
      .sort((left, right) => Date.parse(left.at) - Date.parse(right.at))[0]
    status = {
      active: peeks.some((item) => item.active),
      ...(next ? { next } : {}),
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
      timer = setInterval(() => void runTick(), props.tickMs ?? SCHEDULER_TICK_MS)
      timer.unref?.()
    },
    stop(): void {
      if (timer) clearInterval(timer)
      timer = undefined
    },
    tick: runTick,
    status: (): SchedulerStatus => status,
  }
}

export type Scheduler = ReturnType<typeof createScheduler>

/**
 * Only Agent Center fires schedules: Agent Center Preview shares the same data,
 * and firing from both would race. `AGENT_CENTER_SCHEDULER=1` turns it on in
 * Preview for testing, `=0` turns it off anywhere. The older job and recipe
 * flags still work.
 */
export function schedulerEnabled(props: {
  build: 'dev' | 'everyday'
  env: Record<string, string | undefined>
}): { enabled: boolean } {
  const flag =
    props.env.AGENT_CENTER_SCHEDULER ??
    props.env.AGENT_CENTER_JOB_SCHEDULER ??
    props.env.AGENT_CENTER_RECIPE_SCHEDULER
  if (flag === '1') return { enabled: true }
  if (flag === '0') return { enabled: false }
  return { enabled: props.build !== 'dev' }
}

/** POSTs a source's scheduled-runs route with the host token and returns its JSON body. */
export async function postScheduledRuns(props: {
  fetch: typeof fetch
  server: { url: string; hostToken: string }
  path: string
  directory: string
}): Promise<unknown> {
  const response = await props.fetch(`${props.server.url}${props.path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      [HOST_HEADER]: props.server.hostToken,
    },
    body: '{}',
    signal: AbortSignal.timeout(60_000),
  })
  if (!response.ok)
    throw new Error(
      `${props.path} in ${props.directory}: the server answered ${response.status}.`,
    )
  return response.json().catch(() => null)
}
