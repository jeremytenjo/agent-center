import { changedMedia } from '../../../../lib/changedMedia/changedMedia'
import { apiUrl } from '../../../../utils/api'

/** Where a thread's changed files are read from: a conversation or a feature agent. */
export type ChangedFilesSource = {
  conversationId?: string
  featureId?: string
  agentId?: string | null
}

/**
 * The URL that serves a changed media file from the agent's workspace, or null
 * when the file is not media, was deleted, or the thread has no workspace.
 */
export function changedMediaSrc(props: {
  path: string
  kind?: string
  source?: ChangedFilesSource
}): { src: string | null } {
  if (props.kind === 'D' || !changedMedia({ path: props.path }).kind) return { src: null }
  const path = encodeURIComponent(props.path)
  if (props.source?.conversationId)
    return {
      src: apiUrl(
        `/api/agent-conversations/${encodeURIComponent(props.source.conversationId)}/files?path=${path}`,
      ),
    }
  if (props.source?.featureId && props.source.agentId)
    return {
      src: apiUrl(
        `/api/features/${encodeURIComponent(props.source.featureId)}/chat-agents/${encodeURIComponent(props.source.agentId)}/image?path=${path}`,
      ),
    }
  return { src: null }
}
