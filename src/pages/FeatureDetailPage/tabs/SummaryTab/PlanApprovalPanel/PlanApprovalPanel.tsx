import { cn } from 'cn'
import { CheckIcon, ChevronDownIcon } from 'lucide-react'
import { Section } from '../../../../../components/ui/Ui'
import { Alert, AlertDescription, AlertTitle } from '../../../../../components/ui/alert'
import { Button } from '../../../../../components/ui/button'
import { Checkbox } from '../../../../../components/ui/checkbox'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../components/ui/collapsible'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '../../../../../components/ui/field'
import { Input } from '../../../../../components/ui/input'
import { Skeleton } from '../../../../../components/ui/skeleton'
import { approvalLabel } from '../utils/summaryDetails/summaryDetails'
import type { SummaryReview } from '../useSummaryReview/useSummaryReview'

/** The plan details section that records the human plan approval. */
export function PlanApprovalPanel(props: { review: SummaryReview }) {
  const {
    detail,
    openPlanDiff,
    feature,
    approvalOpen,
    setApprovalOpen,
    approvalReady,
    diffLoading,
    canApprove,
    submitApproval,
    submitting,
    diffSummary,
    approvalError,
    acknowledged,
    acknowledge,
    effectiveReviewer,
    setReviewer,
    note,
    setNote,
  } = props.review
  return (
    <Collapsible
      open={approvalOpen}
      onOpenChange={setApprovalOpen}
      id='human-approval'
      className='scroll-mt-24'
    >
      <CollapsibleTrigger asChild>
        <Button
          variant='ghost'
          className='group h-auto min-h-12 w-full justify-between gap-3 py-3 text-left whitespace-normal'
        >
          <span>Approval</span>
          <span className='flex min-w-0 max-w-[60%] items-center gap-3'>
            <span className='text-right text-xs font-normal text-pretty text-muted-foreground'>
              {detail.summary.approval.approved
                ? `Approved · ${detail.summary.approval.approvedBy} · ${detail.summary.approval.approvedAt ? new Date(detail.summary.approval.approvedAt).toLocaleDateString() : 'date unavailable'}`
                : approvalLabel(detail)}
            </span>
            <ChevronDownIcon className='shrink-0 transition-transform group-data-[state=open]:rotate-180' />
          </span>
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className='mb-4 mt-2'>
        <Section
          title='Human approval'
          className={cn('gap-0', approvalReady && 'ring-primary/20')}
          action={
            !detail.summary.approval.approved ? (
              <div className='flex flex-wrap items-center gap-2'>
                {detail.summary.approval.stale ? (
                  <Button
                    variant='outline'
                    disabled={diffLoading}
                    onClick={() => void openPlanDiff(true)}
                  >
                    Review changes
                  </Button>
                ) : null}
                <Button
                  variant='success'
                  disabled={!canApprove}
                  onClick={() => void submitApproval()}
                >
                  <CheckIcon data-icon='inline-start' />
                  {submitting ? 'Recording approval…' : 'Approve plan and rubrics'}
                </Button>
              </div>
            ) : null
          }
        >
          {detail.summary.approval.approved ? (
            <div className='flex flex-col gap-3'>
              <p className='text-sm'>
                Approved by <strong>{detail.summary.approval.approvedBy}</strong> on{' '}
                {detail.summary.approval.approvedAt
                  ? new Date(detail.summary.approval.approvedAt).toLocaleString()
                  : 'unknown date'}{' '}
                for plan{' '}
                <span className='font-mono'>
                  {detail.summary.approval.approvedPlanVersion}
                </span>
                .
              </p>
              <p className='text-xs text-muted-foreground'>
                The planning agent proposed this plan. Approval means a human reviewed the
                problem, users, outcome, critical assumptions, acceptance criteria,
                rubrics, evaluation methods, and decisions.
              </p>
              <Collapsible>
                <CollapsibleTrigger asChild>
                  <Button variant='outline' size='sm' className='w-fit'>
                    Approval history ({detail.approvalHistory.length})
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent className='mb-4 mt-2'>
                  <ul className='flex flex-col gap-2'>
                    {detail.approvalHistory.map((approval, index) => (
                      <li
                        key={`${approval.planVersion}-${approval.approvedAt}-${index}`}
                        className='rounded-lg border border-border bg-muted/20 px-3 py-2'
                      >
                        <div className='text-sm font-medium'>
                          {approval.approvedBy} · {approval.planVersion}
                        </div>
                        <div className='text-xs text-muted-foreground'>
                          {new Date(approval.approvedAt).toLocaleString()}
                          {approval.note ? ` — ${approval.note}` : ''}
                        </div>
                        <div className='mt-1 text-xs text-muted-foreground'>
                          Acknowledged:{' '}
                          {approval.acknowledgedAssumptionIds.join(', ') || 'none'}
                        </div>
                      </li>
                    ))}
                  </ul>
                </CollapsibleContent>
              </Collapsible>
            </div>
          ) : (
            <div className='flex flex-col gap-4'>
              {detail.summary.approval.stale ? (
                <Alert variant='destructive'>
                  <AlertTitle>Approval is stale</AlertTitle>
                  <AlertDescription>
                    Changed since approval:{' '}
                    <strong>{detail.summary.approval.changedSections.join(', ')}</strong>.
                    Review the exact diff before approving.
                    {diffLoading ? (
                      <div
                        role='status'
                        aria-label='Loading change summary'
                        className='mt-2'
                      >
                        <Skeleton aria-hidden='true' className='h-3 w-40' />
                      </div>
                    ) : diffSummary ? (
                      <span className='mt-2 block text-xs'>
                        {diffSummary.files.length} file
                        {diffSummary.files.length === 1 ? '' : 's'} changed · +
                        {diffSummary.additions} / −{diffSummary.deletions}
                        <span className='mt-1 flex flex-col gap-0.5 font-mono text-[11px]'>
                          {diffSummary.files.slice(0, 8).map((file) => (
                            <span key={file}>
                              {file.replace(`features/${feature.id}/`, '')}
                            </span>
                          ))}
                          {diffSummary.files.length > 8 ? (
                            <span>+{diffSummary.files.length - 8} more files</span>
                          ) : null}
                        </span>
                      </span>
                    ) : null}
                  </AlertDescription>
                </Alert>
              ) : null}
              <p className='text-sm text-muted-foreground'>
                By approving, you confirm that you reviewed the problem, users, outcome,
                criteria, rubrics, evaluations, and decisions. Agents must not
                self-approve success criteria.
              </p>
              {approvalError ? (
                <Alert variant='destructive'>
                  <AlertTitle>Approval failed</AlertTitle>
                  <AlertDescription>{approvalError}</AlertDescription>
                </Alert>
              ) : null}
              {detail.validation.criticalUnvalidatedAssumptionIds.length > 0 ? (
                <FieldSet>
                  <FieldLegend variant='label'>
                    Acknowledge critical unvalidated assumptions
                  </FieldLegend>
                  <FieldGroup className='gap-3'>
                    {detail.validation.criticalUnvalidatedAssumptionIds.map((id) => {
                      const assumption = feature.discovery.assumptions.find(
                        (candidate) => candidate.id === id,
                      )
                      return (
                        <Field key={id} orientation='horizontal'>
                          <Checkbox
                            id={`acknowledge-${id}`}
                            checked={acknowledged.includes(id)}
                            onCheckedChange={() => acknowledge(id)}
                          />
                          <FieldLabel htmlFor={`acknowledge-${id}`}>
                            <span className='font-mono'>{id}</span> —{' '}
                            {assumption?.description ?? 'Critical assumption'}{' '}
                            <em className='text-muted-foreground'>(unvalidated)</em>
                          </FieldLabel>
                        </Field>
                      )
                    })}
                  </FieldGroup>
                </FieldSet>
              ) : null}

              <FieldGroup className='grid gap-3 md:grid-cols-2'>
                <Field>
                  <FieldLabel htmlFor='approval-reviewer'>Human reviewer</FieldLabel>
                  <Input
                    id='approval-reviewer'
                    value={effectiveReviewer}
                    onChange={(event) => setReviewer(event.target.value)}
                    placeholder='Your name'
                  />
                  <FieldDescription>
                    Required to record a human approval.
                  </FieldDescription>
                </Field>
                <Field>
                  <FieldLabel htmlFor='approval-note'>
                    Approval note (optional)
                  </FieldLabel>
                  <Input
                    id='approval-note'
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    placeholder='What did you review?'
                  />
                </Field>
              </FieldGroup>

              <p className='text-xs text-muted-foreground'>
                This records plan-version approval and approves the current rubric
                versions.
              </p>
            </div>
          )}
        </Section>
      </CollapsibleContent>
    </Collapsible>
  )
}
