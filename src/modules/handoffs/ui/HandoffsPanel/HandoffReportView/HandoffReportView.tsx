import type { HandoffReport } from '@agent-center/schemas/handoff.schema'
import { MessageText } from '@agent-center/modules/conversations/ui/ConversationMessage/ConversationMessage'
import { StatusText } from '../StatusText/StatusText'
import type { Tone } from '@agent-center/components/ui/Ui'

const outcomeTone: Record<HandoffReport['outcome'], Tone> = {
  completed: 'good',
  partial: 'warn',
  blocked: 'warn',
  failed: 'bad',
}

const criterionTone = { met: 'good', not_met: 'bad', unverified: 'neutral' } as const
const testTone = { passed: 'good', failed: 'bad', not_run: 'neutral' } as const

function Items(props: { title: string; items: string[] }) {
  if (!props.items.length) return null
  return (
    <div className='flex flex-col gap-0.5'>
      <div className='text-[11px] font-medium'>{props.title}</div>
      <ul className='flex list-disc flex-col gap-0.5 pl-4 text-[11px] text-muted-foreground'>
        {props.items.map((item, index) => (
          <li key={index} className='text-pretty [overflow-wrap:anywhere]'>
            {item}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * An implementation report as the agent submitted it. Everything here is the
 * agent's own account: its test results and criteria are reported, not
 * verified, and the label says so.
 */
export function HandoffReportView(props: { report: HandoffReport; compact?: boolean }) {
  const { report } = props
  return (
    <div className='flex min-w-0 flex-col gap-2' data-testid='handoff-report'>
      <div className='flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px]'>
        <StatusText
          label={`Reported ${report.outcome}`}
          tone={outcomeTone[report.outcome]}
          className='font-medium'
        />
        <span className='text-muted-foreground'>
          Reported by the implementation agent; not verified by Agent Center.
        </span>
      </div>
      <div className='text-xs'>
        <MessageText text={report.summary} featureId='' agentId={null} />
      </div>
      {report.acceptanceCriteria.length ? (
        <div className='flex flex-col gap-0.5'>
          <div className='text-[11px] font-medium'>Acceptance criteria (reported)</div>
          <ul className='flex flex-col gap-0.5 text-[11px]'>
            {report.acceptanceCriteria.map((criterion, index) => (
              <li key={index} className='flex min-w-0 flex-col'>
                <StatusText
                  label={`${criterion.status.replace('_', ' ')}: ${criterion.criterion}`}
                  tone={criterionTone[criterion.status]}
                />
                {criterion.evidence && !props.compact ? (
                  <span className='pl-3 text-muted-foreground [overflow-wrap:anywhere]'>
                    {criterion.evidence}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {report.tests.length ? (
        <div className='flex flex-col gap-0.5'>
          <div className='text-[11px] font-medium'>Tests (reported)</div>
          <ul className='flex flex-col gap-0.5 text-[11px]'>
            {report.tests.map((check, index) => (
              <li key={index} className='flex min-w-0 flex-col'>
                <StatusText
                  label={`${check.result.replace('_', ' ')}: ${check.command}`}
                  tone={testTone[check.result]}
                />
                {check.details && !props.compact ? (
                  <span className='pl-3 text-muted-foreground [overflow-wrap:anywhere]'>
                    {check.details}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <Items title='Blockers' items={report.blockers} />
      <Items title='Limitations' items={report.limitations} />
      {props.compact ? (
        report.filesChanged.length ? (
          <div className='text-[11px] text-muted-foreground'>
            {report.filesChanged.length} file{report.filesChanged.length === 1 ? '' : 's'}{' '}
            changed (reported)
          </div>
        ) : null
      ) : (
        <>
          <Items title='Requirements addressed' items={report.requirementsAddressed} />
          <Items title='Changes' items={report.changes} />
          <Items title='Files changed (reported)' items={report.filesChanged} />
          <Items title='Decisions' items={report.decisions} />
          <Items title='Deviations' items={report.deviations} />
          <Items title='Artifacts (reported)' items={report.artifacts} />
          <Items title='Recommended next actions' items={report.nextActions} />
        </>
      )}
    </div>
  )
}
