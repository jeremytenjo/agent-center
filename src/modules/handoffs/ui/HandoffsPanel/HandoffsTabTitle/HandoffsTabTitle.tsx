import { ArrowRightLeftIcon } from 'lucide-react'
import { PanelTitle } from '../../../../../components/ui/PanelTitle/PanelTitle'

import { useHandoffOverview } from '../../../lib/useHandoffs/useHandoffs'
import { openHandoffsPanel } from '../../../lib/handoffsPanel/handoffsPanel'
import { useTabAccessibleName } from '../../../../../utils/lib/tabAccessibleName/tabAccessibleName'

/**
 * The Handoffs tab label with the project's actionable attention count: an
 * initiative awaiting authorization or a decision, or a handoff that needs
 * the person. Active, queued, and routine review work is not counted. The
 * count is the server's, over every record, and clears when the state does.
 */
export function HandoffsTabTitle() {
  const { data } = useHandoffOverview({})
  const attention = data?.summary.attention ?? 0
  const attentionText = `${attention} need${attention === 1 ? 's' : ''} your attention`
  useTabAccessibleName({ name: attention > 0 ? `Handoffs ${attentionText}` : null })
  return (
    <PanelTitle icon={ArrowRightLeftIcon} label='Handoffs'>
      {attention > 0 ? (
        // The tab's name carries the count; a control inside a tab would be
        // nested interaction. The panel's Attention filter is the keyboard path.
        <span
          aria-hidden='true'
          data-testid='handoffs-attention-count'
          className='inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-warning/20 px-1 text-[10px] font-medium text-warning tabular-nums'
          title={attentionText}
          onPointerDown={(event) => event.stopPropagation()}
          onClick={(event) => {
            event.stopPropagation()
            openHandoffsPanel({ filter: 'attention' })
          }}
        >
          {/* The space separates the count from the label in the tab's text. */}
          {` ${attention}`}
        </span>
      ) : null}
    </PanelTitle>
  )
}
