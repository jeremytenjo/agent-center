import { createHash } from 'node:crypto'
import { realpathSync } from 'node:fs'
import { resolve } from 'node:path'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { readProjects } from '../../../../core/repositories/readProjects/readProjects'

/**
 * A project's HQ id: a short hash of its real path. The Personal Assistant
 * names projects by this id, so a tool call never carries a path.
 */
export function hqProjectId(props: { path: string }): { id: string } {
  let real = resolve(props.path)
  try {
    real = realpathSync(real)
  } catch {
    // A missing folder keeps its resolved path; it is reported unavailable.
  }
  return { id: createHash('sha256').update(real).digest('hex').slice(0, 12) }
}

export type HqRegisteredProject = { id: string; name: string; path: string }

/** The registered projects (from the desktop host's projects.json) with their HQ ids. */
export function listHqProjects(props: { projectsFile: string }): {
  projects: HqRegisteredProject[]
} {
  const { projects } = readProjects({ file: props.projectsFile, legacyFile: '' })
  return {
    projects: projects
      .filter((project) => project.available)
      .map((project) => ({
        id: hqProjectId({ path: project.path }).id,
        name: project.name,
        path: project.path,
      })),
  }
}

/** Finds a registered project by HQ id; anything else is refused. */
export function resolveHqProject(props: { projectsFile: string; id: string }): {
  project: HqRegisteredProject
} {
  if (!/^[a-f0-9]{12}$/.test(props.id))
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Use a project id from hq_list_projects.',
    })
  const project = listHqProjects(props).projects.find((item) => item.id === props.id)
  if (!project)
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: 'No registered project has that id. Call hq_list_projects.',
    })
  return { project }
}
