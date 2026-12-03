import { realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import { resolveActivityProject } from '../../activity/projectActivity/projectActivity'
import { readGit } from '../../activity/gitActivity/readGitRepository/readGitRepository'
import { readProjects } from '../../repositories/readProjects/readProjects'
import { resolveUserDataDirectory } from '../../storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { ERROR_CODES } from '../../errors/AgentCenterError'
import { contentIdSchema, type ContentDiagnostic } from '../../../schemas/content.schema'
import { contentEvidence } from '../contentEvidence/contentEvidence'
import {
  contentQuerySchema,
  loadContent,
  mutateContent,
  queryContentIndex,
  reconcileContent,
} from '../contentIndex/contentIndex'
import { contentMutationSchema } from '../contentRepository/contentRepository'
import { contentError } from '../contentRepository/utils/contentFiles'
import { mediaWarning } from '../contentRepository/utils/contentMarkdown'

const projectId = z.string().min(1).max(256).optional()
const requestSchema = z.discriminatedUnion('operation', [
  z.strictObject({
    operation: z.literal('list'),
    projectId,
    all: z.boolean().default(false),
    filters: contentQuerySchema.partial().optional(),
  }),
  z.strictObject({ operation: z.literal('load'), projectId, id: contentIdSchema }),
  z.strictObject({ operation: z.literal('evidence'), projectId, id: contentIdSchema }),
  z.strictObject({ operation: z.literal('rebuild'), projectId }),
  z.strictObject({
    operation: z.literal('mutate'),
    projectId,
    mutation: contentMutationSchema,
  }),
])

async function repositoryDiagnostics(props: {
  root: string
  path: string
  status?: string
  media?: { name: string; size: number; lfsPointer: boolean }[]
}) {
  const diagnostics: ContentDiagnostic[] = []
  if (props.status !== 'published') {
    const visibility = await readGit({
      root: props.root,
      args: ['config', '--local', '--get', 'agentcenter.repositoryVisibility'],
      maxBuffer: 1024,
    }).catch(() => undefined)
    if (visibility?.stdout.trim().toLowerCase() === 'public')
      diagnostics.push({
        path: props.path,
        severity: 'warning',
        message:
          'This repository is marked public. Unpublished content can be visible to anyone with repository access.',
      })
  }
  const large = props.media?.filter((asset) => asset.size >= mediaWarning) ?? []
  if (large.length) {
    const checked = await readGit({
      root: props.root,
      args: ['check-attr', '-z', '--stdin', 'filter'],
      input: large.map((asset) => props.path + '/' + asset.name).join('\0') + '\0',
      maxBuffer: 128 * 1024,
    }).catch(() => undefined)
    const output = checked?.stdout.split('\0') ?? []
    large.forEach((asset, index) => {
      const tracked = output[index * 3 + 2] === 'lfs'
      diagnostics.push({
        path: props.path + '/' + asset.name,
        severity: 'warning',
        message: asset.lfsPointer
          ? 'This checkout contains a Git LFS pointer. Materialize the asset using the repository’s Git LFS workflow.'
          : tracked
            ? 'This large asset matches an existing Git LFS filter. Check LFS availability and storage quota before committing.'
            : 'This large asset has no detected Git LFS filter. Check hosting limits or use a smaller asset.',
      })
    })
  }
  return { diagnostics }
}

export async function contentRequest(props: {
  root: string
  request: unknown
  attachment?: Buffer
}) {
  const parsed = requestSchema.safeParse(props.request)
  if (!parsed.success)
    contentError({
      code: ERROR_CODES.invalidArguments,
      message: parsed.error.issues
        .map((issue) => `${issue.path.join('.') || 'Request'}: ${issue.message}`)
        .join(' '),
    })
  const request = parsed.data
  const bound = process.env.AC_FEATURE_ID?.trim()
  const root = await realpath(props.root)
  if (bound && (!process.env.AC_ROOT || root !== (await realpath(process.env.AC_ROOT))))
    contentError({
      message: 'Content access must stay in the feature agent’s configured project.',
      code: ERROR_CODES.repositoryBoundary,
    })
  const current = (await resolveActivityProject({ root })).project
  const all = request.operation === 'list' && request.all
  if (bound && (all || (request.projectId && request.projectId !== current.projectId)))
    contentError({
      message: 'Cross-project content access is outside this feature agent’s scope.',
      code: ERROR_CODES.featureScope,
    })
  const projects = [current]
  const failures: { projectId?: string; path?: string; message: string }[] = []
  if (all || (request.projectId && request.projectId !== current.projectId)) {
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
        if (!projects.some((item) => item.repositoryRoot === project.repositoryRoot))
          projects.push(project)
      } catch (error) {
        if (!all) throw error
        failures.push({
          message: `Could not open registered project "${registeredProject.name}".`,
        })
      }
    }
  }
  const project = request.projectId
    ? projects.find((item) => item.projectId === request.projectId)
    : current
  if (!project)
    contentError({
      message: 'The selected content project is unavailable or unregistered.',
      code: ERROR_CODES.repositoryBoundary,
    })
  if (request.operation === 'list') {
    const indexed = []
    for (const item of all && !request.projectId ? projects : [project]) {
      try {
        const result = await reconcileContent({
          project: item,
          featureId: request.filters?.featureId,
        })
        indexed.push(item)
        result.diagnostics.forEach((diagnostic) =>
          failures.push({ projectId: item.projectId, ...diagnostic }),
        )
      } catch (error) {
        if (!all) throw error
        failures.push({
          projectId: item.projectId,
          message:
            error instanceof Error ? error.message : 'Could not index this project.',
        })
      }
    }
    return {
      ...queryContentIndex({ projects: indexed, filters: request.filters }),
      diagnostics: failures,
    }
  }
  if (request.operation === 'evidence')
    return contentEvidence({ project, id: request.id })
  if (request.operation === 'rebuild') return reconcileContent({ project, rebuild: true })
  const result =
    request.operation === 'load'
      ? await loadContent({ project, id: request.id })
      : await mutateContent({
          project,
          request: request.mutation,
          attachment: props.attachment,
        })
  if (!('entry' in result) || !result.entry) return result
  const { diagnostics } = await repositoryDiagnostics({
    root: project.repositoryRoot,
    path: result.entry.path,
    status: result.entry.metadata.status,
    media: result.entry.media,
  })
  result.entry.diagnostics.push(...diagnostics)
  return result
}
