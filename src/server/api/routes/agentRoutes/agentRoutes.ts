import { z } from 'zod'
import {
  AgentCenterError,
  ERROR_CODES,
  isAgentCenterError,
} from '../../../../core/errors/AgentCenterError'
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
import { groupAgentConversationSummaries } from '../../../../core/agents/agentConversations/agentConversationGroups/agentConversationGroups'
import { listAgentTypes } from '../../../../core/agents/agentTypes/agentTypes'
import { type AgentType } from '../../../../schemas/agentType.schema'
import { readWorkspaceQueue } from '../../../agents/runtimeRecovery/utils/workspaceCoordination/utils/workspaceQueue/workspaceQueue'
import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'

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
      const runs = sidebar
        ? undefined
        : (
            await Promise.all(
              bundles.map(async ({ feature, bundle }) =>
                Promise.all(
                  (bundle.state.agentRuns ?? []).map(async (run) => ({
                    // Only a transient run can change; reconciling settled history is pure cost on every poll.
                    ...(['starting', 'running'].includes(run.status)
                      ? await runner.reconcile({ featureId: feature.id, run })
                      : run),
                    featureId: feature.id,
                    featureTitle: feature.title,
                    taskTitle:
                      bundle.feature.tasks.find((task) => task.id === run.taskId)
                        ?.title ?? run.taskId,
                  })),
                ),
              ),
            )
          )
            .flat()
            .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
      const features = await Promise.all(
        bundles.map(async ({ feature, bundle }) => {
          const featureGoal =
            bundle.feature.discovery.desiredOutcome?.trim() ||
            bundle.feature.description?.trim()
          const agents = readFeatureAgents({
            state: bundle.state,
            legacyGoal: featureGoal
              ? { name: bundle.feature.title, goal: featureGoal }
              : undefined,
          })
          const active =
            agents.agents.find((agent) => agent.id === agents.activeAgentId) ??
            agents.agents[0]
          const latestTimestamp = (
            ...values: (string | undefined)[]
          ): string | undefined =>
            values
              .filter((value): value is string => Boolean(value))
              .sort()
              .at(-1)
          const inboxAgents = await Promise.all(
            agents.agents.map(async (agent) => {
              const latestRun = [...(bundle.state.agentRuns ?? [])]
                .filter((run) => run.agentId === agent.id)
                .sort((left, right) => right.startedAt.localeCompare(left.startedAt))[0]
              const running = Boolean(
                latestRun && ['starting', 'running'].includes(latestRun.status),
              )
              // Idle rows never need to start the runtime supervisor. Active
              // rows still reconcile so a disconnected turn can settle.
              const busy =
                sidebar && !running && !agent.workingSince
                  ? false
                  : (await runner.featureAgentBusy({
                      featureId: feature.id,
                      agentId: agent.id,
                    })) || running
              const lastAgentMessage = [...(agent.messages ?? [])]
                .reverse()
                .find((message) => message.role !== 'user')
              const lastAgentActivityAt = latestTimestamp(
                agent.lastAgentActivityAt,
                latestRun?.finishedAt,
                lastAgentMessage?.createdAt,
              )
              const lastActivityAt =
                latestTimestamp(
                  agent.lastActivityAt,
                  agent.messages?.at(-1)?.createdAt,
                  latestRun?.startedAt,
                  latestRun?.finishedAt,
                ) ??
                agent.startedAt ??
                agent.createdAt
              const failed =
                Boolean(agent.lastError) ||
                (latestRun?.status === 'failed' &&
                  (!agent.lastAgentActivityAt ||
                    (latestRun.finishedAt ?? latestRun.startedAt) >=
                      agent.lastAgentActivityAt))
              const unread = Boolean(
                lastAgentActivityAt &&
                (!agent.lastReadAt || lastAgentActivityAt > agent.lastReadAt),
              )
              return {
                id: agent.id,
                name: agent.name,
                goal: agent.goal,
                reasoningEffort: agent.reasoningEffort,
                modelId: agent.modelId,
                startedAt: agent.startedAt,
                threadId: agent.threadId,
                createdAt: agent.createdAt,
                messageCount: agent.messages?.length ?? 0,
                lastActivityAt,
                lastAgentActivityAt,
                lastReadAt: agent.lastReadAt,
                pinnedAt: agent.pinnedAt,
                archivedAt: agent.archivedAt,
                workingSince: busy
                  ? (agent.workingSince ?? latestRun?.startedAt ?? lastActivityAt)
                  : undefined,
                worktreeBranch: agent.worktreeBranch,
                lastError: agent.lastError ?? latestRun?.error,
                status: busy
                  ? 'working'
                  : failed
                    ? 'failed'
                    : lastAgentActivityAt
                      ? 'finished'
                      : 'idle',
                unread,
                busy,
                active: agent.id === agents.activeAgentId,
              }
            }),
          )
          return {
            id: feature.id,
            title: feature.title,
            description: feature.description,
            status: feature.status,
            tags: feature.tags,
            taskProgress: {
              total: feature.taskProgress.total,
              verified: feature.taskProgress.verified,
            },
            blockerCount: feature.blockerCount,
            pinnedAt: bundle.state.pinnedAt,
            agentCount: inboxAgents.filter(
              (candidate) =>
                !(
                  candidate.id === 'agent-1' &&
                  (candidate.messageCount ?? 0) === 0 &&
                  !candidate.lastAgentActivityAt
                ),
            ).length,
            activeAgentName: active?.name ?? null,
            activeAgentId: agents.activeAgentId,
            agents: inboxAgents,
            updatedAt: bundle.state.updatedAt,
          }
        }),
      )
      let agentTypes: AgentType[] = []
      let typesError: string | null = null
      try {
        agentTypes = (await listAgentTypes({ root: options.root, includeArchived: true }))
          .types
      } catch (error) {
        // A corrupt types file must not take down the sidebar. Conversations
        // still group by their own prompt snapshot, and the error is surfaced.
        typesError = isAgentCenterError(error)
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Agent types are unavailable.'
      }
      const agentConversations = {
        groups: groupAgentConversationSummaries({ types: agentTypes, summaries }),
        conversationErrors,
        typesError,
      }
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
