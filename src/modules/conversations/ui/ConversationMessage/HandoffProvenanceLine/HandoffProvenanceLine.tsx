import { ArrowUpRightIcon, WorkflowIcon } from 'lucide-react'

import type { HandoffProvenance } from '@agent-center/modules/handoffs/lib/handoffProvenance/handoffProvenance'
import {
  writeAgentCenterParams,
  writeAgentConversationParam,
} from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { Button } from '@agent-center/components/ui/button'

/**
 * Marks a message Agent Center delivered for a handoff, so it never reads as
 * something the person typed, and links to the other side of the exchange.
 */
export function HandoffProvenanceLine(props: { provenance: HandoffProvenance }) {
  const { provenance } = props
  return (
    <div className='mb-1.5 flex min-w-0 flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground'>
      <WorkflowIcon aria-hidden className='size-3 shrink-0' />
      <span className='min-w-0 truncate' data-testid='handoff-provenance'>
        {provenance.label}
      </span>
      {provenance.conversationId ? (
        <Button
          type='button'
          variant='link'
          size='sm'
          className='h-auto gap-0.5 p-0 text-[11px]'
          onClick={() => {
            writeAgentCenterParams({ featureId: null, agentId: null }, { replace: true })
            writeAgentConversationParam({ conversationId: provenance.conversationId! })
          }}
        >
          {provenance.linkLabel ?? 'Open conversation'}
          <ArrowUpRightIcon aria-hidden className='size-3' />
        </Button>
      ) : null}
    </div>
  )
}
