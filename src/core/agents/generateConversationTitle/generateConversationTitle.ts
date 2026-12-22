import {
  cleanGeneratedTitle,
  conversationTitlePrompt,
} from '../../../modules/conversations/core/conversationTitle/conversationTitle'
import { readAgentModelSettings } from '../agentModelSettings/agentModelSettings'
import { runModelPrompt } from '../runModelPrompt/runModelPrompt'

/**
 * A short title that says what a conversation's first message asks for. It
 * uses the model and effort chosen for commit messages, the setting for quick
 * generated text, so naming a chat stays fast and cheap.
 */
export async function generateConversationTitle(props: {
  root: string
  message: string
  attachments?: { name: string }[]
}): Promise<{ title: string | undefined }> {
  const { settings } = await readAgentModelSettings({ root: props.root })
  const { text } = await runModelPrompt({
    root: props.root,
    modelId: settings.commitMessageModelId ?? settings.defaultModelId,
    effort: settings.commitMessageEffort ?? '',
    prompt: conversationTitlePrompt({
      message: props.message,
      ...(props.attachments ? { attachments: props.attachments } : {}),
    }),
  })
  return { title: cleanGeneratedTitle({ text }) }
}
