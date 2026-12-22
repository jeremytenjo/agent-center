import { conversationHandoffMarkerSchema } from '@agent-center/schemas/handoff.schema'

export type HandoffProvenance = {
  /** Who sent the message and why, in plain words. */
  label: string
  /** The other conversation in the exchange, when there is one to open. */
  conversationId?: string
  linkLabel?: string
}

/**
 * How a message Agent Center delivered between conversations reads in the
 * thread: instructions from the Manager, a report from an implementation
 * conversation, or handoff notices. Messages without a valid marker have none.
 */
export function handoffProvenance(props: { marker: unknown }): {
  provenance: HandoffProvenance | null
} {
  if (!props.marker) return { provenance: null }
  const parsed = conversationHandoffMarkerSchema.safeParse(props.marker)
  if (!parsed.success) return { provenance: null }
  const marker = parsed.data
  switch (marker.kind) {
    case 'instructions':
      return {
        provenance: {
          label: `Handoff from the Manager · ${marker.handoffTitle} (revision ${marker.revision})`,
          conversationId: marker.managerConversationId,
          linkLabel: 'Open Manager',
        },
      }
    case 'report_request':
      return {
        provenance: {
          label: `Agent Center asked for the report on ${marker.handoffTitle}`,
          conversationId: marker.managerConversationId,
          linkLabel: 'Open Manager',
        },
      }
    case 'report':
    case 'failure':
      return {
        provenance: {
          label: `${marker.kind === 'report' ? 'Implementation report' : 'Handoff run ended without a report'} · ${marker.handoffTitle} (${marker.outcome.replace(/_/g, ' ')})`,
          conversationId: marker.implementationConversationId,
          linkLabel: 'Open implementation',
        },
      }
    case 'clarification_request':
      return {
        provenance: {
          label:
            marker.stage === 'decision'
              ? `Your decision on a question about ${marker.handoffTitle}, for the Manager to act on`
              : `Question from the implementation agent · ${marker.handoffTitle} (revision ${marker.revision})`,
          conversationId: marker.implementationConversationId,
          linkLabel: 'Open implementation',
        },
      }
    case 'clarification_response':
      return {
        provenance: {
          label: `Answer from the Manager${marker.decided ? ', following your decision' : ''} · ${marker.handoffTitle}`,
          conversationId: marker.managerConversationId,
          linkLabel: 'Open Manager',
        },
      }
    case 'notices': {
      const conversationId = marker.items.find(
        (item) => item.conversationId,
      )?.conversationId
      return {
        provenance: {
          label: 'Handoff updates from Agent Center',
          ...(conversationId ? { conversationId, linkLabel: 'Open conversation' } : {}),
        },
      }
    }
  }
}
