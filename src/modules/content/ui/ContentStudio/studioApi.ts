import type {
  ContentMetadata,
  ContentCategory,
  ContentDiagnostic,
} from '../../../../schemas/content.schema'
import type { ContentMutation } from '../../core/content/contentRepository/contentRepository'
import type { contentEvidence } from '../../core/content/contentEvidence/contentEvidence'
import type { readKnowledgeContext } from '../../../../core/knowledge/readKnowledgeContext/readKnowledgeContext'
import { apiPost, apiUrl } from '../../../../utils/api/api/api'

export type StudioProject = { projectId: string; name: string }
export type ContentReference = { projectId: string; id: string }
export type OpenStudioEntry = (entry: {
  projectId: string
  id: string
  category: 'posts'
}) => void
export type StudioMedia = { name: string; size: number; lfsPointer: boolean }
export type StudioEntry = {
  path: string
  featureId?: string
  category: ContentCategory
  metadata: ContentMetadata
  body: string
  token: string
  diagnostics: ContentDiagnostic[]
  media: StudioMedia[]
}
export type StudioList = {
  currentProjectId: string
  projects: StudioProject[]
  entries: {
    projectId: string
    id: string | null
    path: string
    title: string | null
    featureId: string | null
    type: string | null
    status: string | null
    updatedAt: string | null
    media: StudioMedia[]
    hasContext: boolean
    diagnostics: ContentDiagnostic[]
    publications: {
      destination: string
      status: ContentMetadata['publications'][number]['status']
      scheduledAt?: string
      publishedAt?: string
    }[]
  }[]
  nextOffset?: number
  diagnostics: { projectId?: string; path?: string; message: string }[]
}
export type StudioEvidence = Awaited<ReturnType<typeof contentEvidence>>['evidence']
export type StudioContextDetail = ReturnType<typeof readKnowledgeContext>

export function contentApi<T>(props: { body: unknown }) {
  return apiPost<T>({ path: '/api/content', body: props.body })
}

export function mutateEntry(props: { projectId: string; mutation: ContentMutation }) {
  return contentApi<{ entry?: StudioEntry }>({
    body: { operation: 'mutate', projectId: props.projectId, mutation: props.mutation },
  })
}

export function writingApi<T>(props: { projectId?: string; body: unknown }) {
  return apiPost<T>({
    path:
      '/api/writing' +
      (props.projectId ? '?projectId=' + encodeURIComponent(props.projectId) : ''),
    body: props.body,
  })
}

export function knowledgeApi<T>(props: { body: unknown }) {
  return apiPost<T>({ path: '/api/knowledge', body: props.body })
}

export function studioMediaUrl(props: {
  projectId: string
  id: string
  name: string
  token?: string
}) {
  const query = new URLSearchParams({
    projectId: props.projectId,
    id: props.id,
    name: props.name,
  })
  if (props.token) query.set('expected', props.token)
  return apiUrl('/api/content/media?' + query)
}

export async function attachStudioMedia(props: {
  reference: ContentReference
  token: string
  file: File
}) {
  if (props.file.size > 100 * 1024 * 1024) throw new Error('Choose media under 100 MiB.')
  const response = await fetch(
    studioMediaUrl({
      projectId: props.reference.projectId,
      id: props.reference.id,
      name: props.file.name,
      token: props.token,
    }),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: props.file,
    },
  )
  const data = await response.json()
  if (!response.ok) throw new Error(data.error?.message ?? 'Could not attach this file.')
  return { entry: data.entry as StudioEntry }
}

export function generationApi<T>(props: { body: unknown }) {
  return apiPost<T>({ path: '/api/content/generation', body: props.body })
}
