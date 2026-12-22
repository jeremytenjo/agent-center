import { CheckIcon } from 'lucide-react'
import { cn } from 'cn'

import type { FeatureDetailView } from '../../../../../core/presentation/buildFeatureViews/buildFeatureViews'
import { Badge } from '../../../../../components/ui/Ui'
import { Button } from '../../../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
} from '../../../../../components/ui/card'
import { Separator } from '../../../../../components/ui/separator'
import { DecisionField } from '../DecisionField/DecisionField'

type ResolvedDecision = FeatureDetailView['decisions'][number]

export type DecisionCardProps = {
  resolved: ResolvedDecision
  featureId: string
  reviewer: string
  questionsBlocking: boolean
  approving: boolean
  onAskAgent: (message: string) => void
  onApprove: () => void
}

const statusTone = (status: string): 'good' | 'neutral' | 'warn' =>
  status === 'approved' ? 'good' : status === 'superseded' ? 'neutral' : 'warn'

/** One authored decision: the selected approach, its alternatives, and its approval. */
export function DecisionCard(props: DecisionCardProps) {
  const { resolved } = props
  const decision = resolved.decision

  return (
    <Card
      className={cn('gap-4', resolved.effectiveStatus === 'superseded' && 'opacity-70')}
    >
      <CardHeader>
        <div className='flex flex-col justify-between gap-2 sm:flex-row sm:items-start'>
          <div>
            <p className='mb-1 font-mono text-xs text-muted-foreground'>{decision.id}</p>
            <h2
              data-slot='card-title'
              className='font-heading text-xl leading-snug font-medium tracking-tight text-balance'
            >
              {decision.title}
            </h2>
          </div>
          <div className='flex flex-wrap items-center gap-2'>
            <Badge
              tone={statusTone(resolved.effectiveStatus)}
              className='h-7 px-2.5 text-[0.8rem]'
            >
              {resolved.effectiveStatus}
            </Badge>
            {resolved.authoredStatus !== resolved.effectiveStatus ? (
              <Badge tone='neutral' className='h-7 px-2.5 text-[0.8rem]'>
                authored {resolved.authoredStatus}
              </Badge>
            ) : null}
            {resolved.effectiveStatus !== 'superseded' ? (
              <Button
                size='sm'
                variant='ghost'
                onClick={() =>
                  props.onAskAgent(
                    `Decision ${decision.id} (${resolved.effectiveStatus}) in feature ${props.featureId}: ${decision.title}. Review it against the repository and propose a superseding draft only if the approved choice is wrong or incomplete. Do not modify the decision directly and do not approve anything.`,
                  )
                }
              >
                Ask agent
              </Button>
            ) : null}
            {resolved.effectiveStatus === 'proposed' ? (
              <Button
                size='sm'
                variant='success'
                disabled={
                  !props.reviewer.trim() || props.questionsBlocking || props.approving
                }
                title={
                  props.questionsBlocking
                    ? 'Answer or remove all open questions first'
                    : undefined
                }
                onClick={props.onApprove}
              >
                <CheckIcon data-icon='inline-start' />
                {props.approving ? 'Approving…' : 'Approve decision'}
              </Button>
            ) : null}
          </div>
        </div>
        <CardDescription>Context · {decision.context}</CardDescription>
      </CardHeader>
      <CardContent className='flex flex-col gap-4'>
        <div className='grid gap-4 lg:grid-cols-2'>
          <div className='flex flex-col gap-3'>
            <DecisionField label='Selected approach'>
              <p className='text-sm'>{decision.decision}</p>
            </DecisionField>
            <DecisionField label='Rationale'>
              <p className='text-sm text-muted-foreground'>{decision.rationale}</p>
            </DecisionField>
          </div>
          <div className='flex flex-col gap-3'>
            <DecisionField label='Alternatives and trade-offs'>
              <ul className='flex flex-col gap-2'>
                {decision.alternatives.map((alternative) => (
                  <li
                    key={alternative.option}
                    className='rounded-lg border border-border bg-muted/20 px-3 py-2'
                  >
                    <div className='text-sm font-medium'>{alternative.option}</div>
                    <div className='text-xs text-muted-foreground'>
                      {alternative.rationale}
                    </div>
                    {alternative.tradeoffs ? (
                      <div className='mt-1 text-xs text-muted-foreground'>
                        Trade-offs: {alternative.tradeoffs}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </DecisionField>
            <DecisionField label='Trade-offs'>
              <ul className='flex flex-col gap-1 text-sm text-muted-foreground'>
                {decision.tradeoffs.map((tradeoff) => (
                  <li key={tradeoff}>• {tradeoff}</li>
                ))}
              </ul>
            </DecisionField>
          </div>
        </div>

        <Separator />
        <div className='grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4'>
          <DecisionMeta label='Affected requirements' mono>
            {decision.affectedRequirementIds.join(', ') || '—'}
          </DecisionMeta>
          <DecisionMeta label='Affected tasks' mono>
            {decision.affectedTaskIds.join(', ') || '—'}
          </DecisionMeta>
          <DecisionMeta label='Superseded by' mono>
            {decision.supersededBy ?? '—'}
          </DecisionMeta>
          <DecisionMeta label='Approval'>
            {resolved.approval
              ? `${resolved.approval.approvedBy} · ${new Date(resolved.approval.approvedAt).toLocaleString()}`
              : 'Not approved by a human'}
          </DecisionMeta>
        </div>
      </CardContent>
    </Card>
  )
}

function DecisionMeta(props: { label: string; mono?: boolean; children: string }) {
  return (
    <div>
      <div className='text-muted-foreground'>{props.label}</div>
      <div className={props.mono ? 'font-mono' : undefined}>{props.children}</div>
    </div>
  )
}
