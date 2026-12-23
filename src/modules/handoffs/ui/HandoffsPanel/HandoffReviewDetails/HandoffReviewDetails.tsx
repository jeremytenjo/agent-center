import type { HandoffReview } from '../../../../../schemas/handoffReview.schema'
import { StatusText } from '../StatusText/StatusText'
import type { Tone } from '../../../../../components/ui/Ui'

const criterionTone: Record<HandoffReview['criteria'][number]['status'], Tone> = {
  met: 'good',
  not_met: 'bad',
  unverified: 'warn',
}

const sourceLabel: Record<string, string> = {
  agent_reported: 'agent reported',
  runtime_observed: 'runtime observed',
  repository_derived: 'repository derived',
  manager_inspected: 'Manager inspected',
  none: 'no evidence',
}

function Items(props: { title: string; items: string[] }) {
  if (!props.items.length) return null
  return (
    <div className='flex flex-col gap-0.5'>
      <span className='font-medium'>{props.title}</span>
      <ul className='flex list-disc flex-col gap-0.5 pl-4 text-muted-foreground'>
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
 * The Manager's structured evaluation of one attempt: each criterion with
 * the source of its judgement, deficiencies, verification gaps, and required
 * corrections. It is the Manager's assessment, apart from the agent's report
 * and from Agent Center's runtime evidence.
 */
export function HandoffReviewDetails(props: { review: HandoffReview }) {
  const { review } = props
  return (
    <div className='flex flex-col gap-1' data-testid='handoff-review-details'>
      {review.criteria.length ? (
        <ul className='flex flex-col gap-0.5'>
          {review.criteria.map((criterion, index) => (
            <li key={index} className='flex min-w-0 flex-wrap items-center gap-x-1.5'>
              <StatusText
                label={criterion.status.replaceAll('_', ' ')}
                tone={criterionTone[criterion.status]}
                className='shrink-0'
              />
              <span className='text-pretty [overflow-wrap:anywhere]'>
                {criterion.criterion}
              </span>
              {criterion.source || criterion.evidence ? (
                <span className='text-pretty text-muted-foreground'>
                  (
                  {[
                    criterion.source ? sourceLabel[criterion.source] : null,
                    criterion.evidence,
                  ]
                    .filter(Boolean)
                    .join(': ')}
                  )
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <Items title='Deficiencies' items={review.deficiencies} />
      <Items title='Verification gaps' items={review.verificationGaps} />
      <Items title='Required corrections' items={review.requiredCorrections} />
    </div>
  )
}
