import { listConversationContext } from '../../../../../core/activity/conversationContext/conversationContext'
import type { ActivityProject } from '../../../../../core/activity/projectActivity/projectActivity'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { evaluateConversation } from '../discoverContentOpportunities/conversationOpportunities/conversationOpportunities'
import { contentError } from '../contentRepository/utils/contentFiles'

const maxBriefCharacters = 400_000
const maxMessageCharacters = 12_000

/**
 * A Markdown brief of one tracked conversation for a content agent: its title,
 * source and timeline, then the preserved messages in order. Messages were
 * redacted when they were recorded. Long conversations keep their earliest
 * messages and say how many were left out.
 */
export function buildConversationBrief(props: {
  project: ActivityProject
  conversationId: string
  featureId?: string
}): { title: string; sourceLabel: string; messages: number; markdown: string } {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const conversation = evaluateConversation({
    database,
    projectId: props.project.projectId,
    featureScope: props.featureId ?? '',
    conversationId: props.conversationId,
  })
  if (!conversation)
    contentError({ message: 'This conversation has no preserved messages.' })
  const title = conversation.title ?? 'Untitled conversation'
  const sections: string[] = []
  let length = 0
  let included = 0
  let after: Parameters<typeof listConversationContext>[0]['after']
  page: while (true) {
    const { messages } = listConversationContext({
      project: props.project,
      conversationId: props.conversationId,
      featureId: props.featureId,
      after,
      limit: 500,
    })
    for (const message of messages) {
      const text =
        message.text.length > maxMessageCharacters
          ? message.text.slice(0, maxMessageCharacters) + '\n\n[Message shortened]'
          : message.text
      const section = `### ${message.role === 'user' ? 'User' : 'Agent'} · ${message.occurredAt}\n\n${text.trim()}\n`
      if (length + section.length > maxBriefCharacters) break page
      sections.push(section)
      length += section.length
      included += 1
    }
    const last = messages.at(-1)
    if (messages.length < 500 || !last) break
    after = {
      occurredAt: last.occurredAt,
      ordinal: last.ordinal,
      sourceId: last.sourceId,
    }
  }
  const omitted = conversation.messages - included
  const markdown = [
    `# ${title}`,
    '',
    `- Source: ${conversation.sourceLabel}`,
    ...(conversation.featureId ? [`- Feature: ${conversation.featureId}`] : []),
    `- Messages: ${conversation.messages}`,
    `- Last activity: ${conversation.lastActivityAt}`,
    '',
    '## Transcript',
    '',
    ...sections,
    ...(omitted > 0
      ? [
          `_${omitted} later ${omitted === 1 ? 'message was' : 'messages were'} left out to keep this brief bounded._`,
        ]
      : []),
  ].join('\n')
  return {
    title,
    sourceLabel: conversation.sourceLabel,
    messages: conversation.messages,
    markdown,
  }
}
