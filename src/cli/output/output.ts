import type { FeatureSummaryView } from '../../core/presentation/buildFeatureViews/buildFeatureViews'

export function formatTable(props: { headers: string[]; rows: string[][] }): string {
  const widths = props.headers.map((header, index) =>
    Math.max(header.length, ...props.rows.map((row) => (row[index] ?? '').length)),
  )
  const line = (cells: string[]): string =>
    cells
      .map((cell, index) => cell.padEnd(widths[index] ?? cell.length))
      .join('  ')
      .trimEnd()
  return [
    line(props.headers),
    line(widths.map((width) => '-'.repeat(width))),
    ...props.rows.map(line),
  ].join('\n')
}

export function formatFeatureList(props: {
  features: FeatureSummaryView[]
  root: string
}): string {
  if (props.features.length === 0) {
    return `No features found under ${props.root}/features.`
  }
  const rows = props.features.map((feature) => [
    feature.id,
    feature.title,
    feature.status,
    feature.approval.approved ? 'approved' : feature.approval.stale ? 'stale' : 'pending',
    `${feature.taskProgress.verified}/${feature.taskProgress.total}`,
    feature.latestEvaluation.overall,
    String(feature.findingCounts.errors),
  ])
  return formatTable({
    headers: ['ID', 'TITLE', 'STATUS', 'APPROVAL', 'TASKS', 'EVAL', 'ERRORS'],
    rows,
  })
}

export function bulletList(props: { items: string[]; empty?: string }): string {
  if (props.items.length === 0) return props.empty ?? '(none)'
  return props.items.map((item) => `- ${item}`).join('\n')
}

export function section(props: { title: string; body: string }): string {
  return `${props.title}\n${props.body}`
}
