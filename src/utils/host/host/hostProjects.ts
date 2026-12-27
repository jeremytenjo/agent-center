import { z } from 'zod'

import { desktopBridge } from './host'
import { gatewayPageHref } from './gatewayScope'

export type HostProject = {
  /** Stable key: the folder on the Mac, or the gateway's project id. */
  key: string
  name: string
  available: boolean
  /** The folder, shown on the Mac; the phone never sees paths. */
  path?: string
  pinned?: boolean
  favicon?: string
  runningCount?: number
  unreadCount?: number
  /** Behind the phone gateway a project is a page of its own. */
  href?: string
}

const gatewayProjectsSchema = z.object({
  projects: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      available: z.boolean(),
      runningCount: z.number().int().nonnegative().optional(),
      unreadCount: z.number().int().nonnegative().optional(),
    }),
  ),
})

/**
 * The registered projects. The desktop app asks the main process; a browser
 * behind the phone gateway gets them from the gateway, with each project's
 * page and logo by id. Anywhere else there is no project list.
 */
export async function listHostProjects(
  props: { logos?: boolean; counts?: boolean } = {},
): Promise<{ projects: HostProject[] }> {
  const bridge = desktopBridge()
  if (bridge) {
    const options =
      props.logos || props.counts
        ? {
            ...(props.logos ? { logos: true } : {}),
            ...(props.counts ? { counts: true } : {}),
          }
        : undefined
    const { projects } = await bridge.listProjects(options)
    return {
      projects: projects.map((project) => ({
        key: project.path,
        name: project.name,
        available: project.available,
        path: project.path,
        ...(project.pinned !== undefined ? { pinned: project.pinned } : {}),
        ...(project.favicon ? { favicon: project.favicon } : {}),
        ...(project.runningCount !== undefined
          ? { runningCount: project.runningCount }
          : {}),
        ...(project.unreadCount !== undefined
          ? { unreadCount: project.unreadCount }
          : {}),
      })),
    }
  }
  const response = await fetch('/gateway/projects', {
    credentials: 'same-origin',
    headers: { Accept: 'application/json' },
  })
  if (!(response.headers.get('content-type') ?? '').includes('application/json'))
    return { projects: [] }
  if (!response.ok) throw new Error(`${response.status} ${response.statusText}`)
  const { projects } = gatewayProjectsSchema.parse(await response.json())
  return {
    projects: projects.map((project) => ({
      key: project.id,
      name: project.name,
      available: project.available,
      href: gatewayPageHref({ scope: { kind: 'project', projectId: project.id } }),
      ...(props.logos ? { favicon: `/gateway/projects/${project.id}/logo` } : {}),
      ...(project.runningCount !== undefined
        ? { runningCount: project.runningCount }
        : {}),
      ...(project.unreadCount !== undefined ? { unreadCount: project.unreadCount } : {}),
    })),
  }
}
