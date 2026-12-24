import { Badge, EvaluationStatusBadge, Section } from '../../../../../components/ui/Ui'
import { Button } from '../../../../../components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../components/ui/collapsible'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../../../components/ui/table'
import type { FeatureDetailView } from '../../../../../core/presentation/buildFeatureViews/buildFeatureViews'
import { EvidenceLink } from '../EvidenceLink/EvidenceLink'

type EvaluationRun = FeatureDetailView['evaluationRuns'][number]
type ProductionRun = FeatureDetailView['productionRuns'][number]

function formatLatency(ms: number): string {
  if (ms < 1_000) return `${Math.round(ms)}ms`
  return `${(ms / 1_000).toFixed(1)}s`
}

function HarnessDetails(props: { harness: NonNullable<EvaluationRun['harness']> }) {
  const run = { harness: props.harness }
  return (
    <div className='mt-3 rounded-md border border-border bg-muted/20 px-3 py-2'>
      <div className='text-xs font-medium'>Harness</div>
      <div className='mt-1 flex flex-wrap gap-1.5'>
        {run.harness.agent ? <Badge tone='neutral'>{run.harness.agent}</Badge> : null}
        {run.harness.provider ? (
          <Badge tone='neutral'>{run.harness.provider}</Badge>
        ) : null}
        {run.harness.model ? <Badge tone='neutral'>{run.harness.model}</Badge> : null}
        {run.harness.attempt ? (
          <Badge tone='neutral'>attempt {run.harness.attempt}</Badge>
        ) : null}
        {run.harness.toolCallCount !== undefined ? (
          <Badge tone='neutral'>{run.harness.toolCallCount} tool calls</Badge>
        ) : null}
        {run.harness.retryCount !== undefined ? (
          <Badge tone={run.harness.retryCount > 0 ? 'warn' : 'neutral'}>
            {run.harness.retryCount} retries
          </Badge>
        ) : null}
        {run.harness.duplicateToolCallCount !== undefined ? (
          <Badge tone={run.harness.duplicateToolCallCount > 0 ? 'bad' : 'neutral'}>
            {run.harness.duplicateToolCallCount} duplicate calls
          </Badge>
        ) : null}
        {run.harness.latencyMs !== undefined ? (
          <Badge tone='neutral'>{formatLatency(run.harness.latencyMs)}</Badge>
        ) : null}
        {run.harness.contextTokens !== undefined ? (
          <Badge tone='neutral'>
            {run.harness.contextTokens.toLocaleString()} context tokens
          </Badge>
        ) : null}
      </div>
      {run.harness.sessionId || run.harness.traceId ? (
        <div className='mt-2 font-mono text-xs text-muted-foreground'>
          {run.harness.sessionId ? `session ${run.harness.sessionId}` : ''}
          {run.harness.sessionId && run.harness.traceId ? ' · ' : ''}
          {run.harness.traceId ? `trace ${run.harness.traceId}` : ''}
        </div>
      ) : null}
      {run.harness.stopReason ? (
        <div className='mt-1 text-xs text-muted-foreground'>
          Stop reason: {run.harness.stopReason}
        </div>
      ) : null}
    </div>
  )
}

