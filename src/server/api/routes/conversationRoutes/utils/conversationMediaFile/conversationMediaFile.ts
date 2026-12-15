import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, relative } from 'node:path'

import { featureAgentWorktreePath } from '../../../../../../core/agents/agentWorktrees/agentWorktrees'
import { changedMedia } from '../../../../../../lib/changedMedia/changedMedia'

/**
 * A media file a conversation's agent changed, read from the conversation's
 * worktree first and then the repository root. Only media paths that resolve
 * inside one of those roots are served, so the route cannot read other files.
 */
export async function conversationMediaFile(props: {
  root: string
  conversationId: string
  agentWorktree?: boolean
  path: string
}): Promise<{ file: { path: string; contentType: string } | null }> {
  const { contentType } = changedMedia({ path: props.path })
  if (!contentType || isAbsolute(props.path)) return { file: null }
  const bases = [
    ...(props.agentWorktree !== false
      ? [
          featureAgentWorktreePath({
            root: props.root,
            featureId: 'conversations',
            agentId: props.conversationId,
          }),
        ]
      : []),
    props.root,
  ]
  const found = await Promise.all(
    bases.map(async (base) => {
      const realBase = await realpath(base).catch(() => null)
      const realFile = await realpath(join(base, props.path)).catch(() => null)
      if (!realBase || !realFile) return null
      const inside = relative(realBase, realFile)
      if (!inside || inside.startsWith('..') || isAbsolute(inside)) return null
      const info = await stat(realFile).catch(() => null)
      return info?.isFile() ? realFile : null
    }),
  )
  const path = found.find((candidate): candidate is string => Boolean(candidate))
  return { file: path ? { path, contentType } : null }
}
