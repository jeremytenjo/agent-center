import type {
  HandoffEvent,
  Initiative,
  InitiativeAuthorization,
  InitiativeScopeVersion,
  Handoff,
} from '@agent-center/schemas/handoff.schema'
import type { HandoffClarification } from '@agent-center/schemas/handoffClarification.schema'
import {
  handoffOverviewSchema,
  handoffRunArtifactsSchema,
  handoffRunDiffSchema,
  handoffRunExecutionSchema,
  handoffViewSchema,
  type HandoffFilter,
  type HandoffOverview,
  type HandoffRunArtifacts,
  type HandoffRunDiff,
  type HandoffRunExecution,
  type HandoffView,
} from '@agent-center/schemas/handoffView.schema'
import type { ApiEventFilter } from '@agent-center/utils/api/apiEvents/matchesApiEvent/matchesApiEvent'
import { useApiResource } from '@agent-center/utils/api/useApiResource/useApiResource'

/**
 * Shared handoff data. Every surface (the Handoffs panel, the inline
 * conversation cards, the authorization card, the tab counter) reads the
 * same API resources through the shared SWR cache, so one record is fetched
 * once however many components show it. Freshness comes from the
 * `handoffs-changed` event, including changes the runtime supervisor makes;
 * a reconnect refetches, and polling happens only while the event stream is
 * down.
 */
export const HANDOFF_EVENTS: ApiEventFilter = { types: ['handoffs-changed'] }

export type InitiativeDetails = {
  initiative: Initiative
  scopeVersions: InitiativeScopeVersion[]
  authorizations: InitiativeAuthorization[]
  handoffs: Handoff[]
}

/** The overview path; the defaults are left out so equal requests share one cache key. */
export function handoffOverviewPath(props: {
  conversationId?: string | null
  filter?: HandoffFilter
  cursor?: string | null
}): { path: string } {
  const params = new URLSearchParams()
  if (props.conversationId) params.set('conversationId', props.conversationId)
  if (props.filter && props.filter !== 'all') params.set('filter', props.filter)
  if (props.cursor) params.set('cursor', props.cursor)
  const query = params.toString()
  return { path: `/api/handoffs/overview${query ? `?${query}` : ''}` }
}

export function useHandoffOverview(props: {
  conversationId?: string | null
  filter?: HandoffFilter
  cursor?: string | null
  enabled?: boolean
}) {
  return useApiResource<HandoffOverview>({
    path: props.enabled === false ? null : handoffOverviewPath(props).path,
    events: HANDOFF_EVENTS,
    schema: handoffOverviewSchema,
  })
}

export function useHandoffView(props: { handoffId: string | null; evidence?: boolean }) {
  return useApiResource<HandoffView>({
    path: props.handoffId
      ? `/api/handoffs/${encodeURIComponent(props.handoffId)}${props.evidence ? '?evidence=1' : ''}`
      : null,
    events: HANDOFF_EVENTS,
    schema: handoffViewSchema,
  })
}

export function useHandoffHistory(props: { handoffId: string | null }) {
  return useApiResource<{ events: HandoffEvent[]; nextSequence: number | null }>({
    path: props.handoffId
      ? `/api/handoffs/${encodeURIComponent(props.handoffId)}/history?limit=200`
      : null,
    events: HANDOFF_EVENTS,
  })
}

export function useInitiativeDetails(props: { initiativeId: string | null }) {
  return useApiResource<InitiativeDetails>({
    path: props.initiativeId
      ? `/api/initiatives/${encodeURIComponent(props.initiativeId)}`
      : null,
    events: HANDOFF_EVENTS,
  })
}

export function useManagerInitiatives(props: { managerConversationId: string }) {
  return useApiResource<{ initiatives: Initiative[] }>({
    path: `/api/initiatives?managerConversationId=${encodeURIComponent(props.managerConversationId)}&limit=20`,
    events: HANDOFF_EVENTS,
  })
}

export function useHandoffRunExecution(props: {
  handoffId: string | null
  runId: string | null
  active: boolean
  enabled?: boolean
}) {
  return useApiResource<HandoffRunExecution>({
    path:
      props.enabled !== false && props.handoffId && props.runId
        ? `/api/handoffs/${encodeURIComponent(props.handoffId)}/runs/${encodeURIComponent(props.runId)}/execution`
        : null,
    events: HANDOFF_EVENTS,
    schema: handoffRunExecutionSchema,
    pollMs: props.active && props.enabled !== false ? 1500 : undefined,
  })
}

export function useHandoffRunArtifacts(props: {
  handoffId: string | null
  runId: string | null
  enabled?: boolean
}) {
  return useApiResource<HandoffRunArtifacts>({
    path:
      props.enabled !== false && props.handoffId && props.runId
        ? `/api/handoffs/${encodeURIComponent(props.handoffId)}/runs/${encodeURIComponent(props.runId)}/artifacts`
        : null,
    events: HANDOFF_EVENTS,
    schema: handoffRunArtifactsSchema,
  })
}

export function useHandoffRunDiff(props: {
  handoffId: string | null
  runId: string | null
  path: string | null
  source: 'turn_diff' | 'commit_range' | 'current_worktree'
  enabled?: boolean
}) {
  return useApiResource<HandoffRunDiff>({
    path:
      props.enabled !== false && props.handoffId && props.runId && props.path
        ? `/api/handoffs/${encodeURIComponent(props.handoffId)}/runs/${encodeURIComponent(props.runId)}/diff?path=${encodeURIComponent(props.path)}&source=${encodeURIComponent(props.source)}`
        : null,
    schema: handoffRunDiffSchema,
  })
}

/** Questions a Manager escalated to the user, waiting for a decision in its conversation. */
export function useManagerDecisions(props: { managerConversationId: string }) {
  return useApiResource<{ clarifications: HandoffClarification[] }>({
    path: `/api/handoffs/decisions?managerConversationId=${encodeURIComponent(props.managerConversationId)}`,
    events: HANDOFF_EVENTS,
  })
}
