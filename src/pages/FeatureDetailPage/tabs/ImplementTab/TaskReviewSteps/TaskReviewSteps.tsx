import { ExternalLinkIcon } from 'lucide-react'

import type { FeatureDetailView } from '../../../../../core/presentation/buildFeatureViews/buildFeatureViews'
import { Button } from '../../../../../components/ui/button'
import { ErrorMessage } from '../../../../../components/ui/ErrorMessage/ErrorMessage'
import { EvaluationStatusBadge } from '../../../../../components/ui/Ui'
import { EvidenceLink } from '../../EvalsTab/EvidenceLink/EvidenceLink'

type Screen = FeatureDetailView['feature']['screens'][number]
type Evaluation = FeatureDetailView['feature']['evaluations'][number]
type EvaluationRun = FeatureDetailView['evaluationRuns'][number]

/** Step 1: the task's screens, each with a link that opens it for review. */
function ScreensStep(props: {
  screens: Screen[]
  opening: string | null
  onOpenPage: (route: string) => void
}) {
  return (
    <div className='flex flex-col gap-2'>
      <h4 className='text-sm font-medium'>1. Open the page and try the feature</h4>
      {props.screens.length === 0 ? (
        <p className='text-xs text-muted-foreground'>No screens linked.</p>
      ) : (
        <ul className='flex flex-col gap-2'>
          {props.screens.map((screen) => (
            <li key={screen.id} className='flex items-center justify-between gap-2'>
              <span className='text-xs'>
                <span className='font-mono text-muted-foreground'>{screen.id}</span>{' '}
                {screen.title}
              </span>
              {screen.route ? (
                <Button
                  variant='outline'
                  size='sm'
                  disabled={props.opening !== null}
                  onClick={() => props.onOpenPage(screen.route!)}
                >
                  {props.opening === screen.route
                    ? 'Starting server…'
                    : `Open ${screen.title}`}
                  <ExternalLinkIcon data-icon='inline-end' />
                </Button>
              ) : (
                <span className='text-xs text-muted-foreground'>No page link</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Step 4: the evidence the stop policy asks for, and the runs recorded so far. */
function EvidenceStep(props: {
  featureId: string
  planVersion: string
  requiredEvidence: string[]
  evaluations: Evaluation[]
  runs: EvaluationRun[]
}) {
  return (
    <div className='flex flex-col gap-2'>
      <h4 className='text-sm font-medium'>4. Review evidence</h4>
      {props.requiredEvidence.length > 0 ? (
        <ul className='flex flex-col gap-1 text-xs text-muted-foreground'>
          {props.requiredEvidence.map((evidence) => (
            <li key={evidence}>• {evidence}</li>
          ))}
        </ul>
      ) : (
        <p className='text-xs text-muted-foreground'>No evidence listed.</p>
      )}
      {props.runs.length === 0 ? (
        <p className='text-xs text-muted-foreground'>No evaluation runs recorded yet.</p>
      ) : (
        <div className='flex flex-col gap-3'>
          {props.runs.map((run) => (
            <div
              key={run.runId}
              className='flex flex-col gap-2 rounded-lg border border-border bg-muted/20 p-3'
            >
              <div className='flex flex-wrap items-center gap-2'>
                <span className='text-xs font-medium'>
                  {run.evaluationId} ·{' '}
                  {
                    props.evaluations.find(
                      (evaluation) => evaluation.id === run.evaluationId,
                    )?.title
                  }
                </span>
                <EvaluationStatusBadge status={run.result} />
                {run.planVersion !== props.planVersion ? (
                  <span className='text-xs text-muted-foreground'>
                    Earlier plan: {run.planVersion}
                  </span>
                ) : null}
              </div>
              <p className='text-xs text-muted-foreground'>
                {run.runId} · {run.evaluatedBy} ·{' '}
                {new Date(run.recordedAt).toLocaleString()}
              </p>
              {run.evidence.length > 0 ? (
                <ul className='flex flex-col gap-1'>
                  {run.evidence.map((evidence) => (
                    <li key={evidence.id}>
                      <EvidenceLink
                        evidence={evidence}
                        featureId={props.featureId}
                        runId={run.runId}
                        preview
                      />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className='text-xs text-muted-foreground'>
                  No evidence recorded for this run.
                </p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

/**
 * How to review one task: open its pages, check its acceptance criteria, run
 * its evaluations, review the evidence, then open the task.
 */
export function TaskReviewSteps(props: {
  detail: FeatureDetailView
  task: FeatureDetailView['tasks'][number]
  opening: string | null
  onOpenPage: (route: string) => void
  onOpenEvaluations: () => void
  onOpenTask: (taskId: string) => void
}) {
  const { task } = props
  const definition = props.detail.feature.tasks.find(
    (candidate) => candidate.id === task.task.id,
  )
  const acceptanceCriteria = props.detail.feature.acceptanceCriteria.filter((criterion) =>
    definition?.acceptanceCriteria.includes(criterion.id),
  )
  const screens = props.detail.feature.screens.filter((screen) =>
    definition?.screenIds.includes(screen.id),
  )
  const stopPolicy = props.detail.taskStopPolicies[task.task.id]
  const evaluations = props.detail.feature.evaluations.filter((evaluation) =>
    stopPolicy?.requiredEvaluationIds.includes(evaluation.id),
  )
  const evaluationRuns = props.detail.evaluationRuns.filter((run) =>
    evaluations.some((evaluation) => evaluation.id === run.evaluationId),
  )

  return (
    <article className='border border-border bg-card'>
      {task.state.blockedReason ? (
        <ErrorMessage
          size='sm'
          className='rounded-none border-x-0 border-t-0'
          message={`Blocked: ${task.state.blockedReason}`}
        />
      ) : null}

      <div className='grid gap-4 p-4'>
        <ScreensStep
          screens={screens}
          opening={props.opening}
          onOpenPage={props.onOpenPage}
        />

        <div className='flex flex-col gap-2'>
          <h4 className='text-sm font-medium'>2. Check these acceptance criteria</h4>
          {acceptanceCriteria.length === 0 ? (
            <p className='text-xs text-muted-foreground'>
              No acceptance criteria linked.
            </p>
          ) : (
            <ul className='flex flex-col gap-2'>
              {acceptanceCriteria.map((criterion) => (
                <li key={criterion.id} className='text-xs'>
                  <span className='font-mono text-muted-foreground'>{criterion.id}</span>{' '}
                  {criterion.description}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div className='grid gap-4 p-4'>
        <div className='flex flex-col gap-2'>
          <h4 className='text-sm font-medium'>3. Run and record these evaluations</h4>
          {evaluations.length === 0 ? (
            <p className='text-xs text-muted-foreground'>No evaluations required.</p>
          ) : (
            <ul className='flex flex-col gap-2'>
              {evaluations.map((evaluation) => (
                <li key={evaluation.id} className='text-xs'>
                  <span className='font-mono text-muted-foreground'>{evaluation.id}</span>{' '}
                  {evaluation.title}
                </li>
              ))}
            </ul>
          )}
          {evaluations.length > 0 ? (
            <Button
              variant='outline'
              size='sm'
              className='self-start'
              onClick={props.onOpenEvaluations}
            >
              Open evaluation instructions
            </Button>
          ) : null}
        </div>
        <EvidenceStep
          featureId={props.detail.feature.id}
          planVersion={props.detail.planVersion}
          requiredEvidence={stopPolicy?.requiredEvidence ?? []}
          evaluations={evaluations}
          runs={evaluationRuns}
        />
      </div>
      <div className='flex flex-wrap items-center justify-between gap-2 px-4 py-3'>
        <p className='text-sm font-medium'>
          5. Open the task to review its details and verification status.
        </p>
        <Button
          variant='outline'
          size='sm'
          onClick={() => props.onOpenTask(task.task.id)}
        >
          Open task {task.task.id}
        </Button>
      </div>
    </article>
  )
}
