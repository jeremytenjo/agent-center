import {
  listConversationContext,
  redactActivityText,
} from '../../../../../../../core/activity/conversationContext/conversationContext'
import { contentError } from '../../../contentRepository/utils/contentFiles'
import type { EvidenceContext } from '../evidenceContext/evidenceContext'
import { captureConversation } from '../collectKnowledgeFacts/collectKnowledgeFacts'

/** Adds the first eight preserved messages of each cited conversation. */
export function addConversationFacts(context: EvidenceContext): void {
  const capture = (ref: { id: string; featureId?: string }) =>
    captureConversation({ context, ref })
  const { project, conversationSources, facts, limitations } = context
  let messageIndex = 0
  const seenConversations = new Set<string>()
  for (const { id, featureId, selected } of conversationSources) {
    const key = JSON.stringify([featureId ?? '', id])
    if (seenConversations.has(key)) continue
    seenConversations.add(key)
    if (capture({ id, featureId }).deleted) {
      if (selected)
        contentError({ message: 'The selected conversation was permanently deleted.' })
      limitations.add('Deleted conversation evidence is unavailable.')
      continue
    }
    const detail = listConversationContext({
      project: project,
      conversationId: id,
      featureId,
      limit: 9,
    })
    if (!detail.messages.length) {
      if (selected)
        contentError({
          message: 'No preserved messages are available for this conversation scope.',
        })
      limitations.add('A conversation has no preserved messages.')
      continue
    }
    if (detail.messages.length > 8)
      limitations.add(
        'Conversation evidence includes only the first eight preserved messages.',
      )
    detail.messages.slice(0, 8).forEach((message) =>
      facts.push({
        id: 'message:' + messageIndex++,
        kind: 'knowledge',
        provenance: message.role === 'user' ? 'explicit-request' : 'proposed',
        completeness: detail.completeness.status,
        text: redactActivityText({ text: message.text }).text.slice(0, 1000),
      }),
    )
  }
}
