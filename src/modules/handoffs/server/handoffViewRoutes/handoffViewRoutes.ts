import { readFile } from 'node:fs/promises'
import { basename } from 'node:path'

import { sendJson } from '../../../../server/api/http/http'
import type { Route, RouteProps } from '../../../../server/api/routeContext/routeContext'
import { getAgentConversation } from '../../../../core/agents/agentConversations/agentConversations'
import { ERROR_CODES, AgentCenterError } from '../../../../core/errors/AgentCenterError'
import { MANAGER_AGENT_TYPE_ID } from '../../../../schemas/agentType.schema'
import type {
  HandoffConversationRef,
  HandoffRunEvidence,
} from '../../../../schemas/handoffView.schema'
import { getHandoffOverview } from '../../core/handoffOverview/handoffOverview'
import { getHandoffView } from '../../core/handoffViews/handoffViews'
import { runEvidence } from '../handoffCoordinator/utils/threadEvidence'
import { buildRunExecution } from '../handoffObservability/buildRunExecution'
import { buildRunArtifacts } from '../handoffObservability/buildRunArtifacts'
import { resolveRunWorkspace } from '../handoffObservability/runWorkspace/runWorkspace'
import { buildRunFileDiff } from '../handoffObservability/buildRunFileDiff/buildRunFileDiff'
import {
  resolveSafeWorkspaceFile,
  safeArtifactMime,
} from '../handoffObservability/artifactSecurity'

/**
 * Read-only views for the Handoffs panel and the inline conversation cards.
 * They derive everything from the handoff records and name the conversations
 * those records reference from the conversation summaries; no transcript is
 * copied, and nothing here changes state.
 */

const uuid = '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})'

async function conversationRefs(props: {
  route: RouteProps
  ids: string[]
}): Promise<{ conversations: Record<string, HandoffConversationRef> }> {
  const { summaries } = await props.route.conversationSummaries.list()
  const byId = new Map(summaries.map((summary) => [summary.id, summary]))
  return {
    conversations: Object.fromEntries(
      props.ids.map((id) => {
        const summary = byId.get(id)
        const ref: HandoffConversationRef = summary
          ? {
              id,
              title: summary.title ?? summary.typeName,
              typeName: summary.typeName,
              modelId: summary.modelId,
              manager:
                summary.typeId === MANAGER_AGENT_TYPE_ID && summary.typeBuiltIn === true,
              archived: Boolean(summary.archivedAt),
              exists: true,
            }
          : {
              id,
              title: 'Deleted conversation',
              typeName: null,
              modelId: null,
              manager: false,
              archived: false,
              exists: false,
            }
        return [id, ref]
      }),
    ),
  }
}

