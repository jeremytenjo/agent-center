import { ListTreeIcon } from 'lucide-react'
import { useSyncExternalStore } from 'react'

import { useManagerInitiatives } from '../../hooks/useHandoffs/useHandoffs'
import {
  handoffsPanelAvailable,
  openHandoffsPanel,
  subscribeHandoffsPanelHost,
} from '../../lib/handoffsPanel/handoffsPanel'
import {
  InitiativeControls,
  initiativeControlStatuses,
} from '../InitiativeControls/InitiativeControls'
import { Button } from '../ui/button'

/**
 * The person's decisions about a Manager's initiatives, shown above the
 * composer: authorize a scope version, view it in full, and pause, resume,
 * revoke, or cancel. Rendered from initiative state, not from a message, so
 * nothing writes into the thread while the Manager is working. The actions
 * run only through the desktop host. The list and each initiative come from
 * the shared handoff resources, refreshed by `handoffs-changed` events
 * (including the Manager's own tool calls in the runtime supervisor) rather
 * than polled.
 */
export function InitiativeAuthorizationCard(props: { managerConversationId: string }) {
  const list = useManagerInitiatives({
    managerConversationId: props.managerConversationId,
  })
  const panel = useSyncExternalStore(
    subscribeHandoffsPanelHost,
    handoffsPanelAvailable,
    () => false,
  )
  const open = (list.data?.initiatives ?? []).filter((initiative) =>
    initiativeControlStatuses.includes(initiative.status),
  )
  if (!open.length) return null
  return (
    <div className='flex max-h-[40%] min-h-0 shrink-0 flex-col gap-2 overflow-y-auto'>
      {open.map((initiative) => (
        <InitiativeControls
          key={initiative.id}
          initiativeId={initiative.id}
          testId='initiative-authorization-card'
          footer={
            panel ? (
              <Button
                type='button'
                size='sm'
                variant='ghost'
                onClick={() => openHandoffsPanel({})}
              >
                <ListTreeIcon data-icon='inline-start' aria-hidden />
                View handoffs
              </Button>
            ) : null
          }
        />
      ))}
    </div>
  )
}
