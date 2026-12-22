import type { ConversationItem } from '../useConversation/useConversation'

/** The image a conversation item shows, if any: a viewed, generated or attached image. */
export const conversationItemImage = (item: ConversationItem): string | null => {
  if (item.type === 'imageView') return item.path ?? null
  if (item.type === 'imageGeneration')
    return (
      item.savedPath ??
      item.path ??
      item.result?.path ??
      item.result?.url ??
      item.url ??
      null
    )
  const imagePart = (item.content ?? []).find(
    (part) => part.type === 'image' || part.type === 'localImage',
  )
  return imagePart?.url ?? imagePart?.path ?? item.url ?? item.path ?? null
}
