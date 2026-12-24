import { Badge, Section } from '../../../../../components/ui/Ui'
import { Button } from '../../../../../components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '../../../../../components/ui/collapsible'
import type { FeatureDetailView } from '../../../../../core/presentation/buildFeatureViews/buildFeatureViews'
import { EvidenceLink } from '../EvidenceLink/EvidenceLink'

type RegressionCase = FeatureDetailView['regressionCases'][number]

function RegressionCaseItem(props: { item: RegressionCase }) {
  const { item } = props
  return (
    <Collapsible className='rounded-lg border border-border'>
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
          {item.gitRevision ? <Badge tone='neutral'>git {item.gitRevision}</Badge> : null}
        </div>
        <div className='mt-2 grid gap-3 lg:grid-cols-2'>
          <div>
            <h3 className='text-xs font-medium text-muted-foreground'>
              Expected behavior
            </h3>
            <p className='text-sm'>{item.expectedBehavior}</p>
          </div>
          <div>
            <h3 className='text-xs font-medium text-muted-foreground'>Source run</h3>
            <p className='font-mono text-xs'>{item.sourceRunId}</p>
            <p className='text-xs text-muted-foreground'>
              Evaluation {item.evaluationId} · promoted by {item.promotedBy}
            </p>
          </div>
        </div>
        {item.findings.length > 0 ? (
          <div className='mt-3 flex flex-col gap-1'>
            <h3 className='text-xs font-medium text-muted-foreground'>Findings</h3>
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
            <h3 className='text-xs font-medium text-muted-foreground'>Evidence</h3>
            {item.evidence.map((evidence) => (
              <EvidenceLink evidence={evidence} key={evidence.id} />
            ))}
          </div>
        ) : null}
        {item.replay ? (
          <div className='mt-3'>
            <h3 className='text-xs font-medium text-muted-foreground'>Replay</h3>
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
            No replay command is recorded; this case is not executable in CI.
          </p>
        )}
        {item.notes ? (
          <p className='mt-2 text-xs text-muted-foreground'>{item.notes}</p>
        ) : null}
      </CollapsibleContent>
    </Collapsible>
  )
}

export function RegressionCasesSection(props: { detail: FeatureDetailView }) {
  const { detail } = props
  return (
    <Section
      title='Regression cases'
      action={<Badge>{detail.regressionCases.length} promoted</Badge>}
    >
      {detail.regressionCases.length === 0 ? (
        <p className='text-sm text-muted-foreground'>
          No failing or inconclusive runs have been promoted. Use{' '}
          <span className='font-mono text-xs'>ac eval promote</span> to freeze a run as a
          durable regression case.
        </p>
      ) : (
        <div className='flex flex-col gap-2'>
          {detail.regressionCases.map((item) => (
            <RegressionCaseItem key={item.caseId} item={item} />
          ))}
        </div>
      )}
    </Section>
  )
}
