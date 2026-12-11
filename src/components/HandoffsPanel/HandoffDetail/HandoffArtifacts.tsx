import type { HandoffView } from '../../../schemas/handoffView.schema'

function PathList(props: { paths: string[] }) {
  return (
    <ul className='flex flex-col gap-0.5 font-mono text-[11px] text-muted-foreground'>
      {props.paths.map((path) => (
        <li key={path} className='truncate' title={path}>
          {path}
        </li>
      ))}
    </ul>
  )
}

const turnOutcomeLabel: Record<string, string> = {
  completed: 'The turn completed.',
  no_report: 'The turn ended without a report.',
  interrupted: 'The turn was interrupted.',
  failed: 'The turn failed.',
}

/**
 * The work each attempt left behind, in two clearly separate sources: what
 * the implementation agent reported (files, tests, artifacts) and what Agent
 * Center recorded itself (files the runtime saw change, how the turn ended,
 * the workspace it ran in). Reported paths are names, not proof that files
 * exist, and nothing here opens or runs artifact content.
 */
export function HandoffArtifacts(props: { view: HandoffView }) {
  const { view } = props
  const attempts = view.runs
    .map((run, index) => ({
      run,
      attempt: index + 1,
      report: view.reports.find((item) => item.runId === run.id) ?? null,
      evidence: view.evidence?.[run.id] ?? null,
    }))
    .filter((entry) => entry.report || entry.evidence || entry.run.workspaceBranch)
    .reverse()
  if (!attempts.length)
    return (
      <p className='text-xs text-muted-foreground' data-testid='handoff-artifacts'>
        No artifacts yet. They appear when an attempt finishes.
      </p>
    )
  return (
    <div className='flex min-w-0 flex-col gap-3' data-testid='handoff-artifacts'>
      {attempts.map(({ run, attempt, report, evidence }) => (
        <section
          key={run.id}
          className='flex min-w-0 flex-col gap-2 border-b border-border/60 pb-3 last:border-b-0'
        >
          <div className='text-xs font-semibold'>
            Attempt {attempt} · Revision {run.revision}
          </div>
          <div className='flex min-w-0 flex-col gap-1'>
            <div className='text-[11px] font-medium'>
              Reported by the implementation agent
            </div>
            {report ? (
              <>
                <div className='text-[11px] text-muted-foreground'>
                  {report.filesChanged.length} file
                  {report.filesChanged.length === 1 ? '' : 's'} changed
                </div>
                <PathList paths={report.filesChanged} />
                {report.tests.length ? (
                  <ul className='flex flex-col gap-0.5 text-[11px] text-muted-foreground'>
                    {report.tests.map((check, index) => (
                      <li key={index} className='[overflow-wrap:anywhere]'>
                        Test {check.result.replace('_', ' ')}: {check.command}
                      </li>
                    ))}
                  </ul>
                ) : null}
                {report.artifacts.length ? (
                  <ul className='flex flex-col gap-0.5 text-[11px] text-muted-foreground'>
                    {report.artifacts.map((artifact, index) => (
                      <li key={index} className='[overflow-wrap:anywhere]'>
                        {artifact}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </>
            ) : (
              <p className='text-[11px] text-muted-foreground'>
                No report for this attempt.
              </p>
            )}
          </div>
          <div className='flex min-w-0 flex-col gap-1'>
            <div className='text-[11px] font-medium'>Recorded by Agent Center</div>
            {evidence ? (
              <>
                <div className='text-[11px] text-muted-foreground'>
                  {turnOutcomeLabel[evidence.turnOutcome] ?? evidence.turnOutcome}{' '}
                  {evidence.changedFiles.length
                    ? `The runtime saw ${evidence.changedFiles.length} file${evidence.changedFiles.length === 1 ? '' : 's'} change.`
                    : 'The runtime saw no file changes.'}
                </div>
                <PathList paths={evidence.changedFiles} />
                {evidence.runtimeError ? (
                  <p className='text-[11px] text-pretty text-destructive [overflow-wrap:anywhere]'>
                    {evidence.runtimeError}
                  </p>
                ) : null}
              </>
            ) : (
              <p className='text-[11px] text-muted-foreground'>
                {['reserved', 'running'].includes(run.status)
                  ? 'Recorded when the attempt finishes.'
                  : 'Nothing recorded for this attempt.'}
              </p>
            )}
            {run.workspaceBranch ? (
              <div className='truncate text-[11px] text-muted-foreground'>
                Ran on branch <span className='font-mono'>{run.workspaceBranch}</span>
              </div>
            ) : null}
          </div>
        </section>
      ))}
    </div>
  )
}
