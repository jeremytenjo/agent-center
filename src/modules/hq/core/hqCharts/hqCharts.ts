import { readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'

import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import {
  hqChartSpecSchema,
  hqDashboardSchema,
  type HqChartSpec,
  type HqDashboard,
} from '../../../../schemas/hq.schema'
import { resolveHqDirectory } from '../hqDirectory/hqDirectory'
import { containedHqPath, hqNotFound, writeFileAtomically } from '../hqFiles/hqFiles'
import { defaultHqCharts } from '../hqDefaultCharts/hqDefaultCharts'

const CHARTS_FOLDER = 'charts'
const DASHBOARD_FILE = 'dashboards/main.json'
const SLUG = /^[a-z0-9][a-z0-9-]{0,79}$/

function assertChartId(props: { id: string }): void {
  if (!SLUG.test(props.id))
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A chart id is a lowercase slug, such as signups-by-day.',
    })
}

/** Every chart spec under `hq/charts/`; unreadable files are skipped. */
export async function listHqCharts(props: { root: string }): Promise<{
  charts: HqChartSpec[]
}> {
  const hq = await resolveHqDirectory({ root: props.root })
  const folder = join(hq.absolute, CHARTS_FOLDER)
  const files = (await readdir(folder, { withFileTypes: true }).catch(() => []))
    .filter((item) => item.isFile() && item.name.endsWith('.json'))
    .map((item) => item.name.slice(0, -5))
    .filter((id) => SLUG.test(id))
  const charts = await Promise.all(
    files.map((id) =>
      readHqChart({ root: props.root, id })
        .then((result) => result.chart)
        .catch(() => null),
    ),
  )
  return {
    charts: charts
      .filter((chart): chart is HqChartSpec => chart !== null)
      .sort((a, b) => a.title.localeCompare(b.title)),
  }
}

export async function readHqChart(props: { root: string; id: string }): Promise<{
  chart: HqChartSpec
}> {
  assertChartId(props)
  const hq = await resolveHqDirectory({ root: props.root })
  const { absolute } = await containedHqPath({
    hqDirectory: hq.absolute,
    relativePath: `${CHARTS_FOLDER}/${props.id}.json`,
  })
  const text = await readFile(absolute, 'utf8').catch(() => null)
  if (text === null) return hqNotFound({ what: `The chart ${props.id}` })
  const parsed = hqChartSpecSchema.safeParse(JSON.parse(text))
  if (!parsed.success || parsed.data.id !== props.id)
    throw new AgentCenterError({
      code: ERROR_CODES.validationFailed,
      message: `The chart ${props.id} is not a valid chart spec.`,
    })
  return { chart: parsed.data }
}

/** Validates and saves a chart spec; the file name is its id. */
export async function saveHqChart(props: { root: string; chart: unknown }): Promise<{
  chart: HqChartSpec
}> {
  const parsed = hqChartSpecSchema.safeParse(props.chart)
  if (!parsed.success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: parsed.error.issues
        .slice(0, 3)
        .map((issue) => `${issue.path.join('.') || 'chart'}: ${issue.message}`)
        .join('; '),
    })
  const chart = parsed.data
  const hq = await resolveHqDirectory({ root: props.root })
  const { absolute } = await containedHqPath({
    hqDirectory: hq.absolute,
    relativePath: `${CHARTS_FOLDER}/${chart.id}.json`,
  })
  await writeFileAtomically({
    file: absolute,
    content: `${JSON.stringify(chart, null, 2)}\n`,
  })
  return { chart }
}

/** Deletes a chart and takes it off the dashboard. */
export async function deleteHqChart(props: { root: string; id: string }): Promise<{
  deleted: string
}> {
  assertChartId(props)
  const hq = await resolveHqDirectory({ root: props.root })
  const { absolute } = await containedHqPath({
    hqDirectory: hq.absolute,
    relativePath: `${CHARTS_FOLDER}/${props.id}.json`,
  })
  await rm(absolute, { force: true })
  const { dashboard } = await readHqDashboard({ root: props.root })
  await writeHqDashboard({
    root: props.root,
    dashboard: {
      widgets: dashboard.widgets.filter((widget) => widget.chartId !== props.id),
    },
  })
  return { deleted: props.id }
}

/** The dashboard layout; empty until a chart is added. */
export async function readHqDashboard(props: { root: string }): Promise<{
  dashboard: HqDashboard
}> {
  const hq = await resolveHqDirectory({ root: props.root })
  const text = await readFile(join(hq.absolute, DASHBOARD_FILE), 'utf8').catch(() => null)
  if (!text) return { dashboard: { widgets: [] } }
  try {
    const parsed = hqDashboardSchema.safeParse(JSON.parse(text))
    return { dashboard: parsed.success ? parsed.data : { widgets: [] } }
  } catch {
    return { dashboard: { widgets: [] } }
  }
}

export async function writeHqDashboard(props: {
  root: string
  dashboard: unknown
}): Promise<{
  dashboard: HqDashboard
}> {
  const parsed = hqDashboardSchema.safeParse(props.dashboard)
  if (!parsed.success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'The dashboard lists chart ids with a size of sm, md or lg.',
    })
  const hq = await resolveHqDirectory({ root: props.root })
  await writeFileAtomically({
    file: join(hq.absolute, DASHBOARD_FILE),
    content: `${JSON.stringify(parsed.data, null, 2)}\n`,
  })
  return { dashboard: parsed.data }
}

/** Adds a chart to the dashboard, or changes its size when it is already there. */
export async function addHqChartToDashboard(props: {
  root: string
  chartId: string
  size?: 'sm' | 'md' | 'lg'
}): Promise<{ dashboard: HqDashboard }> {
  await readHqChart({ root: props.root, id: props.chartId })
  const { dashboard } = await readHqDashboard({ root: props.root })
  const size = props.size ?? 'md'
  const present = dashboard.widgets.some((widget) => widget.chartId === props.chartId)
  return writeHqDashboard({
    root: props.root,
    dashboard: {
      widgets: present
        ? dashboard.widgets.map((widget) =>
            widget.chartId === props.chartId ? { ...widget, size } : widget,
          )
        : [...dashboard.widgets, { chartId: props.chartId, size }],
    },
  })
}

/**
 * Writes the starter charts (errors and event volume) and puts them on the
 * dashboard, skipping any chart id that already exists.
 */
export async function seedHqCharts(props: { root: string }): Promise<{
  dashboard: HqDashboard
}> {
  const { charts } = await listHqCharts(props)
  const existing = new Set(charts.map((chart) => chart.id))
  const added = defaultHqCharts().charts.filter((chart) => !existing.has(chart.chart.id))
  await Promise.all(
    added.map((item) => saveHqChart({ root: props.root, chart: item.chart })),
  )
  const { dashboard } = await readHqDashboard(props)
  const present = new Set(dashboard.widgets.map((widget) => widget.chartId))
  return writeHqDashboard({
    root: props.root,
    dashboard: {
      widgets: [
        ...dashboard.widgets,
        ...defaultHqCharts()
          .charts.filter((item) => !present.has(item.chart.id))
          .map((item) => ({ chartId: item.chart.id, size: item.size })),
      ],
    },
  })
}
