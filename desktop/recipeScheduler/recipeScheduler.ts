import { peekRecipeSchedules } from '../../src/modules/recipes/core'

type Fetch = typeof fetch

/** How often the scheduler looks for due recipe runs. */
export const RECIPE_TICK_MS = 30_000

const HOST_HEADER = 'x-agent-center-host'

type Peek = Awaited<ReturnType<typeof peekRecipeSchedules>>

export type RecipeSchedulerStatus = {
  /** Projects with at least one running schedule. */
  activeProjects: number
  next?: { at: string; recipeName: string; projectName: string }
}

/**
 * The recipe scheduler inside Agent Center. It runs in the desktop host, so it
 * keeps firing while every window is closed and Agent Center sits in the menu
 * bar. Each tick reads each project's recipe files; when a schedule is due it
 * asks that project's server (its window's, or a windowless one) to claim and
 * start the runs. The server claims under a lock, so a second caller finds
 * nothing to fire.
 */
export function createRecipeScheduler(props: {
  projects: () => { name: string; path: string; available: boolean }[]
  /** The project's server and its host token, starting a windowless one when needed. */
  serverFor: (directory: string) => Promise<{ url: string; hostToken?: string }>
  peek?: (props: { root: string; now: Date }) => Promise<Peek>
  fetch?: Fetch
  now?: () => Date
  reportError: (error: unknown) => void
  onStatus?: (status: RecipeSchedulerStatus) => void
}) {
  const peek = props.peek ?? peekRecipeSchedules
  const fetchImpl = props.fetch ?? fetch
  const now = props.now ?? (() => new Date())
  let timer: NodeJS.Timeout | undefined
  let running: Promise<void> | undefined
  let status: RecipeSchedulerStatus = { activeProjects: 0 }

  const fire = async (directory: string): Promise<void> => {
    const server = await props.serverFor(directory)
    if (!server.hostToken)
      throw new Error(
        `The server for ${directory} has no host token, so it can't fire recipes.`,
      )
    const response = await fetchImpl(`${server.url}/api/recipes/scheduled-runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [HOST_HEADER]: server.hostToken },
      body: '{}',
      signal: AbortSignal.timeout(60_000),
    })
    if (!response.ok)
      throw new Error(
        `Recipes in ${directory}: the project server answered ${response.status}.`,
      )
    const body = (await response.json().catch(() => null)) as {
      runs?: { recipeId?: string; error?: string }[]
    } | null
    body?.runs
      ?.filter((run) => Boolean(run.error))
      .forEach((run) =>
        props.reportError(
          new Error(`Recipe ${run.recipeId ?? 'run'} in ${directory}: ${run.error}`),
        ),
      )
  }

  const peekProject = async (propsItem: {
    project: { name: string; path: string; available: boolean }
    at: Date
  }) => ({
    project: propsItem.project,
    peek: await peek({ root: propsItem.project.path, now: propsItem.at }).catch(
      (error: unknown) => {
        props.reportError(error)
        return null
      },
    ),
  })

  const tick = async (): Promise<void> => {
    const at = now()
    const projects = props.projects().filter((project) => project.available)
    const initialPeeks = await Promise.all(
      projects.map((project) => peekProject({ project, at })),
    )
    const fired = new Set<string>()
    await Promise.all(
      initialPeeks
        .filter((item) => item.peek?.due)
        .map(async (item) => {
          fired.add(item.project.path)
          await fire(item.project.path).catch(props.reportError)
        }),
    )
    const afterAt = fired.size ? now() : at
    const peeks = fired.size
      ? await Promise.all(
          initialPeeks.map((item) =>
            fired.has(item.project.path)
              ? peekProject({ project: item.project, at: afterAt })
              : Promise.resolve(item),
          ),
        )
      : initialPeeks
    const next = peeks
      .flatMap((item) =>
        item.peek?.next ? [{ ...item.peek.next, projectName: item.project.name }] : [],
      )
      .sort((left, right) => left.at.localeCompare(right.at))[0]
    status = {
      activeProjects: peeks.filter((item) => item.peek?.active).length,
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
      timer = setInterval(() => void runTick(), RECIPE_TICK_MS)
      timer.unref?.()
    },
    stop(): void {
      if (timer) clearInterval(timer)
      timer = undefined
    },
    tick: runTick,
    status: (): RecipeSchedulerStatus => status,
    /** While a recipe has a running schedule, ⌘Q leaves Agent Center in the menu bar. */
    keepsRunning: (): boolean => status.activeProjects > 0,
  }
}

export type RecipeScheduler = ReturnType<typeof createRecipeScheduler>

/**
 * Only Agent Center fires schedules: Agent Center Preview shares the projects,
 * and firing from both would race. `AGENT_CENTER_RECIPE_SCHEDULER=1` turns it
 * on in Preview for testing, `=0` turns it off anywhere.
 */
export function recipeSchedulerEnabled(props: {
  build: 'dev' | 'everyday'
  env: Record<string, string | undefined>
}): { enabled: boolean } {
  const flag = props.env.AGENT_CENTER_RECIPE_SCHEDULER
  if (flag === '1') return { enabled: true }
  if (flag === '0') return { enabled: false }
  return { enabled: props.build !== 'dev' }
}
