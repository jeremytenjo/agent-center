import type { Route } from '../../../routeContext/routeContext'
import { sendJson } from '../../../http/http'
import { getAgentConversation } from '../../../../../core/agents/agentConversations/agentConversations'
import { ensureAgentWorktree } from '../../../../../core/agents/agentWorktrees/agentWorktrees'
import { loadFeatureBundle } from '../../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { readFeatureAgents } from '../../../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { resolveAgentRuntimeRoot } from '../../../../../core/agents/agentRuntimeRoot/resolveAgentRuntimeRoot'

export const conversationPreviewRoutes: Route[] = [
  {
    method: 'GET',
    path: /^\/api\/previews\/(conversation|feature)\/([A-Za-z0-9-]+)(?:\/([A-Za-z0-9-]+))?$/,
    handle: async ({ response, previews, match: previewRoute }) => {
      const [, kind, first, second] = previewRoute
      sendJson({
        response,
        status: 200,
        body: await previews.status({ key: `${kind}:${first}:${second ?? ''}` }),
      })
    },
  },
  {
    method: 'POST',
    path: /^\/api\/previews\/(conversation|feature)\/([A-Za-z0-9-]+)(?:\/([A-Za-z0-9-]+))?$/,
    handle: async ({ response, options, previews, match: previewRoute }) => {
      const [, kind, first, second] = previewRoute
      let workspace = options.root
      let label = 'Agent'
      if (kind === 'conversation' && !second) {
        const conversation = await getAgentConversation({
          root: options.root,
          id: first,
        })
        label = conversation.title ?? conversation.typeName
        if (conversation.agentWorktree !== false)
          workspace = (
            await ensureAgentWorktree({
              root: options.root,
              featureId: 'conversations',
              agentId: first,
            })
          ).path
      } else if (kind === 'feature' && second) {
        const bundle = await loadFeatureBundle({ root: options.root, featureId: first })
        const agent = readFeatureAgents({ state: bundle.state }).agents.find(
          (candidate) => candidate.id === second,
        )
        if (!agent) throw new Error('Agent not found.')
        label = agent.name
        workspace = (
          await resolveAgentRuntimeRoot({ root: options.root, featureId: first, agent })
        ).root
      } else throw new Error('Invalid preview identity.')
      const preview = await previews.start({
        key: `${kind}:${first}:${second ?? ''}`,
        root: workspace,
        projectRoot: options.root,
        label,
      })
      sendJson({
        response,
        status: 200,
        body: { port: preview.port, error: preview.error ?? null },
      })
    },
  },
]
