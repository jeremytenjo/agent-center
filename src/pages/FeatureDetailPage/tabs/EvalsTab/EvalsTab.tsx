import { Badge, EvaluationStatusBadge, Section } from '@agent-center/components/ui/Ui'
import { Button } from '@agent-center/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@agent-center/components/ui/dialog'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@agent-center/components/ui/collapsible'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@agent-center/components/ui/table'
import type { FeatureDetailView } from '@agent-center/core/presentation/buildFeatureViews/buildFeatureViews'
import { apiUrl } from '@agent-center/utils/api/api/api'

function formatLatency(ms: number): string {
  if (ms < 1_000) return `${Math.round(ms)}ms`
  return `${(ms / 1_000).toFixed(1)}s`
}

export function EvidenceLink(props: {
  evidence: {
    id?: string
    type: string
    description: string
    path?: string
    url?: string
  }
  featureId?: string
  runId?: string
  preview?: boolean
}) {
  const [previewFailed, setPreviewFailed] = useState(false)
  const label = `${props.evidence.type}: ${props.evidence.description}`
  const safeUrl =
    props.evidence.url && /^https?:\/\//i.test(props.evidence.url)
      ? props.evidence.url
      : null
  const localUrl =
    props.featureId && props.runId && props.evidence.id && props.evidence.path
      ? apiUrl(
          `/api/features/${encodeURIComponent(props.featureId)}/evidence/${encodeURIComponent(props.runId)}/${encodeURIComponent(props.evidence.id)}`,
        )
      : null
  const mediaUrl = safeUrl ?? localUrl
  const location = props.evidence.path ?? safeUrl ?? ''
  const image =
    props.evidence.type === 'screenshot' ||
    (props.evidence.type === 'file' &&
      /\.(png|jpe?g|webp|gif)(?:[?#].*)?$/i.test(location))
  const video =
    props.evidence.type === 'recording' ||
    (props.evidence.type === 'file' && /\.(mp4|webm|ogv|mov)(?:[?#].*)?$/i.test(location))
  return (
    <div className='flex flex-col items-start gap-2'>
      {safeUrl ? (
        <a
          href={safeUrl}
          target='_blank'
          rel='noreferrer'
          className='text-xs text-primary underline-offset-4 hover:underline'
        >
          {label}
        </a>
      ) : (
        <span className='text-xs text-muted-foreground'>
          {label}
          {props.evidence.url ? ` · ${props.evidence.url}` : ''}
          {props.evidence.path ? ` · ${props.evidence.path}` : ''}
        </span>
      )}
      {props.preview && mediaUrl && !previewFailed && image ? (
        <Dialog>
          <DialogTrigger asChild>
            <button
              type='button'
              className='cursor-zoom-in rounded-md focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
              aria-label={`Enlarge ${props.evidence.description}`}
            >
              <img
                src={mediaUrl}
                alt={props.evidence.description}
                loading='lazy'
                onError={() => setPreviewFailed(true)}
                className='max-h-96 max-w-full rounded-md border border-border object-contain'
              />
            </button>
          </DialogTrigger>
          <DialogContent className='max-h-[90vh] overflow-auto sm:max-w-[min(95vw,1200px)]'>
            <DialogHeader>
              <DialogTitle>Evidence screenshot</DialogTitle>
              <DialogDescription>{props.evidence.description}</DialogDescription>
            </DialogHeader>
            <img
              src={mediaUrl}
              alt={props.evidence.description}
              className='max-h-[75vh] w-full object-contain'
            />
          </DialogContent>
        </Dialog>
      ) : null}
      {props.preview && mediaUrl && !previewFailed && video ? (
        <video
          controls
          preload='metadata'
          src={mediaUrl}
          aria-label={props.evidence.description}
          onError={() => setPreviewFailed(true)}
          className='max-h-96 max-w-full rounded-md border border-border'
        />
      ) : null}
      {props.preview && previewFailed ? (
        <span className='text-xs text-muted-foreground'>
          Preview unavailable. The recorded evidence location is shown above.
        </span>
      ) : null}
    </div>
  )
}

export function EvalsTab(props: { detail: FeatureDetailView; onRefresh: () => void }) {
  const detail = props.detail
  const isDraft = detail.summary.status === 'draft'
  const definitions = new Map(
    detail.feature.evaluations.map((evaluation) => [evaluation.id, evaluation]),
  )
  const productionDefinitions = new Map(
    detail.feature.productionEvaluations.map((evaluation) => [evaluation.id, evaluation]),
  )

  return (
    <div className='flex flex-col gap-4'>
      <div className='grid gap-4 lg:grid-cols-2'>
        <Section
          title='Pre-release evaluation definitions'
          action={<Badge>{detail.evaluations.length}</Badge>}
        >
          <p className='mb-3 text-xs text-muted-foreground'>
            Do the implemented behaviors work against the approved criteria?
          </p>
          <ul className='flex flex-col gap-2'>
            {detail.evaluations.map((evaluation) => {
              const definition = definitions.get(evaluation.id)
              return (
                <li
                  key={evaluation.id}
                  className='flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/20 px-3 py-2'
                >
                  <div>
                    <div className='text-sm font-medium'>
                      {evaluation.id} · {evaluation.title}
                    </div>
                    <div className='text-xs text-muted-foreground'>
                      {definition?.description}
                    </div>
                    <div className='mt-1 text-xs text-muted-foreground'>
                      {evaluation.method} · criteria{' '}
                      {definition?.rubricCriteria.join(', ') || '—'} · tasks{' '}
                      {definition?.taskIds.join(', ') || '—'}
                    </div>
                    <div className='text-xs text-muted-foreground'>
                      Expected: {evaluation.expectedOutcome}
                    </div>
                  </div>
                  <div className='flex shrink-0 flex-col items-end gap-1'>
                    {isDraft ? (
                      <Badge tone='neutral'>Planned</Badge>
                    ) : (
                      <>
                        <EvaluationStatusBadge status={evaluation.latestResult} />
                        <span className='text-xs text-muted-foreground'>
                          {evaluation.runCount} run(s)
                        </span>
                      </>
                    )}
                  </div>
                </li>
              )
            })}
          </ul>
        </Section>

        <Section
          title='Production evaluation definitions'
          action={<Badge>{detail.productionEvaluations.length}</Badge>}
        >
          <p className='mb-3 text-xs text-muted-foreground'>
            Did the deployed feature solve the intended user problem?
          </p>
          <ul className='flex flex-col gap-2'>
            {detail.productionEvaluations.map((evaluation) => {
              const definition = productionDefinitions.get(evaluation.id)
              return (
                <li
                  key={evaluation.id}
                  className='flex items-start justify-between gap-3 rounded-lg border border-border bg-muted/20 px-3 py-2'
                >
                  <div>
                    <div className='text-sm font-medium'>
                      {evaluation.id} · {evaluation.title}
                    </div>
                    <div className='text-xs text-muted-foreground'>
                      {evaluation.metricName} · target {evaluation.target}
                    </div>
                    <div className='mt-1 text-xs text-muted-foreground'>
                      {definition?.dataSource} · {definition?.measurementWindow} ·
                      reviewer {definition?.reviewer}
                    </div>
                    {definition?.baseline ? (
                      <div className='text-xs text-muted-foreground'>
                        Baseline: {definition.baseline}
                      </div>
                    ) : null}
                  </div>
                  {isDraft ? (
                    <Badge tone='neutral'>Planned</Badge>
                  ) : (
                    <EvaluationStatusBadge status={evaluation.outcomeAssessment} />
                  )}
                </li>
              )
            })}
          </ul>
        </Section>
      </div>

      {detail.summary.status !== 'draft' ? (
        <>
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
                No evaluation runs have been recorded. Do not claim verification or
                product outcomes without observed evidence.
              </p>
            ) : (
              <div className='flex flex-col gap-2'>
                {detail.evaluationRuns.map((run) => (
                  <Collapsible
                    key={run.runId}
                    className='rounded-lg border border-border'
                  >
                    <CollapsibleTrigger asChild>
                      <Button
                        variant='ghost'
                        className='h-auto w-full justify-start px-3 py-2 text-left text-xs'
                      >
                        <span className='font-mono'>{run.runId}</span> ·{' '}
                        {run.evaluationId} · {run.result} ·{' '}
                        {new Date(run.recordedAt).toLocaleString()}
                      </Button>
                    </CollapsibleTrigger>
                    <CollapsibleContent className='border-t border-border px-3 py-3'>
                      <div className='flex flex-wrap items-center gap-1.5'>
                        <EvaluationStatusBadge status={run.result} />
                        <Badge>{run.evaluatedBy}</Badge>
                        {run.score !== undefined ? (
                          <Badge>score {run.score}</Badge>
                        ) : null}
                        {run.gitRevision ? (
                          <Badge tone='neutral'>git {run.gitRevision}</Badge>
                        ) : null}
                        <Badge>plan {run.planVersion}</Badge>
                      </div>
                      {run.harness ? (
                        <div className='mt-3 rounded-md border border-border bg-muted/20 px-3 py-2'>
                          <div className='text-xs font-medium'>Harness</div>
                          <div className='mt-1 flex flex-wrap gap-1.5'>
                            {run.harness.agent ? (
                              <Badge tone='neutral'>{run.harness.agent}</Badge>
                            ) : null}
                            {run.harness.provider ? (
                              <Badge tone='neutral'>{run.harness.provider}</Badge>
                            ) : null}
                            {run.harness.model ? (
                              <Badge tone='neutral'>{run.harness.model}</Badge>
                            ) : null}
                            {run.harness.attempt ? (
                              <Badge tone='neutral'>attempt {run.harness.attempt}</Badge>
                            ) : null}
                            {run.harness.toolCallCount !== undefined ? (
                              <Badge tone='neutral'>
                                {run.harness.toolCallCount} tool calls
                              </Badge>
                            ) : null}
                            {run.harness.retryCount !== undefined ? (
                              <Badge
                                tone={run.harness.retryCount > 0 ? 'warn' : 'neutral'}
                              >
                                {run.harness.retryCount} retries
                              </Badge>
                            ) : null}
                            {run.harness.duplicateToolCallCount !== undefined ? (
                              <Badge
                                tone={
                                  run.harness.duplicateToolCallCount > 0
                                    ? 'bad'
                                    : 'neutral'
                                }
                              >
                                {run.harness.duplicateToolCallCount} duplicate calls
                              </Badge>
                            ) : null}
                            {run.harness.latencyMs !== undefined ? (
                              <Badge tone='neutral'>
                                {formatLatency(run.harness.latencyMs)}
                              </Badge>
                            ) : null}
                            {run.harness.contextTokens !== undefined ? (
                              <Badge tone='neutral'>
                                {run.harness.contextTokens.toLocaleString()} context
                                tokens
                              </Badge>
                            ) : null}
                          </div>
                          {run.harness.sessionId || run.harness.traceId ? (
                            <div className='mt-2 font-mono text-xs text-muted-foreground'>
                              {run.harness.sessionId
                                ? `session ${run.harness.sessionId}`
                                : ''}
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
                      ) : null}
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
                          <span className='font-mono'>
                            {run.remediationTaskIds.join(', ')}
                          </span>
                        </div>
                      ) : null}
                      {run.notes ? (
                        <p className='mt-2 text-xs text-muted-foreground'>{run.notes}</p>
                      ) : null}
                    </CollapsibleContent>
                  </Collapsible>
                ))}

                {detail.productionRuns.map((run) => (
                  <Collapsible
                    key={run.runId}
                    className='rounded-lg border border-border'
                  >
                    <CollapsibleTrigger asChild>
                      <Button
                        variant='ghost'
                        className='h-auto w-full justify-start px-3 py-2 text-left text-xs'
                      >
                        <span className='font-mono'>{run.runId}</span> ·{' '}
                        {run.productionEvaluationId} · {run.outcomeAssessment} ·{' '}
                        {new Date(run.recordedAt).toLocaleString()}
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
                        Measurement window:{' '}
                        {new Date(run.measurementStart).toLocaleDateString()} →{' '}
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
                                  {metric.met === undefined
                                    ? '—'
                                    : metric.met
                                      ? 'yes'
                                      : 'no'}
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
                ))}
              </div>
            )}
          </Section>

          <Section
            title='Regression cases'
            action={<Badge>{detail.regressionCases.length} promoted</Badge>}
          >
            {detail.regressionCases.length === 0 ? (
              <p className='text-sm text-muted-foreground'>
                No failing or inconclusive runs have been promoted. Use{' '}
                <span className='font-mono text-xs'>ac eval promote</span> to freeze a run
                as a durable regression case.
              </p>
            ) : (
              <div className='flex flex-col gap-2'>
                {detail.regressionCases.map((item) => (
                  <Collapsible
                    key={item.caseId}
                    className='rounded-lg border border-border'
                  >
                    <CollapsibleTrigger asChild>
                      <Button
                        variant='ghost'
                        className='h-auto w-full justify-start px-3 py-2 text-left text-xs'
                      >
                        <span className='font-mono'>{item.caseId}</span> · {item.title} ·{' '}
                        {new Date(item.promotedAt).toLocaleString()}
                      </Button>
                    </CollapsibleTrigger>
                    <CollapsibleContent className='border-t border-border px-3 py-3'>
                      <div className='flex flex-wrap gap-1.5'>
                        <Badge tone={item.sourceKind === 'production' ? 'info' : 'warn'}>
                          {item.sourceKind}
                        </Badge>
                        <Badge tone='neutral'>{item.observedResult}</Badge>
                        <Badge tone='neutral'>plan {item.planVersion}</Badge>
                        {item.gitRevision ? (
                          <Badge tone='neutral'>git {item.gitRevision}</Badge>
                        ) : null}
                      </div>
                      <div className='mt-2 grid gap-3 lg:grid-cols-2'>
                        <div>
                          <h3 className='text-xs font-medium text-muted-foreground'>
                            Expected behavior
                          </h3>
                          <p className='text-sm'>{item.expectedBehavior}</p>
                        </div>
                        <div>
                          <h3 className='text-xs font-medium text-muted-foreground'>
                            Source run
                          </h3>
                          <p className='font-mono text-xs'>{item.sourceRunId}</p>
                          <p className='text-xs text-muted-foreground'>
                            Evaluation {item.evaluationId} · promoted by {item.promotedBy}
                          </p>
                        </div>
                      </div>
                      {item.findings.length > 0 ? (
                        <div className='mt-3 flex flex-col gap-1'>
                          <h3 className='text-xs font-medium text-muted-foreground'>
                            Findings
                          </h3>
                          {item.findings.map((finding) => (
                            <p className='text-xs' key={finding.id}>
                              <span className='font-mono text-muted-foreground'>
                                {finding.severity}
                              </span>{' '}
                              {finding.description}
                            </p>
                          ))}
                        </div>
                      ) : null}
                      {item.evidence.length > 0 ? (
                        <div className='mt-3 flex flex-col gap-1'>
                          <h3 className='text-xs font-medium text-muted-foreground'>
                            Evidence
                          </h3>
                          {item.evidence.map((evidence) => (
                            <EvidenceLink evidence={evidence} key={evidence.id} />
                          ))}
                        </div>
                      ) : null}
                      {item.replay ? (
                        <div className='mt-3'>
                          <h3 className='text-xs font-medium text-muted-foreground'>
                            Replay
                          </h3>
                          <pre className='mt-1 overflow-x-auto rounded-md border border-border bg-muted/30 p-2 font-mono text-xs'>
                            {item.replay.command}
                          </pre>
                          <p className='mt-1 text-xs text-muted-foreground'>
                            Expected exit code {item.replay.expectedExitCode} · timeout{' '}
                            {Math.round(item.replay.timeoutMs / 1000)}s
                          </p>
                        </div>
                      ) : (
                        <p className='mt-3 text-xs text-warning'>
                          No replay command is recorded; this case is not executable in
                          CI.
                        </p>
                      )}
                      {item.notes ? (
                        <p className='mt-2 text-xs text-muted-foreground'>{item.notes}</p>
                      ) : null}
                    </CollapsibleContent>
                  </Collapsible>
                ))}
              </div>
            )}
          </Section>

          <Section title='Recording evaluations'>
            <p className='text-sm text-muted-foreground'>
              Use the CLI or MCP tools to record runs with evidence. Passing results
              require the evidence declared by the evaluation definition. Production
              outcomes must use observed data; if no analytics provider is connected,
              leave them pending or record manual evidence.
            </p>
            <pre className='mt-3 overflow-x-auto rounded-lg border border-border bg-muted/30 p-3 font-mono text-xs'>
              {`npm run ac -- eval record ${detail.feature.id} --input evaluation-run.json --json
npm run ac -- eval promote ${detail.feature.id} <run-id> --by <human> --command "<test command>" [--json]
npm run ac -- production record ${detail.feature.id} --input production-run.json --json`}
            </pre>
          </Section>
        </>
      ) : null}
    </div>
  )
}
import { useState } from 'react'
