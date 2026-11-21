import { useCallback, useEffect, useState } from 'react'
import { cn } from 'cn'
import { CheckIcon, ChevronDownIcon } from 'lucide-react'

import type { FeatureDetailView } from '../../../core/presentation/buildFeatureViews/buildFeatureViews'
import { apiGet, apiPost } from '../../../utils/api'
import { useReviewerIdentity } from '../../../hooks/useReviewerIdentity'
import { Badge, Section } from '../../../components/ui/Ui'
import { Alert, AlertDescription, AlertTitle } from '../../../components/ui/alert'
import { Button } from '../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog'
import { Checkbox } from '../../../components/ui/checkbox'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../components/ui/collapsible'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '../../../components/ui/field'
import { Input } from '../../../components/ui/input'
import { Skeleton } from '../../../components/ui/skeleton'
import { Separator } from '../../../components/ui/separator'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../components/ui/table'

function summarizePlanDiff(diff: string): {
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

function approvalLabel(detail: FeatureDetailView): string {
  if (detail.summary.approval.approved) return 'Human approved'
  if (detail.summary.approval.stale) return 'Approval stale'
  return 'Approval pending'
}

function BulletList(props: { items: string[]; empty?: string }) {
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

export function SummaryTab(props: {
  detail: FeatureDetailView
  onRefresh: () => void
  onOpenTasks: (query?: string) => void
}) {
  const detail = props.detail
  const feature = detail.feature
  const { reviewer: defaultReviewer } = useReviewerIdentity()
  const [reviewer, setReviewer] = useState('')
  const effectiveReviewer = reviewer || defaultReviewer
  const [note, setNote] = useState('')
  const [acknowledged, setAcknowledged] = useState<string[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [approvalError, setApprovalError] = useState<string | null>(null)
  const [approvalOpen, setApprovalOpen] = useState(!detail.summary.approval.approved)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [diffOpen, setDiffOpen] = useState(false)
  const [planDiff, setPlanDiff] = useState<{
    diff: string
    baseCommit: string | null
  } | null>(null)
  const [diffLoading, setDiffLoading] = useState(false)
  const [diffError, setDiffError] = useState<string | null>(null)
  const canApprove =
    !submitting &&
    effectiveReviewer.trim().length > 0 &&
    detail.validation.criticalUnvalidatedAssumptionIds.every((id) =>
      acknowledged.includes(id),
    )

  const openPlanDiff = useCallback(
    async (openDialog = false): Promise<void> => {
      if (openDialog) setDiffOpen(true)
      setDiffLoading(true)
      setDiffError(null)
      setPlanDiff(null)
      try {
        setPlanDiff(
          await apiGet<{ diff: string; baseCommit: string | null }>({
            path: `/api/features/${encodeURIComponent(feature.id)}/plan-diff`,
          }),
        )
      } catch (error) {
        setDiffError(error instanceof Error ? error.message : String(error))
      } finally {
        setDiffLoading(false)
      }
    },
    [feature.id],
  )

  useEffect(() => {
    const openDetails = (): void => {
      setDetailsOpen(true)
      if (detail.summary.approval.stale) void openPlanDiff()
    }
    window.addEventListener('fm:open-details', openDetails)
    return () => window.removeEventListener('fm:open-details', openDetails)
  }, [detail.summary.approval.stale, openPlanDiff])

  const taskByCriterion = new Map<string, string[]>()
  for (const task of feature.tasks) {
    for (const criterion of task.acceptanceCriteria) {
      taskByCriterion.set(criterion, [...(taskByCriterion.get(criterion) ?? []), task.id])
    }
  }

  const acknowledge = (id: string): void => {
    setAcknowledged((current) =>
      current.includes(id)
        ? current.filter((candidate) => candidate !== id)
        : [...current, id],
    )
  }

  const submitApproval = async (): Promise<void> => {
    setSubmitting(true)
    setApprovalError(null)
    try {
      await apiPost({
        path: `/api/features/${encodeURIComponent(feature.id)}/approve`,
        body: {
          confirmHuman: true,
          approvedBy: effectiveReviewer,
          note: note || undefined,
          acknowledgedAssumptionIds: acknowledged,
          approveRubrics: true,
          checklist: {
            problemUnderstood: true,
            usersIdentified: true,
            outcomeClear: true,
            worthBuilding: true,
          },
        },
      })
      setReviewer('')
      setNote('')
      setApprovalOpen(false)
      props.onRefresh()
    } catch (error) {
      setApprovalError(error instanceof Error ? error.message : String(error))
    } finally {
      setSubmitting(false)
    }
  }

  const diffSummary = planDiff ? summarizePlanDiff(planDiff.diff) : null
  const approvalReady =
    detail.summary.approval.approved && detail.validation.errors.length === 0
  return (
    <div className='flex flex-col gap-4'>
      <Section
        title='Why this matters'
        action={
          <Button
            variant='outline'
            size='sm'
            onClick={() => {
              setDetailsOpen(true)
              if (detail.summary.approval.stale && !planDiff) void openPlanDiff()
            }}
          >
            Plan details
          </Button>
        }
      >
        <dl className='grid gap-5'>
          <div className='flex flex-col gap-1.5'>
            <dt className='text-xs font-medium text-muted-foreground'>Problem</dt>
            <dd className='text-sm leading-relaxed text-pretty'>
              {feature.discovery.problem || 'No problem statement recorded.'}
            </dd>
          </div>
          <div className='flex flex-col gap-1.5'>
            <dt className='text-xs font-medium text-muted-foreground'>
              Intended outcome
            </dt>
            <dd className='text-sm leading-relaxed text-pretty'>
              {feature.discovery.desiredOutcome || 'No desired outcome recorded.'}
            </dd>
          </div>
          <div className='flex flex-col gap-1.5'>
            <dt className='text-xs font-medium text-muted-foreground'>Features</dt>
            <dd>
              {feature.requirements.length === 0 ? (
                <p className='text-sm text-muted-foreground'>No features recorded.</p>
              ) : (
                <ul className='flex list-disc flex-col gap-2 pl-5 text-sm'>
                  {feature.requirements.map((requirement) => (
                    <li key={requirement.id}>
                      <span className='font-medium'>{requirement.title}</span>
                      {requirement.description ? (
                        <p className='text-muted-foreground'>{requirement.description}</p>
                      ) : null}
                    </li>
                  ))}
                </ul>
              )}
            </dd>
          </div>
        </dl>
      </Section>

      <Dialog open={detailsOpen} onOpenChange={setDetailsOpen}>
        <DialogContent className='max-h-[85vh] overflow-y-auto sm:max-w-5xl'>
          <DialogHeader>
            <DialogTitle>Plan details</DialogTitle>
            <DialogDescription>
              The planning record and human plan approval. See History for changes.
            </DialogDescription>
          </DialogHeader>
          <div className='divide-y divide-border'>
            <Collapsible>
              <CollapsibleTrigger asChild>
                <Button
                  variant='ghost'
                  className='group h-auto min-h-12 w-full justify-between gap-3 py-3 text-left whitespace-normal'
                >
                  <span>Planning details</span>
                  <span className='flex min-w-0 max-w-[60%] items-center gap-3'>
                    <span className='text-right text-xs font-normal text-pretty text-muted-foreground'>
                      {feature.discovery.targetUsers.length} target users ·{' '}
                      {feature.requirements.length} requirements ·{' '}
                      {feature.discovery.evidence.length} evidence items
                    </span>
                    <ChevronDownIcon className='shrink-0 transition-transform group-data-[state=open]:rotate-180' />
                  </span>
                </Button>
              </CollapsibleTrigger>
              <CollapsibleContent className='mb-4 mt-2 flex flex-col gap-4'>
                <div className='grid gap-4 lg:grid-cols-2'>
                  <Section title='Target users'>
                    <BulletList
                      items={feature.discovery.targetUsers}
                      empty='No target users recorded.'
                    />
                  </Section>

                  <Section title='User needs'>
                    {feature.discovery.userNeeds.length === 0 ? (
                      <p className='text-sm text-muted-foreground'>
                        No user needs recorded.
                      </p>
                    ) : (
                      <ul className='flex flex-col gap-2'>
                        {feature.discovery.userNeeds.map((need) => (
                          <li
                            key={need.id}
                            className='rounded-lg border border-border bg-muted/20 px-3 py-2'
                          >
                            <div className='text-sm font-medium'>
                              {need.id} · {need.role ?? 'user'}
                            </div>
                            <div className='text-sm text-muted-foreground'>
                              {need.description}
                            </div>
                            {need.painPoint ? (
                              <div className='mt-1 text-xs text-muted-foreground'>
                                Pain: {need.painPoint}
                              </div>
                            ) : null}
                          </li>
                        ))}
                      </ul>
                    )}
                  </Section>
                </div>

                <div className='grid gap-4 lg:grid-cols-2'>
                  <Section
                    title='Evidence'
                    action={
                      <Badge tone={feature.discovery.evidence.length ? 'good' : 'warn'}>
                        {feature.discovery.evidence.length} item(s)
                      </Badge>
                    }
                  >
                    <p className='mb-3 text-xs text-muted-foreground'>
                      Evidence is what was actually observed. Technical repository
                      observations are not customer research.
                    </p>
                    {feature.discovery.evidence.length === 0 ? (
                      <Alert className='border-warning/30 bg-warning/10'>
                        <AlertTitle>No evidence recorded</AlertTitle>
                        <AlertDescription>
                          Do not present assumptions as validated facts.
                        </AlertDescription>
                      </Alert>
                    ) : (
                      <ul className='flex flex-col gap-2'>
                        {feature.discovery.evidence.map((evidence) => (
                          <li
                            key={evidence.id}
                            className='rounded-lg border border-border bg-muted/20 px-3 py-2'
                          >
                            <div className='text-sm font-medium'>
                              {evidence.id} · {evidence.type}
                            </div>
                            <div className='text-sm text-muted-foreground'>
                              {evidence.description}
                            </div>
                            <div className='mt-1 text-xs text-muted-foreground/70'>
                              {evidence.source}
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </Section>

                  <Section
                    title='Other assumptions'
                    action={
                      <Badge
                        tone={
                          feature.discovery.assumptions.some(
                            (assumption) =>
                              assumption.status === 'unvalidated' &&
                              assumption.impact !== 'critical',
                          )
                            ? 'warn'
                            : 'neutral'
                        }
                      >
                        {
                          feature.discovery.assumptions.filter(
                            (assumption) => assumption.impact !== 'critical',
                          ).length
                        }{' '}
                        item(s)
                      </Badge>
                    }
                  >
                    {feature.discovery.assumptions.every(
                      (assumption) => assumption.impact === 'critical',
                    ) ? (
                      <p className='text-sm text-muted-foreground'>
                        All critical assumptions are shown in Attention needed.
                      </p>
                    ) : (
                      <ul className='flex flex-col gap-2'>
                        {feature.discovery.assumptions
                          .filter((assumption) => assumption.impact !== 'critical')
                          .map((assumption) => (
                            <li
                              key={assumption.id}
                              className='flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/20 px-3 py-2'
                            >
                              <div>
                                <div className='text-sm font-medium'>
                                  {assumption.id} · {assumption.impact}
                                </div>
                                <div className='text-sm text-muted-foreground'>
                                  {assumption.description}
                                </div>
                              </div>
                              <Badge
                                tone={
                                  assumption.status === 'validated'
                                    ? 'good'
                                    : assumption.status === 'invalidated'
                                      ? 'bad'
                                      : assumption.impact === 'critical'
                                        ? 'warn'
                                        : 'neutral'
                                }
                              >
                                {assumption.status}
                              </Badge>
                            </li>
                          ))}
                      </ul>
                    )}
                  </Section>
                </div>

                <Section
                  title='Requirements'
                  action={<Badge>{feature.requirements.length}</Badge>}
                >
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>ID</TableHead>
                        <TableHead>Requirement</TableHead>
                        <TableHead>Priority</TableHead>
                        <TableHead>User needs</TableHead>
                        <TableHead>Acceptance criteria</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {feature.requirements.map((requirement) => {
                        const criteria = feature.acceptanceCriteria.filter((criterion) =>
                          criterion.requirementIds.includes(requirement.id),
                        )
                        return (
                          <TableRow key={requirement.id}>
                            <TableCell className='font-mono text-xs'>
                              {requirement.id}
                            </TableCell>
                            <TableCell className='whitespace-normal'>
                              <div className='font-medium'>{requirement.title}</div>
                              <div className='text-xs text-muted-foreground'>
                                {requirement.description}
                              </div>
                            </TableCell>
                            <TableCell>
                              <Badge
                                tone={
                                  requirement.priority === 'must' ? 'warn' : 'neutral'
                                }
                              >
                                {requirement.priority}
                              </Badge>
                            </TableCell>
                            <TableCell className='font-mono text-xs'>
                              {requirement.userNeedIds.join(', ') || '—'}
                            </TableCell>
                            <TableCell className='font-mono text-xs'>
                              {criteria.map((criterion) => criterion.id).join(', ') ||
                                '—'}
                            </TableCell>
                          </TableRow>
                        )
                      })}
                    </TableBody>
                  </Table>
                </Section>

                <Section
                  title='Acceptance criteria'
                  action={<Badge>{feature.acceptanceCriteria.length}</Badge>}
                >
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>ID</TableHead>
                        <TableHead>Criterion</TableHead>
                        <TableHead>Requirements</TableHead>
                        <TableHead>Tasks</TableHead>
                        <TableHead>Verification</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {feature.acceptanceCriteria.map((criterion) => (
                        <TableRow key={criterion.id}>
                          <TableCell className='font-mono text-xs'>
                            {criterion.id}
                          </TableCell>
                          <TableCell className='whitespace-normal'>
                            {criterion.description}
                          </TableCell>
                          <TableCell className='font-mono text-xs'>
                            {criterion.requirementIds.join(', ') || '—'}
                          </TableCell>
                          <TableCell className='font-mono text-xs'>
                            {taskByCriterion.get(criterion.id)?.join(', ') ||
                              'unassigned'}
                          </TableCell>
                          <TableCell className='whitespace-normal text-xs text-muted-foreground'>
                            {criterion.verification?.method ??
                              criterion.verification?.type ??
                              '—'}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </Section>

                <div className='grid gap-4 lg:grid-cols-2'>
                  <Section
                    title='Success metrics'
                    action={<Badge>{feature.discovery.successMetrics.length}</Badge>}
                  >
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>ID</TableHead>
                          <TableHead>Metric</TableHead>
                          <TableHead>Target</TableHead>
                          <TableHead>Measurement</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {feature.discovery.successMetrics.map((metric) => (
                          <TableRow key={metric.id}>
                            <TableCell className='font-mono text-xs'>
                              {metric.id}
                            </TableCell>
                            <TableCell className='whitespace-normal'>
                              <div className='font-medium'>{metric.name}</div>
                              <div className='text-xs text-muted-foreground'>
                                {metric.description}
                              </div>
                            </TableCell>
                            <TableCell>{metric.target ?? '—'}</TableCell>
                            <TableCell className='whitespace-normal text-xs text-muted-foreground'>
                              {metric.measurement ?? '—'}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  </Section>

                  <Section title='Non-goals and constraints'>
                    <h3 className='mb-2 text-xs font-medium text-muted-foreground'>
                      Explicit non-goals
                    </h3>
                    <BulletList items={feature.discovery.nonGoals} />
                    <Separator className='my-4' />
                    <h3 className='mb-2 text-xs font-medium text-muted-foreground'>
                      Constraints
                    </h3>
                    <BulletList
                      items={[
                        ...new Set([
                          ...feature.discovery.constraints,
                          ...feature.repositoryConstraints,
                        ]),
                      ]}
                    />
                  </Section>
                </div>
              </CollapsibleContent>
            </Collapsible>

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
                          {submitting
                            ? 'Recording approval…'
                            : 'Approve plan and rubrics'}
                        </Button>
                      </div>
                    ) : null
                  }
                >
                  {detail.summary.approval.approved ? (
                    <div className='flex flex-col gap-3'>
                      <p className='text-sm'>
                        Approved by <strong>{detail.summary.approval.approvedBy}</strong>{' '}
                        on{' '}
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
                        The planning agent proposed this plan. Approval means a human
                        reviewed the problem, users, outcome, critical assumptions,
                        acceptance criteria, rubrics, evaluation methods, and decisions.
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
                                  {approval.acknowledgedAssumptionIds.join(', ') ||
                                    'none'}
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
                            <strong>
                              {detail.summary.approval.changedSections.join(', ')}
                            </strong>
                            . Review the exact diff before approving.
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
                                    <span>
                                      +{diffSummary.files.length - 8} more files
                                    </span>
                                  ) : null}
                                </span>
                              </span>
                            ) : null}
                          </AlertDescription>
                        </Alert>
                      ) : null}
                      <p className='text-sm text-muted-foreground'>
                        By approving, you confirm that you reviewed the problem, users,
                        outcome, criteria, rubrics, evaluations, and decisions. Agents
                        must not self-approve success criteria.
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
                            {detail.validation.criticalUnvalidatedAssumptionIds.map(
                              (id) => {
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
                                      <em className='text-muted-foreground'>
                                        (unvalidated)
                                      </em>
                                    </FieldLabel>
                                  </Field>
                                )
                              },
                            )}
                          </FieldGroup>
                        </FieldSet>
                      ) : null}

                      <FieldGroup className='grid gap-3 md:grid-cols-2'>
                        <Field>
                          <FieldLabel htmlFor='approval-reviewer'>
                            Human reviewer
                          </FieldLabel>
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
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={diffOpen} onOpenChange={setDiffOpen}>
        <DialogContent className='max-h-[85vh] overflow-y-auto sm:max-w-5xl'>
          <DialogHeader>
            <DialogTitle>Changes since the last approved plan</DialogTitle>
            <DialogDescription>
              {planDiff?.baseCommit
                ? `Exact diff from commit ${planDiff.baseCommit.slice(0, 7)} to the current working tree.`
                : 'Exact diff from the last approved plan to the current working tree.'}
            </DialogDescription>
          </DialogHeader>
          {diffError ? (
            <Alert variant='destructive'>
              <AlertTitle>Could not load the diff</AlertTitle>
              <AlertDescription className='flex flex-col gap-2'>
                <span>{diffError}</span>
                <Button
                  variant='outline'
                  size='sm'
                  className='w-fit'
                  disabled={diffLoading}
                  onClick={() => void openPlanDiff(true)}
                >
                  Retry
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}
          {diffLoading ? (
            <div
              role='status'
              aria-label='Loading diff'
              className='flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-3'
            >
              <span className='sr-only'>Loading diff…</span>
              {[0, 1, 2, 3, 4, 5].map((item) => (
                <Skeleton key={item} aria-hidden='true' className='h-3 w-full' />
              ))}
            </div>
          ) : planDiff && planDiff.diff.trim() ? (
            <pre className='max-h-[60vh] overflow-auto rounded-lg border border-border bg-muted/20 p-3 font-mono text-xs leading-relaxed'>
              {planDiff.diff.split('\n').map((line, index) => (
                <div
                  key={`${index}-${line.slice(0, 20)}`}
                  className={cn(
                    line.startsWith('+') && !line.startsWith('+++') && 'text-emerald-400',
                    line.startsWith('-') && !line.startsWith('---') && 'text-red-400',
                    line.startsWith('@@') && 'text-sky-400',
                  )}
                >
                  {line || ' '}
                </div>
              ))}
            </pre>
          ) : planDiff ? (
            <p className='text-sm text-muted-foreground'>
              No textual plan differences were found for this approval.
            </p>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  )
}
