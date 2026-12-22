import type { FeatureDetailView } from '@agent-center/core/presentation/buildFeatureViews/buildFeatureViews'
import { Badge, EmptyState, Section } from '@agent-center/components/ui/Ui'
import { Button } from '@agent-center/components/ui/button'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@agent-center/components/ui/table'

function operationTone(operation: string): 'good' | 'warn' | 'info' | 'neutral' {
  if (operation === 'create') return 'good'
  if (operation === 'modify') return 'warn'
  if (operation === 'reuse') return 'info'
  return 'neutral'
}

export function ArchitectureDetails(props: {
  data: FeatureDetailView
  onRefresh?: () => void
}) {
  const repository = props.data.repository

  if (!repository) {
    return (
      <EmptyState
        title='No repository comparison'
        body='Add planned files to tasks, or run ac architecture <feature-id> to inspect the repository scan.'
        action={
          props.onRefresh ? (
            <Button variant='outline' onClick={props.onRefresh}>
              Refresh data
            </Button>
          ) : null
        }
      />
    )
  }

  const groups = new Map<string, typeof repository.plannedFiles>()
  for (const file of repository.plannedFiles) {
    const topLevel = file.path.includes('/') ? file.path.split('/')[0] : 'root'
    const group = groups.get(topLevel) ?? []
    group.push(file)
    groups.set(topLevel, group)
  }

  const preferredOrder = [
    'app',
    'app-components',
    'components',
    'data',
    'integrations',
    'content',
    'scripts',
    'public',
    'docs',
  ]
  const orderedGroups = [...groups.entries()]
    .map(([name, files]) => ({
      name,
      files: [...files].sort((left, right) => left.path.localeCompare(right.path)),
    }))
    .sort((left, right) => {
      const leftIndex = preferredOrder.indexOf(left.name)
      const rightIndex = preferredOrder.indexOf(right.name)
      if (leftIndex !== -1 || rightIndex !== -1) {
        return (
          (leftIndex === -1 ? Number.MAX_SAFE_INTEGER : leftIndex) -
          (rightIndex === -1 ? Number.MAX_SAFE_INTEGER : rightIndex)
        )
      }
      return left.name.localeCompare(right.name)
    })

  return (
    <div className='flex flex-col gap-4'>
      <div className='flex flex-wrap gap-1.5'>
        <Badge tone='good'>
          {repository.plannedFiles.filter((file) => file.status === 'present').length}{' '}
          present
        </Badge>
        <Badge tone='accent'>
          {repository.plannedFiles.filter((file) => file.status === 'expected').length}{' '}
          expected create
        </Badge>
        <Badge tone='warn'>
          {
            repository.plannedFiles.filter((file) => file.status === 'unexpected_present')
              .length
          }{' '}
          unexpected
        </Badge>
        <Badge tone='bad'>
          {repository.plannedFiles.filter((file) => file.status === 'missing').length}{' '}
          missing
        </Badge>
        <Badge>{repository.unplannedFiles.length} unplanned dependencies</Badge>
      </div>
      <Section title='Planned versus actual'>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>File</TableHead>
              <TableHead>Operation</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Tasks</TableHead>
            </TableRow>
          </TableHeader>
          {orderedGroups.map((group, index) => (
            <TableBody key={group.name}>
              {index > 0 ? (
                <TableRow aria-hidden='true' className='border-0 hover:bg-transparent'>
                  <TableCell colSpan={4} className='h-5 border-0 p-0' />
                </TableRow>
              ) : null}
              <TableRow className='hover:bg-transparent'>
                <TableHead
                  colSpan={4}
                  scope='colgroup'
                  className='h-auto bg-muted/20 py-2 text-xs text-muted-foreground'
                >
                  <span className='flex flex-wrap items-center gap-x-2 gap-y-1'>
                    <span className='font-mono text-sm font-medium text-foreground'>
                      {group.name}/
                    </span>
                    <span>{group.files.length} file(s)</span>
                    <span aria-hidden='true'>·</span>
                    <span>
                      {group.files.filter((file) => file.status === 'present').length}{' '}
                      present
                    </span>
                    <span aria-hidden='true'>·</span>
                    <span>
                      {group.files.filter((file) => file.status === 'expected').length}{' '}
                      expected
                    </span>
                  </span>
                </TableHead>
              </TableRow>
              {group.files.map((file) => (
                <TableRow key={file.path}>
                  <TableCell className='font-mono text-xs'>{file.path}</TableCell>
                  <TableCell>
                    <Badge
                      tone={operationTone(file.operation)}
                      className='font-mono text-[10px] tracking-wide uppercase'
                    >
                      {file.operation}
                    </Badge>
                  </TableCell>
                  <TableCell>{file.status.replaceAll('_', ' ')}</TableCell>
                  <TableCell className='font-mono text-xs'>
                    {file.taskIds.join(', ')}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          ))}
        </Table>
      </Section>
    </div>
  )
}
