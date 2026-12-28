import { projectDataDirectory } from '../../../../../../core/storage/projectDataDirectory/projectDataDirectory'
import type { RuntimeActivity } from '../../../../runtimeActivity/runtimeActivity'
import type { sendConversationTurn } from '../../sendConversationTurn'
import { type ConversationRunnerState } from '../../../conversationRunnerState/conversationRunnerState'
import { appendAgentConversationMessages } from '../../../../../../core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import {
  decodeInlineAttachment,
  moveStagedAttachment,
  validateAttachmentName,
} from '../../../../attachments/attachments'
import { join } from 'node:path'
import { mkdir, writeFile, rm } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { updateAgentConversation } from '../../../../../../core/agents/agentConversations/agentConversations'

/**
 * Saves a message's attachments under the conversation and appends the
 * person's message, naming an untitled conversation first. Saved files are
 * removed again when the message cannot be recorded.
 */
export async function recordUserTurn(props: {
  state: Pick<ConversationRunnerState, 'props' | 'enqueueSettle'>
  args: Parameters<typeof sendConversationTurn>[1]
  message: string
  derivedTitle?: string
  activity: RuntimeActivity
}): Promise<{
  attachments: { id: string; name: string; path: string }[]
  directory: string
}> {
  const { args, message, derivedTitle, activity } = props
  const { enqueueSettle } = props.state
  const root = props.state.props.root
  const attachments: { id: string; name: string; path: string }[] = []
  const incoming = args.attachments ?? []
  const directory = join(
    projectDataDirectory({ root: root }),
    'conversation-attachments',
    args.conversationId,
  )
  try {
    if (incoming.length) await mkdir(directory, { recursive: true, mode: 0o700 })
    for (const item of incoming) {
      const id = randomUUID()
      const path = join(directory, id)
      if ('uploadId' in item) {
        validateAttachmentName(item.name)
        await moveStagedAttachment({ root, uploadId: item.uploadId, destination: path })
        attachments.push({ id, name: item.name, path })
      } else {
        const decoded = decodeInlineAttachment({ attachment: item })
        await writeFile(path, decoded.data, { mode: 0o600, flag: 'wx' })
        attachments.push({ id, name: decoded.name, path })
      }
    }
    await enqueueSettle(async () => {
      if (derivedTitle)
        await updateAgentConversation({
          root: root,
          id: args.conversationId,
          input: { title: derivedTitle },
        })
      await appendAgentConversationMessages({
        root: root,
        id: args.conversationId,
        activitySession: activity.session(),
        messages: [
          {
            role: 'user',
            text: message,
            attachments: attachments.map(({ id, name }) => ({ id, name })),
            ...(args.handoff ? { handoff: args.handoff } : {}),
          },
        ],
      })
    })
  } catch (error) {
    await Promise.all(attachments.map((file) => rm(file.path, { force: true })))
    throw error
  }
  return { attachments, directory }
}
