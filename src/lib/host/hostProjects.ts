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
  /** Behind the phone gateway a project is a page of its own. */
  href?: string
}

const gatewayProjectsSchema = z.object({
  projects: z.array(
    z.object({ id: z.string(), name: z.string(), available: z.boolean() }),
  ),
})

/**
 * The registered projects. The desktop app asks the main process; a browser
 * behind the phone gateway gets them from the gateway, with each project's
 * page and logo by id. Anywhere else there is no project list.
 */
export async function listHostProjects(
  props: { logos?: boolean } = {},
): Promise<{ projects: HostProject[] }> {
  const bridge = desktopBridge()
  if (bridge) {
    const { projects } = await bridge.listProjects(
      props.logos ? { logos: true } : undefined,
    )
    return {
      projects: projects.map((project) => ({
        key: project.path,
        name: project.name,
        available: project.available,
        path: project.path,
        ...(project.pinned !== undefined ? { pinned: project.pinned } : {}),
        ...(project.favicon ? { favicon: project.favicon } : {}),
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
    })),
  }
}
