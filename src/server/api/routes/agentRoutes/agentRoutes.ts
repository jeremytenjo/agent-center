import { z } from 'zod'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { loadFeatureBundle } from '../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import {
  listFeatureEntries,
  listFeatures,
} from '../../../../core/features/listFeatures/listFeatures'
import { searchMatchIndex } from '../../../../utils/lib/searchText/searchText'
import { readFeatureAgents } from '../../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import {
  listNotifications,
  notificationScopeSchema,
  setNotificationsArchived,
  setNotificationsRead,
  syncAgentActivityNotifications,
  type NotificationScope,
} from '../../../../core/agents/notifications/notifications'
import { syncMergeReviews } from '../../../../core/agents/mergeReview/syncMergeReviews/syncMergeReviews'
import { listAgentConversations } from '../../../../core/agents/agentConversations/agentConversations'
import { readWorkspaceQueue } from '../../../agents/runtimeRecovery/utils/workspaceCoordination/utils/workspaceQueue/workspaceQueue'
import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'
import {
  inboxConversations,
  inboxFeature,
  inboxRuns,
} from './utils/agentInbox/agentInbox'

const notificationArchiveBodySchema = z
  .object({
    action: z.enum(['archive', 'restore']),
    ids: z.array(z.string().min(1).max(80)).max(200).optional(),
    scope: notificationScopeSchema,
    includeArchived: z.boolean().optional(),
  })
  .strict()

const notificationReadBodySchema = z
  .object({
    ids: z.array(z.string().min(1).max(80)).max(200).optional(),
    scope: notificationScopeSchema,
    includeArchived: z.boolean().optional(),
  })
  .strict()

const notificationSyncBodySchema = z
  .object({
    scope: notificationScopeSchema.optional(),
    includeArchived: z.boolean().optional(),
  })
  .strict()

function parseNotificationScope(props: {
  kind?: string | null
  featureId?: string | null
  agentId?: string | null
}): NotificationScope {
  const kind = props.kind?.trim() || 'global'
  const candidate =
    kind === 'global'
      ? { kind: 'global' as const }
      : kind === 'feature'
        ? { kind: 'feature' as const, featureId: props.featureId ?? '' }
        : kind === 'agent'
          ? {
              kind: 'agent' as const,
              featureId: props.featureId ?? '',
              agentId: props.agentId ?? '',
            }
          : undefined
  const parsed = notificationScopeSchema.safeParse(candidate)
  if (!parsed.success) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Choose a global, feature, or agent notification scope.',
    })
  }
  return parsed.data
}

