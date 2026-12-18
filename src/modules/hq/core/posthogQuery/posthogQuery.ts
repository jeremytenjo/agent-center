import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import type { HqPosthogSettings, HqQueryResult } from '../../../../schemas/hq.schema'
import { resolveHqDirectory } from '../hqDirectory/hqDirectory'
import { readHqIndex, updateHqIndex } from '../hqIndex/hqIndex'
import { hqProjectId } from '../hqProjectId/hqProjectId'
import { readPosthogKey } from '../posthogKeychain/posthogKeychain'
import { readHqChart } from '../hqCharts/hqCharts'
import { hqPosthogSettingsSchema } from '../../../../schemas/hq.schema'

export const HQ_QUERY_MAX_ROWS = 500
const QUERY_TIMEOUT_MS = 30_000

type FetchLike = typeof fetch

/** Runs one HogQL query against PostHog's query API and bounds the result. */
export async function runPosthogHogql(props: {
  settings: HqPosthogSettings
  apiKey: string
  query: string
  fetcher?: FetchLike
}): Promise<{ result: HqQueryResult }> {
  const fetcher = props.fetcher ?? fetch
  const url = `${props.settings.host.replace(/\/+$/, '')}/api/projects/${props.settings.projectId}/query/`
  const response = await fetcher(url, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${props.apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      query: { kind: 'HogQLQuery', query: props.query },
      name: 'agent-center-hq',
    }),
    signal: AbortSignal.timeout(QUERY_TIMEOUT_MS),
  })
  const body = (await response.json().catch(() => ({}))) as {
    columns?: unknown
    results?: unknown
    detail?: unknown
    error?: unknown
  }
  if (!response.ok)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `PostHog answered ${response.status}: ${String(body.detail ?? body.error ?? response.statusText).slice(0, 400)}`,
    })
  const columns = Array.isArray(body.columns)
    ? body.columns.map((column) => String(column))
    : []
  const rows = Array.isArray(body.results)
    ? body.results.filter((row): row is unknown[] => Array.isArray(row))
    : []
  return {
    result: {
      columns,
      rows: rows.slice(0, HQ_QUERY_MAX_ROWS),
      truncated: rows.length > HQ_QUERY_MAX_ROWS,
    },
  }
}

/** The project's PostHog connection: settings from hq.json and whether a key is saved. */
export async function readHqAnalyticsConnection(props: { root: string }): Promise<{
  connection: { settings: HqPosthogSettings | null; hasKey: boolean; projectId: string }
}> {
  const hq = await resolveHqDirectory({ root: props.root })
  const { index } = await readHqIndex({ hqDirectory: hq.absolute })
  const { id } = hqProjectId({ path: hq.root })
  const { key } = await readPosthogKey({ projectId: id })
  return {
    connection: { settings: index.posthog ?? null, hasKey: Boolean(key), projectId: id },
  }
}

/** Saves the PostHog host and project id in `hq/hq.json`. */
export async function saveHqPosthogSettings(props: {
  root: string
  settings: unknown
}): Promise<{ settings: HqPosthogSettings }> {
  const parsed = hqPosthogSettingsSchema.safeParse(props.settings)
  if (!parsed.success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: parsed.error.issues.map((issue) => issue.message).join(' '),
    })
  const hq = await resolveHqDirectory({ root: props.root })
  await updateHqIndex({
    hqDirectory: hq.absolute,
    update: (index) => ({ ...index, posthog: parsed.data }),
  })
  return { settings: parsed.data }
}

/** Runs a HogQL query with the project's saved PostHog settings and key. */
export async function runHqQuery(props: {
  root: string
  query: string
  fetcher?: FetchLike
}): Promise<{ result: HqQueryResult }> {
  const query = props.query.trim()
  if (!query || query.length > 8_000)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Write a HogQL query of at most 8,000 characters.',
    })
  const { connection } = await readHqAnalyticsConnection({ root: props.root })
  if (!connection.settings || !connection.hasKey)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Connect PostHog in HQ → Analytics first.',
    })
  const { key } = await readPosthogKey({ projectId: connection.projectId })
  return runPosthogHogql({
    settings: connection.settings,
    apiKey: key ?? '',
    query,
    fetcher: props.fetcher,
  })
}

/** Runs a saved chart's query. */
export async function runHqChart(props: {
  root: string
  id: string
  fetcher?: FetchLike
}): Promise<{ result: HqQueryResult }> {
  const { chart } = await readHqChart({ root: props.root, id: props.id })
  return runHqQuery({ root: props.root, query: chart.query, fetcher: props.fetcher })
}
