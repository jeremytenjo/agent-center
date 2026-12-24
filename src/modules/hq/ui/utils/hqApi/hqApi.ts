import { apiDelete, apiPost, apiUrl } from '../../../../../utils/api/api/api'
import type {
  HqChartSpec,
  HqDashboard,
  HqEntrySummary,
  HqPage,
  HqPageSummary,
  HqPosthogSettings,
  HqQueryResult,
} from '../../../../../schemas/hq.schema'

export type HqPagesResponse = { directory: string; pages: HqPageSummary[] }
export type HqPageResponse = { page: HqPage }
export type HqFolderResponse = { folder: HqPageSummary }
export type HqEntriesResponse = { entries: HqEntrySummary[] }
export type HqAnalyticsResponse = {
  analytics: {
    settings: HqPosthogSettings | null
    hasKey: boolean
    dashboard: HqDashboard
    charts: HqChartSpec[]
  }
}
export type HqChartDataResponse = { result: HqQueryResult }

/** Events that refresh HQ views: its own changes and file edits in the project. */
export const HQ_EVENTS = { types: ['hq-changed'] }

export const hqPagePath = (id: string): string =>
  `/api/hq/page?${new URLSearchParams({ id })}`

export async function createHqPage(props: {
  parentId?: string
  title: string
}): Promise<HqPageResponse> {
  return apiPost<HqPageResponse>({
    path: '/api/hq/pages',
    body: { title: props.title, ...(props.parentId ? { parentId: props.parentId } : {}) },
  })
}

export async function createHqFolder(props: {
  parentId?: string
  title: string
}): Promise<HqFolderResponse> {
  return apiPost<HqFolderResponse>({
    path: '/api/hq/folders',
    body: { title: props.title, ...(props.parentId ? { parentId: props.parentId } : {}) },
  })
}

export async function saveHqPage(props: {
  id: string
  title: string
  icon?: string
  body: string
  revision?: string
}): Promise<HqPageResponse> {
  return apiPost<HqPageResponse>({
    path: hqPagePath(props.id),
    body: {
      title: props.title,
      body: props.body,
      ...(props.icon ? { icon: props.icon } : {}),
      ...(props.revision ? { revision: props.revision } : {}),
    },
  })
}

export async function deleteHqPage(props: { id: string }): Promise<void> {
  await apiDelete({ path: hqPagePath(props.id), body: {} })
}

/** Marks a page important, which the HQ tab counts, or clears the mark. */
export async function setHqPageImportant(props: {
  id: string
  important: boolean
}): Promise<void> {
  await apiPost({
    path: `/api/hq/page/important?${new URLSearchParams({ id: props.id })}`,
    body: { important: props.important },
  })
}

export async function renameHqPage(props: {
  id: string
  title: string
}): Promise<{ id: string; title: string }> {
  return apiPost<{ id: string; title: string }>({
    path: `/api/hq/page/rename?${new URLSearchParams({ id: props.id })}`,
    body: { title: props.title },
  })
}

export async function orderHqPages(props: { order: string[] }): Promise<void> {
  await apiPost({ path: '/api/hq/pages/order', body: { order: props.order } })
}

export async function uploadHqImage(props: {
  pageId: string
  file: File
}): Promise<{ src: string }> {
  const response = await fetch(
    apiUrl(
      '/api/hq/page/image?' +
        new URLSearchParams({ id: props.pageId, name: props.file.name }),
    ),
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: props.file,
    },
  )
  const data = (await response.json().catch(() => ({}))) as {
    image?: { src: string }
    error?: { message?: string }
  }
  if (!response.ok || !data.image)
    throw new Error(data.error?.message ?? 'Could not save the image.')
  return { src: data.image.src }
}

export async function saveHqPosthogSettings(props: {
  settings: HqPosthogSettings
}): Promise<void> {
  await apiPost({ path: '/api/hq/analytics/settings', body: props.settings })
}

export async function saveHqPosthogKey(props: { key: string }): Promise<void> {
  await apiPost({ path: '/api/hq/analytics/key', body: { key: props.key } })
}

export async function removeHqPosthogKey(): Promise<void> {
  await apiDelete({ path: '/api/hq/analytics/key', body: {} })
}

export async function seedHqDashboard(): Promise<void> {
  await apiPost({ path: '/api/hq/analytics/seed', body: {} })
}

export async function saveHqDashboard(props: { dashboard: HqDashboard }): Promise<void> {
  await apiPost({ path: '/api/hq/dashboard', body: props.dashboard })
}

export async function saveHqChart(props: { chart: HqChartSpec }): Promise<void> {
  await apiPost({ path: '/api/hq/charts', body: props.chart })
}

export async function deleteHqChart(props: { id: string }): Promise<void> {
  await apiDelete({ path: `/api/hq/charts/${props.id}`, body: {} })
}

export async function runHqQuery(props: { query: string }): Promise<HqChartDataResponse> {
  return apiPost<HqChartDataResponse>({
    path: '/api/hq/query',
    body: { query: props.query },
  })
}