export const agentRoutes: Route[] = [
  {
    method: 'POST',
    path: '/api/agents/search',
    handle: async ({ request, response, options, runner }) => {
      const parsed = z
        .object({
          query: z.string().trim().min(2).max(200),
          featureId: z.string().trim().min(1).max(120).optional(),
        })
        .strict()
        .safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Enter at least two characters to search.',
        })
      const searchQuery = parsed.data.query
      const results: {
        featureId: string
        featureTitle: string
        agentId: string
        agentName: string
        excerpt: string
        matchedAt: string
      }[] = []
      const listing = await listFeatures({ root: options.root })
      for (const summary of listing.features) {
        if (parsed.data.featureId && summary.id !== parsed.data.featureId) continue
        const bundle = await loadFeatureBundle({
          root: options.root,
          featureId: summary.id,
        })
        const agents = readFeatureAgents({ state: bundle.state })
        for (const agent of agents.agents) {
          try {
            const messages = await runner.readAgentHistory({
              featureId: summary.id,
              agentId: agent.id,
            })
            let best: { excerpt: string; matchedAt: string } | null = null
            for (const message of messages) {
              const index = searchMatchIndex(message.text, searchQuery)
              if (index < 0) continue
              const start = Math.max(0, index - 60)
              const end = Math.min(message.text.length, index + searchQuery.length + 80)
              const excerpt = message.text.slice(start, end).replace(/\s+/g, ' ').trim()
              if (!best || message.createdAt > best.matchedAt)
                best = { excerpt, matchedAt: message.createdAt }
            }
            if (best)
              results.push({
                featureId: summary.id,
                featureTitle: summary.title,
                agentId: agent.id,
                agentName: agent.name,
                excerpt: best.excerpt,
                matchedAt: best.matchedAt,
              })
          } catch {
            /* An agent that is responding or has no readable history is skipped. */
          }
        }
      }
      results.sort((left, right) => right.matchedAt.localeCompare(left.matchedAt))
      // General conversations share the same search field, so their messages
      // are searched in the same request when no feature narrows the scope.
      const conversationResults: {
        conversationId: string
        excerpt: string
        matchedAt: string
      }[] = []
      if (!parsed.data.featureId) {
        const { conversations } = await listAgentConversations({ root: options.root })
        for (const conversation of conversations) {
          let best: { excerpt: string; matchedAt: string } | null = null
          for (const message of conversation.messages) {
            const index = searchMatchIndex(message.text, searchQuery)
            if (index < 0) continue
            const start = Math.max(0, index - 60)
            const end = Math.min(message.text.length, index + searchQuery.length + 80)
            const excerpt = message.text.slice(start, end).replace(/\s+/g, ' ').trim()
            if (!best || message.createdAt > best.matchedAt)
              best = { excerpt, matchedAt: message.createdAt }
          }
          if (best)
            conversationResults.push({
              conversationId: conversation.id,
              excerpt: best.excerpt,
              matchedAt: best.matchedAt,
            })
        }
        conversationResults.sort((left, right) =>
          right.matchedAt.localeCompare(left.matchedAt),
        )
      }
      sendJson({
        response,
        status: 200,
        body: {
          results: results.slice(0, 40),
          conversationResults: conversationResults.slice(0, 40),
        },
      })
    },
  },
  {
    method: 'GET',
    path: ['/api/agents', '/api/agents/sidebar'],
    handle: async ({ response, url, options, runner, conversationSummaries }) => {
      const sidebar = url.pathname.endsWith('/sidebar')
      const [
        { entries },
        { summaries: storedSummaries, errors: conversationErrors },
        { entries: queuedTurns },
      ] = await Promise.all([
        listFeatureEntries({ root: options.root }),
        conversationSummaries.list(),
        readWorkspaceQueue({ root: options.root }),
      ])
      // Messages held until the shared checkout is free, so the row can show it.
      const queuedCounts = new Map<string, number>()
      for (const turn of queuedTurns)
        queuedCounts.set(
          turn.conversationId,
          (queuedCounts.get(turn.conversationId) ?? 0) + 1,
        )
      const summaries = storedSummaries.map((summary) => {
        const queuedCount = queuedCounts.get(summary.id)
        return queuedCount ? { ...summary, queuedCount } : summary
      })
      const bundles = entries.map(({ summary, bundle }) => ({
        feature: summary,
        bundle,
      }))
      const runs = sidebar ? undefined : await inboxRuns({ bundles, runner })
      const features = await Promise.all(
        bundles.map(({ feature, bundle }) =>
          inboxFeature({ feature, bundle, sidebar, runner }),
        ),
      )
      const agentConversations = await inboxConversations({
        root: options.root,
        summaries,
        conversationErrors,
      })
      sendJson({
        response,
        status: 200,
        body: { runs, features, agentConversations },
      })
    },
  },
  {
    method: 'GET',
    path: '/api/notifications',
    handle: async ({ response, url, options }) => {
      const scope = parseNotificationScope({
        kind: url.searchParams.get('scope'),
        featureId: url.searchParams.get('featureId'),
        agentId: url.searchParams.get('agentId'),
      })
      sendJson({
        response,
        status: 200,
        body: await listNotifications({
          root: options.root,
          scope,
          includeArchived: url.searchParams.get('includeArchived') === '1',
        }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/notifications/sync',
    handle: async ({ request, response, options }) => {
      const parsed = notificationSyncBodySchema.safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Provide a valid notification scope.',
        })
      await syncAgentActivityNotifications({ root: options.root })
      await syncMergeReviews({ root: options.root })
      sendJson({
        response,
        status: 200,
        body: await listNotifications({
          root: options.root,
          scope: parsed.data.scope ?? { kind: 'global' },
          includeArchived: parsed.data.includeArchived,
        }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/notifications/archive',
    handle: async ({ request, response, options }) => {
      const parsed = notificationArchiveBodySchema.safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose which notifications to archive within this scope.',
        })
      sendJson({
        response,
        status: 200,
        body: await setNotificationsArchived({
          root: options.root,
          scope: parsed.data.scope,
          ...(parsed.data.ids ? { ids: parsed.data.ids } : {}),
          archived: parsed.data.action === 'archive',
          includeArchived: parsed.data.includeArchived,
        }),
      })
    },
  },
  {
    method: 'POST',
    path: '/api/notifications/read',
    handle: async ({ request, response, options }) => {
      const parsed = notificationReadBodySchema.safeParse(await readBody({ request }))
      if (!parsed.success)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Choose which notifications to mark read within this scope.',
        })
      sendJson({
        response,
        status: 200,
        body: await setNotificationsRead({
          root: options.root,
          scope: parsed.data.scope,
          ...(parsed.data.ids ? { ids: parsed.data.ids } : {}),
          includeArchived: parsed.data.includeArchived,
        }),
      })
    },
  },
]
