/** A windowless server stops after this long without requests or open streams. */
export const HEADLESS_IDLE_MS = 15 * 60_000

type Started = {
  url: string
  /** The desktop host token the server was started with, for host-only routes. */
  hostToken?: string
  stop: () => Promise<void>
  exited: () => boolean
}

type Entry = {
  starting: Promise<Started>
  started?: Started
  lastUsed: number
  streams: number
}

/**
 * Project servers for projects that have no window, started by the phone
 * gateway and the recipe scheduler. One per project, started on the first
 * request and stopped when idle. A running agent keeps its server alive: the
 * conversation supervisor outlives a server, but the phone would lose its
 * live view.
 */
export function createHeadlessServers(props: {
  start: (directory: string) => Promise<Started>
  agentsRunning: (directory: string) => boolean
  now?: () => number
}) {
  const now = props.now ?? (() => Date.now())
  const entries = new Map<string, Entry>()

  const acquire = (directory: string): Entry => {
    const existing = entries.get(directory)
    if (existing && !existing.started?.exited()) return existing
    const entry: Entry = { starting: props.start(directory), lastUsed: now(), streams: 0 }
    entries.set(directory, entry)
    entry.starting.then(
      (started) => {
        entry.started = started
      },
      () => {
        if (entries.get(directory) === entry) entries.delete(directory)
      },
    )
    return entry
  }

  return {
    /** The server URL for a project, starting its server when there is none. */
    async urlFor(directory: string): Promise<{ url: string; hostToken?: string }> {
      const entry = acquire(directory)
      entry.lastUsed = now()
      const started = await entry.starting
      return {
        url: started.url,
        ...(started.hostToken ? { hostToken: started.hostToken } : {}),
      }
    },
    /** Marks a long-lived stream (the events feed) open; the returned function closes it. */
    holdStream(directory: string): () => void {
      const entry = entries.get(directory)
      if (!entry) return () => undefined
      entry.streams += 1
      let released = false
      return () => {
        if (released) return
        released = true
        entry.streams -= 1
        entry.lastUsed = now()
      }
    },
    /** Stops servers idle for longer than `HEADLESS_IDLE_MS`. */
    async sweep(): Promise<{ stopped: string[] }> {
      const stopped: string[] = []
      await Promise.all(
        [...entries].map(async ([directory, entry]) => {
          if (!entry.started) return
          const idle =
            entry.streams === 0 &&
            now() - entry.lastUsed > HEADLESS_IDLE_MS &&
            !props.agentsRunning(directory)
          if (!idle && !entry.started.exited()) return
          entries.delete(directory)
          stopped.push(directory)
          await entry.started.stop()
        }),
      )
      return { stopped }
    },
    async stopAll(): Promise<void> {
      const all = [...entries.values()]
      entries.clear()
      await Promise.all(
        all.map((entry) =>
          entry.starting.then(
            (started) => started.stop(),
            () => undefined,
          ),
        ),
      )
    },
  }
}

export type HeadlessServers = ReturnType<typeof createHeadlessServers>
