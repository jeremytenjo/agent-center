import { useState } from 'react'
import useSWR from 'swr'
import { ArrowUpRightIcon, ChevronDownIcon } from 'lucide-react'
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
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../../../components/ui/dialog'
import { Skeleton } from '../../../../../components/ui/skeleton'
import {
  generationFormats,
  opportunityStatus,
  type GenerationFact,
  type GenerationFactSource,
} from '../../../../../schemas/contentGeneration.schema'
import type { Opportunity } from '../../../core/content/discoverContentOpportunities/opportunityStore/opportunityStore'
import { StudioError, StudioMarkdown, StudioSelect } from '../StudioControls'
import { generationApi } from '../studioApi'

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

function ConversationSource(props: {
  projectId: string
  conversation: NonNullable<Opportunity['conversation']>
}) {
  const [open, setOpen] = useState(false)
  const { conversation } = props
  const brief = useSWR<{ markdown: string }>(
    open
      ? [
          'studio-conversation-source',
          props.projectId,
          conversation.featureId,
          conversation.id,
        ]
      : null,
    () =>
      generationApi({
        body: {
          operation: 'conversation.brief',
          projectId: props.projectId,
          conversationId: conversation.id,
          featureId: conversation.featureId,
        },
      }),
  )
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size='xs' variant='link' className='self-start px-0'>
          View source conversation
          <ArrowUpRightIcon data-icon='inline-end' />
        </Button>
      </DialogTrigger>
      <DialogContent className='grid max-h-[85vh] grid-rows-[auto_minmax(0,1fr)] sm:max-w-3xl'>
        <DialogHeader>
          <DialogTitle>Source conversation</DialogTitle>
          <DialogDescription>
            Preserved messages from this project’s development activity.
          </DialogDescription>
        </DialogHeader>
        <div className='min-h-0 overflow-auto text-sm'>
          <StudioError error={brief.error} />
          {brief.isLoading && (
            <div
              className='flex flex-col gap-2.5 py-1'
              aria-label='Loading source conversation'
            >
              <Skeleton className='h-5 w-48' />
              <Skeleton className='h-3.5 w-full' />
              <Skeleton className='h-3.5 w-11/12' />
              <Skeleton className='h-3.5 w-4/5' />
              <Skeleton className='mt-2 h-5 w-40' />
              <Skeleton className='h-3.5 w-full' />
              <Skeleton className='h-3.5 w-3/4' />
            </div>
          )}
          {brief.data && <StudioMarkdown body={brief.data.markdown} />}
        </div>
      </DialogContent>
    </Dialog>
  )
}

