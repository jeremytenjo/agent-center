import { ArrowRightLeftIcon } from 'lucide-react'

import { useHandoffOverview } from '../../../hooks/useHandoffs/useHandoffs'
import { openHandoffsPanel } from '../../../lib/handoffsPanel/handoffsPanel'

/**
 * The Handoffs tab label with the project's actionable attention count: an
 * initiative awaiting authorization or a decision, or a handoff that needs
 * the person. Active, queued, and routine review work is not counted. The
 * count is the server's, over every record, and clears when the state does.
 */
export function HandoffsTabTitle() {
  const { data } = useHandoffOverview({})
  const attention = data?.summary.attention ?? 0
  return (
    <span className='inline-flex items-center gap-2'>
      <ArrowRightLeftIcon aria-hidden='true' className='size-3.5' />
      Handoffs
      {attention > 0 ? (
        <span
          role='button'
          tabIndex={-1}
          data-testid='handoffs-attention-count'
          className='inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-warning/20 px-1 text-[10px] font-medium text-warning tabular-nums'
          title={`${attention} need${attention === 1 ? 's' : ''} your attention`}
          aria-label={`${attention} need${attention === 1 ? 's' : ''} your attention`}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            openHandoffsPanel({ filter: 'attention' })
          }}
        >
          {attention}
        </span>
      ) : null}
    </span>
  )
}