function EvaluationRunItem(props: { run: EvaluationRun }) {
  const { run } = props
  return (
    <Collapsible className='rounded-lg border border-border'>
      <CollapsibleTrigger asChild>
        <Button
          variant='ghost'
          className='h-auto w-full justify-start px-3 py-2 text-left text-xs'
        >
          <span className='font-mono'>{run.runId}</span> · {run.evaluationId} ·{' '}
          {run.result} · {new Date(run.recordedAt).toLocaleString()}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className='border-t border-border px-3 py-3'>
        <div className='flex flex-wrap items-center gap-1.5'>
          <EvaluationStatusBadge status={run.result} />
          <Badge>{run.evaluatedBy}</Badge>
          {run.score !== undefined ? <Badge>score {run.score}</Badge> : null}
          {run.gitRevision ? <Badge tone='neutral'>git {run.gitRevision}</Badge> : null}
          <Badge>plan {run.planVersion}</Badge>
        </div>
        {run.harness ? <HarnessDetails harness={run.harness} /> : null}
        <div className='mt-2 text-xs text-muted-foreground'>
          Rubric versions:{' '}
          {run.rubricVersions
            .map(
              (version) =>
                `${version.rubricId} v${version.version}${version.approved ? '' : ' (unapproved)'}`,
            )
            .join(', ') || '—'}
        </div>
        {run.findings.length > 0 ? (
          <div className='mt-3 flex flex-col gap-2'>
            <strong className='text-xs'>Findings</strong>
            {run.findings.map((finding) => (
              <div
                key={finding.id}
                className='rounded-md border border-border bg-muted/20 px-3 py-2'
              >
                <div className='font-mono text-xs text-muted-foreground'>
                  {finding.severity.toUpperCase()} · {finding.id}
                </div>
                <div className='text-sm'>{finding.description}</div>
                {finding.criterionId ? (
                  <div className='text-xs text-muted-foreground'>
                    Criterion {finding.criterionId}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
        {run.evidence.length > 0 ? (
          <div className='mt-3 flex flex-col gap-1'>
            <strong className='text-xs'>Evidence</strong>
            {run.evidence.map((evidence) => (
              <EvidenceLink evidence={evidence} key={evidence.id} />
            ))}
          </div>
        ) : null}
        {run.remediationTaskIds.length > 0 ? (
          <div className='mt-2 text-xs'>
            Remediation tasks:{' '}
            <span className='font-mono'>{run.remediationTaskIds.join(', ')}</span>
          </div>
        ) : null}
        {run.notes ? (
          <p className='mt-2 text-xs text-muted-foreground'>{run.notes}</p>
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  )
}

function ProductionRunItem(props: { run: ProductionRun }) {
  const { run } = props
  return (
    <Collapsible className='rounded-lg border border-border'>
      <CollapsibleTrigger asChild>
        <Button
          variant='ghost'
          className='h-auto w-full justify-start px-3 py-2 text-left text-xs'
        >
          <span className='font-mono'>{run.runId}</span> · {run.productionEvaluationId} ·{' '}
          {run.outcomeAssessment} · {new Date(run.recordedAt).toLocaleString()}
        </Button>
      </CollapsibleTrigger>
      <CollapsibleContent className='border-t border-border px-3 py-3'>
        <div className='flex flex-wrap items-center gap-1.5'>
          <EvaluationStatusBadge status={run.outcomeAssessment} />
          <Badge>{run.recordedBy}</Badge>
          <Badge>plan {run.planVersion}</Badge>
          {run.deploymentRevision ? (
            <Badge tone='neutral'>deploy {run.deploymentRevision}</Badge>
          ) : null}
        </div>
        <div className='mt-2 text-xs text-muted-foreground'>
          Measurement window: {new Date(run.measurementStart).toLocaleDateString()} →{' '}
          {new Date(run.measurementEnd).toLocaleDateString()}
        </div>
        {run.metrics.length > 0 ? (
          <Table className='mt-3'>
            <TableHeader>
              <TableRow>
                <TableHead>Metric</TableHead>
                <TableHead>Value</TableHead>
                <TableHead>Baseline</TableHead>
                <TableHead>Target</TableHead>
                <TableHead>Met</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {run.metrics.map((metric) => (
                <TableRow key={metric.name}>
                  <TableCell>{metric.name}</TableCell>
                  <TableCell>
                    {metric.value}
                    {metric.unit ? ` ${metric.unit}` : ''}
                  </TableCell>
                  <TableCell>{metric.baseline ?? '—'}</TableCell>
                  <TableCell>{metric.target ?? '—'}</TableCell>
                  <TableCell>
                    {metric.met === undefined ? '—' : metric.met ? 'yes' : 'no'}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : null}
        <div className='mt-3 flex flex-col gap-1'>
          {run.evidence.map((evidence) => (
            <EvidenceLink evidence={evidence} key={evidence.id} />
          ))}
        </div>
        {run.findings.length > 0 ? (
          <div className='mt-3 flex flex-col gap-2'>
            {run.findings.map((finding) => (
              <div
                key={finding.id}
                className='rounded-md border border-border bg-muted/20 px-3 py-2'
              >
                <div className='font-mono text-xs text-muted-foreground'>
                  {finding.severity.toUpperCase()} · {finding.id}
                </div>
                <div className='text-sm'>{finding.description}</div>
              </div>
            ))}
          </div>
        ) : null}
        {run.followUpDecision ? (
          <p className='mt-2 text-xs text-muted-foreground'>
            Follow-up: {run.followUpDecision}
          </p>
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function EvaluationRunsSection(props: { detail: FeatureDetailView }) {
  const { detail } = props
  return (
    <Section
      title='Evaluation runs'
      action={
        <Badge>
          {detail.evaluationRuns.length + detail.productionRuns.length} recorded
        </Badge>
      }
    >
      {detail.evaluationRuns.length === 0 && detail.productionRuns.length === 0 ? (
        <p className='text-sm text-muted-foreground'>
          No evaluation runs have been recorded. Do not claim verification or product
          outcomes without observed evidence.
        </p>
      ) : (
        <div className='flex flex-col gap-2'>
          {detail.evaluationRuns.map((run) => (
            <EvaluationRunItem key={run.runId} run={run} />
          ))}
          {detail.productionRuns.map((run) => (
            <ProductionRunItem key={run.runId} run={run} />
          ))}
        </div>
      )}
    </Section>
  )
}
