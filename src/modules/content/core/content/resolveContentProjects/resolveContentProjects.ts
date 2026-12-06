import { realpath } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { resolveActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { readProjects } from '../../../../../core/repositories/readProjects/readProjects'
import { resolveUserDataDirectory } from '../../../../../core/storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { ERROR_CODES } from '../../../../../core/errors/AgentCenterError'
import { contentError } from '../contentRepository/utils/contentFiles'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'

export async function resolveContentProjects(props: {
  root: string
  projectId?: string
  all?: boolean
}) {
  const bound = readBoundFeature().featureId
  const root = await realpath(props.root)
  if (bound && (!process.env.AC_ROOT || root !== (await realpath(process.env.AC_ROOT))))
    contentError({
      message: 'Content access must stay in the feature agent’s configured project.',
      code: ERROR_CODES.repositoryBoundary,
    })
  const current = (await resolveActivityProject({ root })).project
  const all = props.all
  if (bound && (all || (props.projectId && props.projectId !== current.projectId)))
    contentError({
      message: 'Cross-project content access is outside this feature agent’s scope.',
      code: ERROR_CODES.featureScope,
    })
  const projects = [{ ...current, name: basename(current.repositoryRoot) }]
  const failures: { projectId?: string; path?: string; message: string }[] = []
  if (all || (props.projectId && props.projectId !== current.projectId)) {
    const { userDataDirectory } = resolveUserDataDirectory({})
    const registered = readProjects({
      file: join(userDataDirectory, 'projects.json'),
      legacyFile: join(userDataDirectory, 'project.json'),
      forAuthorization: true,
    })
    for (const registeredProject of registered.projects) {
      if (!registeredProject.available) {
        if (all)
          failures.push({
            message: `Registered project "${registeredProject.name}" is unavailable.`,
          })
        continue
      }
      try {
        const { project } = await resolveActivityProject({ root: registeredProject.path })
        const existing = projects.find((item) => item.projectId === project.projectId)
        if (existing && existing.repositoryRoot !== project.repositoryRoot) {
          if (all)
            failures.push({
              projectId: project.projectId,
              message: `Registered project "${registeredProject.name}" shares a content identity with "${existing.name}". Open its workspace directly to edit that checkout.`,
            })
          continue
        }
        if (existing) existing.name = registeredProject.name
        else projects.push({ ...project, name: registeredProject.name })
      } catch (error) {
        if (!all) throw error
        failures.push({
          message: `Could not open registered project "${registeredProject.name}".`,
        })
      }
    }
  }
  const project = props.projectId
    ? projects.find((item) => item.projectId === props.projectId)
    : projects[0]
  if (!project)
    contentError({
      message: 'The selected content project is unavailable or unregistered.',
      code: ERROR_CODES.repositoryBoundary,
    })
  return { project, projects, failures, currentProjectId: current.projectId }
}