function EvidenceFact(props: {
  fact: GenerationFact
  source?: GenerationFactSource
  onOpenSource?: (path: string) => void
  preview?: boolean
}) {
  const { fact, source } = props
  const [heading, ...lines] = fact.text.split('\n')
  const revision = fact.kind === 'revision' ? fact.id.slice(4) : undefined
  return (
    <div className='flex min-w-0 flex-col gap-1.5'>
      <p
        className={
          props.preview
            ? 'line-clamp-3 wrap-anywhere'
            : 'whitespace-pre-wrap wrap-anywhere'
        }
      >
        {revision && lines.length ? lines.join('\n') : fact.text}
      </p>
      <p className='text-xs text-muted-foreground'>
        {[
          revision
            ? 'Commit ' + revision.slice(0, 12)
            : fact.provenance.replaceAll('-', ' '),
          fact.completeness && fact.completeness !== fact.provenance
            ? fact.completeness.replaceAll('_', ' ')
            : undefined,
        ]
          .filter(Boolean)
          .join(' · ')}
      </p>
      {revision && !props.preview && (
        <code className='text-xs wrap-anywhere'>{heading}</code>
      )}
      {source?.record && (
        <Dialog>
          <DialogTrigger asChild>
            <Button size='xs' variant='link' className='self-start px-0'>
              {revision ? 'View source revision' : 'View source milestone'}
              <ArrowUpRightIcon data-icon='inline-end' />
            </Button>
          </DialogTrigger>
          <DialogContent className='grid max-h-[85vh] grid-rows-[auto_minmax(0,1fr)]'>
            <DialogHeader>
              <DialogTitle>{source.record.title}</DialogTitle>
              <DialogDescription>
                {source.record.occurredAt
                  ? new Date(source.record.occurredAt).toLocaleString()
                  : 'Recorded project evidence'}
              </DialogDescription>
            </DialogHeader>
            <p className='min-h-0 overflow-auto whitespace-pre-wrap wrap-anywhere text-sm'>
              {source.record.body}
            </p>
          </DialogContent>
        </Dialog>
      )}
      {[...new Set(source?.references ?? [])].map((reference) => {
        const path = reference.split('#')[0]
        const local =
          props.onOpenSource &&
          /^(?![./]*\/)(?!.*(?:^|\/)\.\.(?:\/|$))[\w.-][\w./-]+\.(?:json|md|tsx?)$/.test(
            path,
          )
        return /^https?:\/\/[^\s]+$/i.test(reference) ? (
          <a
            key={reference}
            className='inline-flex items-center gap-1 text-xs wrap-anywhere underline underline-offset-4'
            href={reference}
            target='_blank'
            rel='noreferrer'
          >
            Open source <ArrowUpRightIcon className='size-3 shrink-0' />
          </a>
        ) : local ? (
          <Button
            key={reference}
            size='xs'
            variant='link'
            className='h-auto self-start px-0 whitespace-normal'
            onClick={() => props.onOpenSource?.(path)}
          >
            Open {path.split('/').at(-1)} <ArrowUpRightIcon data-icon='inline-end' />
          </Button>
        ) : (
          <code key={reference} className='text-xs wrap-anywhere text-muted-foreground'>
            {reference}
          </code>
        )
      })}
    </div>
  )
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
  const [expanded, setExpanded] = useState(false)
  const report = useSWR<{
    facts: GenerationFact[]
    limitations: string[]
    factSources?: GenerationFactSource[]
  }>(['opportunity-evidence', item.projectId, item.id, item.fingerprint], () =>
    generationApi({
      body: { operation: 'opportunity.evidence', projectId: item.projectId, id: item.id },
    }),
  )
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
  const facts = report.data?.facts ?? []
  const lead =
    facts.find((fact) => fact.id === brief?.evidenceId) ??
    facts.find((fact) => fact.kind === 'revision') ??
    facts[0]
  const verification =
    brief?.verification === 'recorded' ||
    (!brief && item.reasons.includes('Recorded implementation verification'))
  const merge =
    brief?.merge === 'approved' ||
    (!brief && item.reasons.includes('Recorded merge linked to an explicit approval'))
  const caution = [
    ...new Set([
      ...item.limitations.filter(
        (message) => message !== 'No approved merge is linked to this opportunity.',
      ),
      ...(report.data?.limitations ?? []),
    ]),
  ]
  const renderFact = (fact: GenerationFact, preview = false) => (
    <EvidenceFact
      key={fact.id}
      fact={fact}
      preview={preview}
      source={report.data?.factSources?.find((source) => source.id === fact.id)}
      onOpenSource={props.onOpenSource}
    />
  )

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
        <section className='flex flex-col gap-2' aria-label='Supporting evidence'>
          <h3 className='text-sm font-medium'>Supporting evidence</h3>
          <StudioError error={report.error} />
          {report.isLoading && (
            <div
              className='flex flex-col gap-2'
              aria-label='Loading opportunity evidence'
            >
              <div className='flex flex-col gap-1.5 border-s-2 border-border ps-3'>
                <Skeleton className='h-4 w-full' />
                <Skeleton className='h-4 w-4/5' />
                <Skeleton className='h-3 w-36' />
              </div>
              <Skeleton className='h-7 w-44 rounded-md' />
            </div>
          )}
          {lead && !expanded && (
            <div className='border-s-2 border-border ps-3'>{renderFact(lead, true)}</div>
          )}
          {item.conversation && (
            <ConversationSource
              projectId={item.projectId}
              conversation={item.conversation}
            />
          )}
          {report.data && !lead && (
            <p className='text-sm text-muted-foreground'>
              No supporting evidence is available for this item.
            </p>
          )}
          {report.data && (facts.length > 0 || caution.length > 0) && (
            <Collapsible open={expanded} onOpenChange={setExpanded}>
              <CollapsibleTrigger asChild>
                <Button size='xs' variant='outline'>
                  {expanded
                    ? 'Hide evidence and limitations'
                    : 'View evidence and limitations'}
                  <ChevronDownIcon data-icon='inline-end' />
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className='flex flex-col gap-3 pt-3'>
                {facts.map((fact) => (
                  <div key={fact.id} className='border-b pb-3'>
                    {renderFact(fact)}
                  </div>
                ))}
                {caution.length > 0 && (
                  <ul className='list-disc ps-4 text-sm text-muted-foreground'>
                    {caution.map((message) => (
                      <li key={message}>{message}</li>
                    ))}
                  </ul>
                )}
              </CollapsibleContent>
            </Collapsible>
          )}
        </section>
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
