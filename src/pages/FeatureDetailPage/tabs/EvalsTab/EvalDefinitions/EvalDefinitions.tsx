import { Badge, EvaluationStatusBadge, Section } from '../../../../../components/ui/Ui'
import type { FeatureDetailView } from '../../../../../core/presentation/buildFeatureViews/buildFeatureViews'

export function PreReleaseDefinitions(props: {
  detail: FeatureDetailView
  isDraft: boolean
}) {
  const { detail, isDraft } = props
  const definitions = new Map(
    detail.feature.evaluations.map((evaluation) => [evaluation.id, evaluation]),
  )
  return (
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
  )
}

export function ProductionDefinitions(props: {
  detail: FeatureDetailView
  isDraft: boolean
}) {
  const { detail, isDraft } = props
  const productionDefinitions = new Map(
    detail.feature.productionEvaluations.map((evaluation) => [evaluation.id, evaluation]),
  )
  return (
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
                  {definition?.dataSource} · {definition?.measurementWindow} · reviewer{' '}
                  {definition?.reviewer}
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
  )
}
