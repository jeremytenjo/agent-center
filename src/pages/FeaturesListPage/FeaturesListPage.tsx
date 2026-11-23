import { useEffect, useMemo, useState } from 'react'
import { GitBranchIcon, PlusIcon } from 'lucide-react'
import useSWR from 'swr'

import type { FeatureSummaryView } from '../../core/presentation/buildFeatureViews/buildFeatureViews'
import { apiGet } from '../../utils/api'
import {
  readFeatureListFilters,
  writeFeatureListFilters,
} from '../../lib/agentFeatureUrl'
import { sortFeaturesByStatus } from '../../lib/featureSort'
import {
  EmptyState,
  ErrorState,
  StatusBadge,
  formatStatusLabel,
} from '../../components/ui/Ui'
import { Breadcrumbs } from '../../components/Breadcrumbs/Breadcrumbs'
import { Alert, AlertDescription, AlertTitle } from '../../components/ui/alert'
import { Button } from '../../components/ui/button'
import { Card, CardContent } from '../../components/ui/card'
import { Input } from '../../components/ui/input'
import { Skeleton } from '../../components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../components/ui/table'

type FeaturesResponse = {
  features: FeatureSummaryView[]
  invalid: {
    featureId: string
    diagnostics: { code: string; message: string; file: string }[]
  }[]
  diagnostics: { code: string; message: string; file: string }[]
}

