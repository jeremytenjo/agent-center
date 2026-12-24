import useSWR from 'swr'

import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../../../../../components/ui/card'
import {
  generationFormats,
  opportunityStatus,
} from '../../../../../schemas/contentGeneration.schema'
import type { Opportunity } from '../../../core/content/discoverContentOpportunities/opportunityStore/opportunityStore'
import { StudioError, StudioSelect } from '../StudioControls'
import { generationApi } from '../studioApi'
import { OpportunityEvidence } from './OpportunityEvidence/OpportunityEvidence'

export type OpenStudioEntry = (entry: {
  projectId: string
  id: string
  category: 'posts'
}) => void

export function opportunityTitle(props: { item: Opportunity }) {
  const title = props.item.brief?.title ?? props.item.title
  return title === props.item.featureId
    ? title.charAt(0).toUpperCase() + title.slice(1).replace(/[-_]+/g, ' ')
    : title
}

export function OpportunityDetail(props: {
  item: Opportunity
  projectName?: string
  busy: boolean
  onChangeStatus: (status: string) => void
  onGenerate?: () => void
  onOpen: OpenStudioEntry
  onOpenSource?: (path: string) => void
}) {
  const { item } = props
  const brief = item.brief
  const related = useSWR<{
    entries: {
      id: string
      title: string
      category: 'posts'
      status: string
    }[]
  }>(['opportunity-related', item.projectId, item.id], () =>
    generationApi({
      body: { operation: 'opportunity.related', projectId: item.projectId, id: item.id },
    }),
  )
  const verification =
    brief?.verification === 'recorded' ||
    (!brief && item.reasons.includes('Recorded implementation verification'))
  const merge =
    brief?.merge === 'approved' ||
    (!brief && item.reasons.includes('Recorded merge linked to an explicit approval'))
  return (
    <Card className='min-w-0'>
      <CardHeader className='gap-2'>
        <div className='flex flex-wrap items-center gap-2 text-xs text-muted-foreground'>
          <Badge variant='outline'>
            {brief?.source ??
              (item.conversation ? 'Conversation' : 'Development activity')}
          </Badge>
          {props.projectName && <span>{props.projectName}</span>}
          {(brief?.topicOnly || (!brief && item.conversation)) && (
            <Badge variant='secondary'>Needs confirmation</Badge>
          )}
        </div>
        <CardTitle
          role='heading'
          aria-level={3}
          className='max-w-prose text-xl text-balance'
        >
          {opportunityTitle({ item })}
        </CardTitle>
        <CardDescription className='max-w-prose text-pretty'>
          {brief?.summary ?? item.angle}
        </CardDescription>
      </CardHeader>
      <CardContent className='flex max-w-[72ch] flex-col gap-4'>
        {brief?.angle && (
          <section className='flex flex-col gap-1'>
            <h3 className='text-sm font-medium'>Story angle</h3>
            <p className='text-pretty text-muted-foreground'>{brief.angle}</p>
          </section>
        )}
        <OpportunityEvidence item={item} onOpenSource={props.onOpenSource} />
        <StudioError error={related.error} />
        {related.data?.entries?.length ? (
          <section className='flex flex-col items-start gap-1'>
            <h3 className='text-sm font-medium'>Related drafts and posts</h3>
            {related.data.entries.map((entry) => (
              <Button
                key={entry.id}
                size='xs'
                variant='link'
                className='h-auto px-0 whitespace-normal'
                onClick={() =>
                  props.onOpen({
                    projectId: item.projectId,
                    id: entry.id,
                    category: entry.category,
                  })
                }
              >
                {entry.title} · {entry.status.replaceAll('-', ' ')}
              </Button>
            ))}
          </section>
        ) : null}
      </CardContent>
      <CardFooter className='flex flex-col items-start gap-3'>
        <div className='flex flex-wrap gap-1.5'>
          <Badge variant={verification ? 'secondary' : 'outline'}>
            {verification ? 'Verification recorded' : 'Verification unconfirmed'}
          </Badge>
          <Badge variant={merge ? 'secondary' : 'outline'}>
            {merge ? 'Approved merge recorded' : 'Approved merge unconfirmed'}
          </Badge>
        </div>
        <p className='text-xs text-muted-foreground'>
          {merge
            ? 'The source confirms a merge. Public release still needs evidence.'
            : 'Confirm release status before describing this work as shipped.'}
        </p>
        <div className='flex w-full flex-wrap items-center gap-2'>
          {props.onGenerate && (
            <Button size='sm' onClick={props.onGenerate}>
              Generate draft
            </Button>
          )}
          <div className='ms-auto w-32'>
            <StudioSelect
              label='Update opportunity status'
              hideLabel
              value={item.status}
              disabled={props.busy}
              options={opportunityStatus.options
                .filter((value) => value !== 'converted' || item.status === value)
                .map((value) => ({
                  value,
                  label: value[0].toUpperCase() + value.slice(1),
                }))}
              onChange={(value) => {
                if (value !== 'converted') props.onChangeStatus(value)
              }}
            />
          </div>
        </div>
        {item.formats.length > 0 && (
          <p className='text-xs text-muted-foreground'>
            Suggested formats ·{' '}
            {item.formats
              .map(
                (value) => generationFormats.find(([id]) => id === value)?.[1] ?? value,
              )
              .join(', ')}
          </p>
        )}
      </CardFooter>
    </Card>
  )
}
