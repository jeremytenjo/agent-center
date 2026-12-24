import { useState } from 'react'
import useSWR from 'swr'
import { ArrowUpRightIcon, ChevronDownIcon } from 'lucide-react'

import { Button } from '../../../../../../components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../../components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../../../../../components/ui/dialog'
import { Skeleton } from '../../../../../../components/ui/skeleton'
import {
  type GenerationFact,
  type GenerationFactSource,
} from '../../../../../../schemas/contentGeneration.schema'
import type { Opportunity } from '../../../../core/content/discoverContentOpportunities/opportunityStore/opportunityStore'
import { StudioError, StudioMarkdown } from '../../StudioControls'
import { generationApi } from '../../studioApi'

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

/**
 * The evidence behind an opportunity: the lead fact, its source conversation,
 * and every fact and limitation on request.
 */
export function OpportunityEvidence(props: {
  item: Opportunity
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
  const facts = report.data?.facts ?? []
  const lead =
    facts.find((fact) => fact.id === brief?.evidenceId) ??
    facts.find((fact) => fact.kind === 'revision') ??
    facts[0]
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
    <section className='flex flex-col gap-2' aria-label='Supporting evidence'>
      <h3 className='text-sm font-medium'>Supporting evidence</h3>
      <StudioError error={report.error} />
      {report.isLoading && (
        <div className='flex flex-col gap-2' aria-label='Loading opportunity evidence'>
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
        <ConversationSource projectId={item.projectId} conversation={item.conversation} />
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
  )
}