export function FeaturesListPage(props: {
  onOpenFeature: (featureId: string, status: FeatureSummaryView['status']) => void
  onCreateFeature: () => void
  refreshKey?: number
  /** Render inside the project page without its standalone page chrome. */
  embedded?: boolean
}) {
  const initialFilters = readFeatureListFilters()
  const [search, setSearch] = useState(initialFilters.search)
  const [status, setStatus] = useState(initialFilters.status)
  // Archived features leave the default list; selecting the archived filter asks for them.
  const includeArchived = status === 'archived'
  const { data, error, isLoading, mutate } = useSWR<FeaturesResponse>(
    ['/api/features', props.refreshKey, includeArchived],
    ([, , archived]) =>
      apiGet<FeaturesResponse>({
        path: archived === true ? '/api/features?includeArchived=true' : '/api/features',
      }),
    { refreshInterval: 5000, revalidateOnFocus: true, keepPreviousData: true },
  )
  const errorMessage = error
    ? error instanceof Error
      ? error.message
      : String(error)
    : null

  const features = useMemo(() => data?.features ?? [], [data])
  useEffect(() => {
    writeFeatureListFilters({
      filters: { search, status, approval: 'all' },
      replace: true,
    })
  }, [search, status])

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    return sortFeaturesByStatus(
      features.filter((feature) => {
        const matchesQuery =
          query.length === 0 ||
          [feature.id, feature.title, feature.description, ...feature.tags]
            .join(' ')
            .toLowerCase()
            .includes(query)
        const matchesStatus = status === 'all' || feature.status === status
        return matchesQuery && matchesStatus
      }),
    )
  }, [features, search, status])

  if (isLoading && !data)
    return (
      <div className='flex flex-col gap-8' role='status' aria-label='Loading features'>
        <div className='flex flex-col gap-3' aria-hidden='true'>
          <Skeleton className='h-3 w-40' />
          <Skeleton className='h-10 w-36' />
          <Skeleton className='h-4 w-full max-w-lg' />
        </div>
        <Card size='sm' aria-hidden='true'>
          <CardContent className='flex flex-wrap gap-4'>
            <Skeleton className='h-9 min-w-40 flex-1' />
            <Skeleton className='h-9 w-40' />
            <Skeleton className='h-9 w-40' />
          </CardContent>
        </Card>
        <div
          className='overflow-hidden rounded-xl border border-border bg-card'
          aria-hidden='true'
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className='w-[320px]'>
                  <Skeleton className='h-4 w-16' />
                </TableHead>
                <TableHead>
                  <Skeleton className='h-4 w-24' />
                </TableHead>
                <TableHead className='w-[240px]'>
                  <Skeleton className='h-4 w-16' />
                </TableHead>
                <TableHead className='w-[120px]'>
                  <Skeleton className='h-4 w-14' />
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {[0, 1, 2, 3, 4, 5].map((row) => (
                <TableRow key={row}>
                  <TableCell>
                    <Skeleton className='h-4 w-3/4' />
                  </TableCell>
                  <TableCell>
                    <Skeleton className='h-4 w-4/5' />
                  </TableCell>
                  <TableCell>
                    <Skeleton className='h-5 w-36' />
                  </TableCell>
                  <TableCell>
                    <Skeleton className='h-5 w-16 rounded-full' />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    )
  if (errorMessage && !data)
    return <ErrorState message={errorMessage} onRetry={() => void mutate()} />

  return (
    <div className='flex flex-col gap-8'>
      <header className='flex flex-col justify-between gap-4 sm:flex-row sm:items-start'>
        <div>
          {props.embedded ? null : (
            <Breadcrumbs
              items={[
                { label: 'Agent Center', href: '#/' },
                { label: 'Feature Manager' },
              ]}
            />
          )}
          <h1 className='text-3xl font-medium tracking-tight text-balance sm:text-4xl'>
            Features
          </h1>
          <p className='mt-3 max-w-3xl text-sm text-pretty text-muted-foreground'>
            Plan, implement, and verify the work that turns user needs into shipped
            software.
          </p>
        </div>
        {props.embedded ? null : (
          <Button className='shrink-0 gap-1.5' onClick={props.onCreateFeature}>
            <PlusIcon aria-hidden='true' />
            Create feature
          </Button>
        )}
      </header>

      {(data?.invalid.length ?? 0) > 0 ? (
        <Alert variant='destructive'>
          <AlertTitle>Invalid feature definitions</AlertTitle>
          <AlertDescription>
            <div className='flex flex-col gap-2'>
              {data?.invalid.map((feature) => (
                <div key={feature.featureId}>
                  <span className='font-mono text-xs'>{feature.featureId}</span>
                  {': '}
                  {feature.diagnostics.map((diagnostic) => diagnostic.message).join('; ')}
                </div>
              ))}
            </div>
          </AlertDescription>
        </Alert>
      ) : null}

      <Card size='sm'>
        <CardContent className='flex flex-col gap-4 xl:flex-row xl:items-center'>
          <div className='flex flex-1 flex-col gap-2 sm:flex-row'>
            <Input
              type='search'
              value={search}
              placeholder='Search features'
              onChange={(event) => setSearch(event.target.value)}
              aria-label='Search features'
              className='min-w-0 flex-1'
            />
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger
                className='w-full md:w-[180px]'
                aria-label='Filter by lifecycle status'
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  <SelectItem value='all'>All statuses</SelectItem>
                  {[
                    'draft',
                    'ready',
                    'in_progress',
                    'review',
                    'verified',
                    'completed',
                    'archived',
                  ].map((value) => (
                    <SelectItem key={value} value={value}>
                      {formatStatusLabel(value)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {features.length === 0 ? (
        <EmptyState
          title='No features discovered'
          body='Start with a name and a short brief. The planning agent writes the draft plan and asks only the questions that change it.'
          action={
            <Button className='gap-1.5' onClick={props.onCreateFeature}>
              <PlusIcon aria-hidden='true' />
              Create feature
            </Button>
          }
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          title='No matching features'
          body='Adjust the search or filters.'
          action={
            <Button
              variant='outline'
              onClick={() => {
                setSearch('')
                setStatus('all')
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <div className='overflow-hidden rounded-xl border border-border bg-card shadow-sm'>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className='w-[320px]'>Feature</TableHead>
                <TableHead>Description</TableHead>
                <TableHead className='w-[240px]'>Branch</TableHead>
                <TableHead className='w-[120px]'>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((feature) => (
                <TableRow
                  key={feature.id}
                  tabIndex={0}
                  aria-label={`Open ${feature.title}`}
                  onClick={() => props.onOpenFeature(feature.id, feature.status)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      props.onOpenFeature(feature.id, feature.status)
                    }
                  }}
                  className='cursor-pointer transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none'
                >
                  <TableCell className='whitespace-normal font-normal'>
                    {feature.title}
                  </TableCell>
                  <TableCell className='whitespace-normal text-sm text-muted-foreground'>
                    {feature.description}
                  </TableCell>
                  <TableCell className='whitespace-normal'>
                    {feature.branches.length > 0 ? (
                      <div className='flex max-w-[240px] flex-wrap gap-1'>
                        {feature.branches.map((branch) => (
                          <span
                            key={branch}
                            className='inline-flex max-w-full min-w-0 items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground'
                            title={branch}
                          >
                            <GitBranchIcon className='size-3 shrink-0' />
                            <span className='truncate'>{branch}</span>
                          </span>
                        ))}
                      </div>
                    ) : (
                      <span className='text-xs text-muted-foreground'>—</span>
                    )}
                  </TableCell>
                  <TableCell>
                    <StatusBadge status={feature.status} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}
