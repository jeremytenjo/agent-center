import type { FeatureDetailView } from '../../../../../../core/presentation/buildFeatureViews/buildFeatureViews'

export function summarizePlanDiff(diff: string): {
  files: string[]
  additions: number
  deletions: number
} {
  const files: string[] = []
  let additions = 0
  let deletions = 0
  diff.split('\n').forEach((line) => {
    if (line.startsWith('diff --git ')) {
      const match = line.match(/^diff --git a\/(.+?) b\/(.+)$/)
      if (match?.[2]) files.push(match[2])
      return
    }
    if (line.startsWith('+') && !line.startsWith('+++')) additions += 1
    if (line.startsWith('-') && !line.startsWith('---')) deletions += 1
  })
  return { files, additions, deletions }
}

export function approvalLabel(detail: FeatureDetailView): string {
  if (detail.summary.approval.approved) return 'Human approved'
  if (detail.summary.approval.stale) return 'Approval stale'
  return 'Approval pending'
}

export function BulletList(props: { items: string[]; empty?: string }) {
  if (props.items.length === 0) {
    return (
      <p className='text-sm text-muted-foreground'>{props.empty ?? 'None recorded.'}</p>
    )
  }
  return (
    <ul className='flex flex-col gap-2'>
      {props.items.map((item) => (
        <li
          key={item}
          className='rounded-lg border border-border bg-muted/20 px-3 py-2 text-sm'
        >
          {item}
        </li>
      ))}
    </ul>
  )
}
