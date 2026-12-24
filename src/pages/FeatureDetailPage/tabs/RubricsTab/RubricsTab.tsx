import { CheckIcon, ClipboardCheckIcon } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'

import type { FeatureDetailView } from '../../../../core/presentation/buildFeatureViews/buildFeatureViews'
import { apiPost } from '../../../../utils/api/api/api'
import { useReviewerIdentity } from '../../../../utils/features/useReviewerIdentity/useReviewerIdentity'
import { Badge, EmptyState, Section } from '../../../../components/ui/Ui'
import { Alert, AlertDescription, AlertTitle } from '../../../../components/ui/alert'
import { Button } from '../../../../components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../components/ui/collapsible'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '../../../../components/ui/field'
import { Input } from '../../../../components/ui/input'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../components/ui/table'

type ResolvedRubric = FeatureDetailView['rubrics'][number]

async function approveRubric(props: {
  featureId: string
  rubricId: string
  approvedBy: string
  note: string
}): Promise<void> {
  await apiPost({
    path: `/api/features/${encodeURIComponent(props.featureId)}/rubrics/${props.rubricId}/approve`,
    body: {
      confirmHuman: true,
      approvedBy: props.approvedBy,
      note: props.note || undefined,
    },
  })
}

function RubricCriteriaTable(props: { criteria: ResolvedRubric['criteria'] }) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Criterion</TableHead>
          <TableHead>Expectation</TableHead>
          <TableHead>Weight</TableHead>
          <TableHead>Critical</TableHead>
          <TableHead>Evidence required</TableHead>
          <TableHead>Evaluations</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {props.criteria.map((criterion) => (
          <TableRow key={criterion.id}>
            <TableCell className='font-mono text-xs'>
              {criterion.id}
              <div className='mt-1 text-xs text-muted-foreground'>
                {criterion.requirementIds.join(', ')}
              </div>
            </TableCell>
            <TableCell className='whitespace-normal'>
              <div className='text-sm font-medium'>{criterion.description}</div>
              <div className='text-xs text-muted-foreground'>{criterion.expectation}</div>
            </TableCell>
            <TableCell>{criterion.weight}</TableCell>
            <TableCell>
              {criterion.critical ? (
                <Badge tone='bad'>critical</Badge>
              ) : (
                <Badge tone='neutral'>standard</Badge>
              )}
            </TableCell>
            <TableCell className='whitespace-normal text-xs'>
              {criterion.evidenceRequired.join(', ') || '—'}
            </TableCell>
            <TableCell className='font-mono text-xs'>
              {criterion.evaluationIds.join(', ') || '—'}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function RubricApprovalHistory(props: { history: ResolvedRubric['approvalHistory'] }) {
  return (
    <Collapsible className='mt-4'>
      <CollapsibleTrigger asChild>
        <Button variant='ghost' size='sm' className='w-fit'>
          Version history ({props.history.length})
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className='mt-2'>
        {props.history.length === 0 ? (
          <p className='text-xs text-muted-foreground'>No approvals recorded.</p>
        ) : (
          <ul className='flex flex-col gap-2'>
            {props.history.map((approval, index) => (
              <li
                key={`${approval.rubricVersion}-${approval.approvedAt}-${index}`}
                className='rounded-lg border border-border bg-muted/20 px-3 py-2'
              >
                <div className='text-sm font-medium'>
                  v{approval.rubricVersion} · {approval.approvedBy}
                </div>
                <div className='text-xs text-muted-foreground'>
                  {new Date(approval.approvedAt).toLocaleString()} · plan{' '}
                  {approval.planVersion}
                </div>
                <div className='mt-1 font-mono text-xs text-muted-foreground'>
                  {approval.contentHash}
                </div>
              </li>
            ))}
          </ul>
        )}
      </CollapsibleContent>
    </Collapsible>
  )
}

/** One rubric: its approval state, criteria and version history. */
function RubricSection(props: {
  resolved: ResolvedRubric
  canApprove: boolean
  approving: boolean
  onApprove: () => void
}) {
  const { resolved } = props
  return (
    <Section
      title={`${resolved.rubric.id} v${resolved.rubric.version} · ${resolved.rubric.title}`}
      action={
        <div className='flex flex-wrap items-center gap-2'>
          <Badge tone={resolved.approved ? 'good' : resolved.stale ? 'bad' : 'warn'}>
            {resolved.approved
              ? 'human approved'
              : resolved.stale
                ? 'approval stale'
                : 'approval pending'}
          </Badge>
          {resolved.criticalCriteria.length > 0 ? (
            <Badge tone='bad'>{resolved.criticalCriteria.length} critical</Badge>
          ) : null}
          {resolved.approved ? (
            <Button size='sm' variant='outline' disabled>
              Approved
            </Button>
          ) : (
            <Button
              size='sm'
              variant='success'
              disabled={!props.canApprove || props.approving}
              onClick={props.onApprove}
            >
              <CheckIcon data-icon='inline-start' />
              {props.approving ? 'Approving…' : 'Approve rubric'}
            </Button>
          )}
        </div>
      }
    >
      {resolved.rubric.description ? (
        <p className='mb-3 text-sm text-muted-foreground'>
          {resolved.rubric.description}
        </p>
      ) : null}
      <RubricCriteriaTable criteria={resolved.criteria} />
      <div className='mt-4 text-xs text-muted-foreground'>
        <div>
          Approved by {resolved.approval?.approvedBy ?? '—'} on{' '}
          {resolved.approval?.approvedAt
            ? new Date(resolved.approval.approvedAt).toLocaleString()
            : '—'}
        </div>
        <div className='mt-1'>
          Content hash <span className='font-mono'>{resolved.contentHash}</span>
        </div>
      </div>
      <RubricApprovalHistory history={resolved.approvalHistory} />
    </Section>
  )
}

export function RubricsTab(props: {
  detail: FeatureDetailView
  onRefresh: () => void
  onNext: () => void
}) {
  const { reviewer: defaultReviewer } = useReviewerIdentity()
  const [reviewer, setReviewer] = useState('')
  const effectiveReviewer = reviewer || defaultReviewer
  const [note, setNote] = useState('')
  const [busyRubric, setBusyRubric] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const approve = async (rubricId: string): Promise<void> => {
    setBusyRubric(rubricId)
    setError(null)
    try {
      await approveRubric({
        featureId: props.detail.feature.id,
        rubricId: rubricId,
        approvedBy: effectiveReviewer,
        note,
      })
      props.onRefresh()
      if (props.detail.rubrics.filter((rubric) => !rubric.approved).length === 1)
        props.onNext()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusyRubric(null)
    }
  }

  const approveAll = useCallback(async (): Promise<void> => {
    if (!effectiveReviewer.trim()) {
      setError('A human reviewer is required to approve rubrics.')
      return
    }
    const pending = props.detail.rubrics.filter((rubric) => !rubric.approved)
    if (pending.length === 0) return
    setBusyRubric('all')
    setError(null)
    try {
      for (const rubric of pending) {
        await approveRubric({
          featureId: props.detail.feature.id,
          rubricId: rubric.rubric.id,
          approvedBy: effectiveReviewer,
          note,
        })
      }
      props.onRefresh()
      props.onNext()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusyRubric(null)
    }
  }, [effectiveReviewer, note, props])

  useEffect(() => {
    const handler = (): void => {
      void approveAll()
    }
    window.addEventListener('ac:approve-all-rubrics', handler)
    return () => window.removeEventListener('ac:approve-all-rubrics', handler)
  }, [approveAll])

  return (
    <div className='flex flex-col gap-4'>
      <Section title='Human rubric approval'>
        <FieldGroup className='grid gap-3 md:grid-cols-2'>
          <Field>
            <FieldLabel htmlFor='rubric-reviewer'>Human reviewer</FieldLabel>
            <Input
              id='rubric-reviewer'
              value={effectiveReviewer}
              onChange={(event) => setReviewer(event.target.value)}
              placeholder='Your name'
            />
            <FieldDescription>Required to approve a rubric version.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor='rubric-note'>Approval note (optional)</FieldLabel>
            <Input
              id='rubric-note'
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder='What did you review?'
            />
          </Field>
        </FieldGroup>
        <p className='mt-3 text-xs text-muted-foreground'>
          Rubric approval is a human gate. Changing approved criteria requires a new
          rubric version and approval. Agents may propose criteria but cannot approve
          them.
        </p>
        {error ? (
          <Alert variant='destructive' className='mt-3'>
            <AlertTitle>Rubric approval failed</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </Section>

      {props.detail.rubrics.map((resolved) => (
        <RubricSection
          key={resolved.rubric.id}
          resolved={resolved}
          canApprove={Boolean(effectiveReviewer.trim())}
          approving={busyRubric === resolved.rubric.id}
          onApprove={() => void approve(resolved.rubric.id)}
        />
      ))}
      {props.detail.rubrics.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheckIcon />}
          title='No rubrics'
          body='Rubrics defined in the feature plan appear here for review and approval.'
        />
      ) : null}
    </div>
  )
}
