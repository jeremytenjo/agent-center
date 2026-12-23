import type {
  ProjectWheelProject,
  ProjectWheelSnapshot,
} from '../../../src/modules/projectWheel/core/projectWheelTypes'

/** Logos are read again at most this often; finding a default logo walks the project. */
export const LOGO_REFRESH_MS = 60_000

type RegisteredProject = { name: string; path: string; available: boolean }

/**
 * Builds what the wheel shows from the host's own state: the project registry
 * (in its order), the open windows, the agent runtime journals and the
 * notification inbox. Nothing here keeps its own copy of project metadata
 * except the logo cache and the last inbox answer, both refreshed in the
 * background; `onChange` reports when either brings something new.
 */
export function createProjectWheelState(props: {
  projects: () => RegisteredProject[]
  windowState: (directory: string) => ProjectWheelProject['windowState']
  runningAgents: (directory: string) => number
  readLogo: (directory: string) => Promise<string | undefined>
  attention: () => Promise<Set<string>>
  onChange: () => void
  now?: () => number
}) {
  const now = props.now ?? Date.now
  const logos = new Map<string, string | undefined>()
  const logosReadAt = new Map<string, number>()
  let attention = new Set<string>()

  const available = (): RegisteredProject[] =>
    props.projects().filter((project) => project.available)

  const refreshLogos = async (): Promise<boolean> => {
    const stale = available().filter(
      (project) =>
        now() - (logosReadAt.get(project.path) ?? -Infinity) >= LOGO_REFRESH_MS,
    )
    const changes = await Promise.all(
      stale.map(async (project) => {
        logosReadAt.set(project.path, now())
        const logo = await props.readLogo(project.path).catch(() => undefined)
        const changed = !logos.has(project.path) || logos.get(project.path) !== logo
        logos.set(project.path, logo)
        return changed
      }),
    )
    return changes.some(Boolean)
  }

  const refreshAttention = async (): Promise<boolean> => {
    const next = await props.attention().catch(() => attention)
    const changed =
      next.size !== attention.size || [...next].some((path) => !attention.has(path))
    attention = next
    return changed
  }

  return {
    snapshot(): { snapshot: ProjectWheelSnapshot } {
      return {
        snapshot: {
          projects: available().map((project) => {
            const logo = logos.get(project.path)
            return {
              id: project.path,
              name: project.name,
              ...(logo ? { logo } : {}),
              windowState: props.windowState(project.path),
              runningAgents: props.runningAgents(project.path),
              needsAttention: attention.has(project.path),
            }
          }),
        },
      }
    },
    /** Reads logos that are due and the inbox, then reports a change if any. */
    async refresh(): Promise<void> {
      const [logosChanged, attentionChanged] = await Promise.all([
        refreshLogos(),
        refreshAttention(),
      ])
      if (logosChanged || attentionChanged) props.onChange()
    },
  }
}
