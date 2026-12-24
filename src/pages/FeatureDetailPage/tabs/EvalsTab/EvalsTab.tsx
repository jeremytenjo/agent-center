import { Section } from '../../../../components/ui/Ui'
import type { FeatureDetailView } from '../../../../core/presentation/buildFeatureViews/buildFeatureViews'
import {
  PreReleaseDefinitions,
  ProductionDefinitions,
} from './EvalDefinitions/EvalDefinitions'
import { EvaluationRunsSection } from './EvalRuns/EvalRuns'
import { RegressionCasesSection } from './RegressionCases/RegressionCases'

export function EvalsTab(props: { detail: FeatureDetailView; onRefresh: () => void }) {
  const detail = props.detail
  const isDraft = detail.summary.status === 'draft'

  return (
    <div className='flex flex-col gap-4'>
      <div className='grid gap-4 lg:grid-cols-2'>
        <PreReleaseDefinitions detail={detail} isDraft={isDraft} />

        <ProductionDefinitions detail={detail} isDraft={isDraft} />
      </div>

      {detail.summary.status !== 'draft' ? (
        <>
          <EvaluationRunsSection detail={detail} />

          <RegressionCasesSection detail={detail} />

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