export const handoffViewRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/handoffs/overview',
    handle: async (route) => {
      const query = Object.fromEntries(route.url.searchParams.entries())
      const overview = await getHandoffOverview({ root: route.options.root, query })
      const conversationId = query.conversationId ?? null
      const ids = [
        ...new Set([
          ...overview.conversationIds,
          ...(conversationId ? [conversationId] : []),
        ]),
      ]
      const { conversations } = await conversationRefs({ route, ids })
      const relation = !conversationId
        ? null
        : conversations[conversationId]?.manager || overview.relations.managed
          ? ('manager' as const)
          : overview.relations.assigned
            ? ('implementation' as const)
            : ('none' as const)
      sendJson({
        response: route.response,
        status: 200,
        body: {
          scope: { conversationId, relation },
          summary: overview.summary,
          initiatives: overview.initiatives,
          nextCursor: overview.nextCursor,
          conversations,
        },
      })
    },
  },
  {
    method: 'GET',
    path: new RegExp(`^/api/handoffs/${uuid}$`),
    handle: async (route) => {
      const view = await getHandoffView({
        root: route.options.root,
        handoffId: route.match[1],
      })
      const { conversations } = await conversationRefs({
        route,
        ids: view.conversationIds,
      })
      let evidence: Record<string, HandoffRunEvidence> | undefined
      if (route.url.searchParams.get('evidence') === '1') {
        // What Agent Center itself saw in each finished attempt's turns, read
        // from the implementation conversation; never the agent's own claims.
        const threads = new Map<
          string,
          Awaited<ReturnType<typeof getAgentConversation>> | null
        >()
        evidence = {}
        for (const run of view.runs) {
          if (!['completed', 'failed', 'interrupted'].includes(run.status)) continue
          if (!threads.has(run.destinationConversationId))
            threads.set(
              run.destinationConversationId,
              await getAgentConversation({
                root: route.options.root,
                id: run.destinationConversationId,
              }).catch(() => null),
            )
          evidence[run.id] = runEvidence({
            conversation: threads.get(run.destinationConversationId) ?? null,
            run,
            hasReport: view.reports.some((report) => report.runId === run.id),
          }).evidence
        }
      }
      const { conversationIds: _ids, ...body } = view
      sendJson({
        response: route.response,
        status: 200,
        body: { ...body, conversations, ...(evidence ? { evidence } : {}) },
      })
    },
  },
  {
    method: 'GET',
    path: new RegExp(`^/api/handoffs/${uuid}/runs/${uuid}/execution$`),
    handle: async (route) => {
      const { execution } = await buildRunExecution({
        root: route.options.root,
        handoffId: route.match[1],
        runId: route.match[2],
        inspectConversation: (conversationId) =>
          route.conversationRunner.inspect({ conversationId }).catch(() => null),
      })
      sendJson({ response: route.response, status: 200, body: execution })
    },
  },
  {
    method: 'GET',
    path: new RegExp(`^/api/handoffs/${uuid}/runs/${uuid}/artifacts$`),
    handle: async (route) => {
      const { artifacts } = await buildRunArtifacts({
        root: route.options.root,
        handoffId: route.match[1],
        runId: route.match[2],
      })
      sendJson({ response: route.response, status: 200, body: artifacts })
    },
  },
  {
    method: 'GET',
    path: new RegExp(`^/api/handoffs/${uuid}/runs/${uuid}/diff$`),
    handle: async (route) => {
      const path = route.url.searchParams.get('path') ?? ''
      const sourceParam = route.url.searchParams.get('source') ?? 'turn_diff'
      if (
        !path ||
        !['turn_diff', 'commit_range', 'current_worktree'].includes(sourceParam)
      ) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Provide a valid file path and diff source.',
        })
      }
      const { diff } = await buildRunFileDiff({
        root: route.options.root,
        handoffId: route.match[1],
        runId: route.match[2],
        path,
        source: sourceParam as 'turn_diff' | 'commit_range' | 'current_worktree',
      })
      sendJson({ response: route.response, status: 200, body: diff })
    },
  },
  {
    method: 'GET',
    path: new RegExp(`^/api/handoffs/${uuid}/runs/${uuid}/artifact-file$`),
    handle: async (route) => {
      const rawPath = route.url.searchParams.get('path') ?? ''
      const view = await getHandoffView({
        root: route.options.root,
        handoffId: route.match[1],
      })
      const run = view.runs.find((item) => item.id === route.match[2])
      if (!run)
        throw new AgentCenterError({
          code: ERROR_CODES.selectionNotFound,
          message: 'This execution attempt does not exist on this handoff.',
        })
      const conversation = await getAgentConversation({
        root: route.options.root,
        id: run.destinationConversationId,
      }).catch(() => null)
      const { directory } = await resolveRunWorkspace({
        root: route.options.root,
        conversation,
        workspaceBranch: run.workspaceBranch,
      })
      if (!directory)
        throw new AgentCenterError({
          code: ERROR_CODES.selectionNotFound,
          message: 'The implementation workspace is no longer available.',
        })
      const safe = resolveSafeWorkspaceFile({ workspaceDir: directory, rawPath })
      if (!safe.ok)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: safe.message,
        })
      if (!safe.exists || !safe.isFile)
        throw new AgentCenterError({
          code: ERROR_CODES.selectionNotFound,
          message: 'The requested artifact file does not exist.',
        })
      const bytes = await readFile(safe.absolutePath)
      const { mime, inlineSafe } = safeArtifactMime({ path: safe.relativePath })
      const download = route.url.searchParams.get('download') === '1' || !inlineSafe
      route.response.writeHead(200, {
        'Content-Type': mime,
        'Content-Length': String(bytes.byteLength),
        'X-Content-Type-Options': 'nosniff',
        'Content-Security-Policy': "default-src 'none'; sandbox",
        'Content-Disposition': `${download ? 'attachment' : 'inline'}; filename="${basename(safe.relativePath).replaceAll('"', '_')}"`,
        'Cache-Control': 'no-store',
      })
      route.response.end(bytes)
    },
  },
]
