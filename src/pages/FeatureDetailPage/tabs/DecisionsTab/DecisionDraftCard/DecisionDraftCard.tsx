import type { FeatureDetailView } from '../../../../../core/presentation/buildFeatureViews/buildFeatureViews'
import { Badge } from '../../../../../components/ui/Ui'
import { Button } from '../../../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from '../../../../../components/ui/card'
import { DecisionField } from '../DecisionField/DecisionField'

export type DecisionDraft = FeatureDetailView['decisionDrafts'][number]

export type DecisionDraftCardProps = {
  draft: DecisionDraft
  planVersion: string
  reviewer: string
  draftBusy: string | null
  questionsBlocking: boolean
  onDecide: (action: 'accept' | 'reject', approve?: boolean) => void
}

/** One decision draft awaiting a human's accept, accept and approve, or reject. */
export function DecisionDraftCard(props: DecisionDraftCardProps) {
  const draft = props.draft
  const stale = draft.basedOnPlanVersion !== props.planVersion
  const locked = !props.reviewer.trim() || props.draftBusy !== null

  return (
    <Card className='gap-3'>
      <CardHeader>
        <div className='flex flex-col justify-between gap-2 sm:flex-row sm:items-start'>
          <div>
            <p className='mb-1 flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground'>
              <span>{draft.id}</span>
              <Badge tone={draft.author.type === 'agent' ? 'info' : 'neutral'}>
                {draft.author.type === 'agent' ? draft.author.id : 'human draft'}
              </Badge>
              {draft.supersedes ? <span>supersedes {draft.supersedes}</span> : null}
              {stale ? <Badge tone='warn'>based on an older plan</Badge> : null}
            </p>
            <h2
              data-slot='card-title'
              className='font-heading text-lg leading-snug font-medium tracking-tight text-balance'
            >
              {draft.content.title}
            </h2>
            <CardDescription>{draft.content.context}</CardDescription>
          </div>
          <div className='flex flex-wrap gap-2'>
            <Button
              size='sm'
              variant='success'
              disabled={locked || props.questionsBlocking}
              title={
                props.questionsBlocking
                  ? 'Answer or remove all open questions first'
                  : undefined
              }
              onClick={() => props.onDecide('accept', true)}
            >
              {props.draftBusy === `accept:${draft.id}`
                ? 'Saving…'
                : 'Accept and approve'}
            </Button>
            <Button
              size='sm'
              variant='outline'
              disabled={locked}
              onClick={() => props.onDecide('accept', false)}
            >
              Accept only
            </Button>
            <Button
              size='sm'
              variant='ghost'
              disabled={locked}
              onClick={() => props.onDecide('reject')}
            >
              Reject
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className='flex flex-col gap-3'>
        <DecisionField label='Selected approach'>
          <p className='text-sm'>{draft.content.decision}</p>
        </DecisionField>
        <DecisionField label='Rationale'>
          <p className='text-sm text-muted-foreground'>{draft.content.rationale}</p>
        </DecisionField>
        {draft.content.tradeoffs.length > 0 ? (
          <DecisionField label='Trade-offs'>
            <ul className='list-disc pl-5 text-sm text-muted-foreground'>
              {draft.content.tradeoffs.map((tradeoff) => (
                <li key={tradeoff}>{tradeoff}</li>
              ))}
            </ul>
          </DecisionField>
        ) : null}
        <div className='grid gap-2 text-xs text-muted-foreground sm:grid-cols-3'>
          <div>
            Affected requirements:{' '}
            {draft.content.affectedRequirementIds.join(', ') || '—'}
          </div>
          <div>Affected tasks: {draft.content.affectedTaskIds.join(', ') || '—'}</div>
          <div>
            Proposed {new Date(draft.createdAt).toLocaleString()} · base{' '}
            {draft.basedOnPlanVersion}
          </div>
        </div>
        {draft.sources.length > 0 ? (
          <p className='text-xs text-muted-foreground'>
            Sources: {draft.sources.join(', ')}
          </p>
        ) : null}
      </CardContent>
    </Card>
  )
}
