import { isAgentCenterError } from '../../../../../../core/errors/AgentCenterError'
import { listFeatureEntries } from '../../../../../../core/features/listFeatures/listFeatures'
import { readFeatureAgents } from '../../../../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { groupAgentConversationSummaries } from '../../../../../../core/agents/agentConversations/agentConversationGroups/agentConversationGroups'
import { listAgentTypes } from '../../../../../../core/agents/agentTypes/agentTypes'
import { type AgentType } from '../../../../../../schemas/agentType.schema'
import type { RouteContext } from '../../../../routeContext/routeContext'

type FeatureEntry = Awaited<ReturnType<typeof listFeatureEntries>>['entries'][number]
type Bundle = FeatureEntry['bundle']
type Runner = RouteContext['runner']
type FeatureAgentRecord = ReturnType<typeof readFeatureAgents>['agents'][number]

const latestTimestamp = (...values: (string | undefined)[]): string | undefined =>
  values
    .filter((value): value is string => Boolean(value))
    .sort()
    .at(-1)

/** Every feature's task runs, newest first, with live runs reconciled. */
export async function inboxRuns(props: {
  bundles: { feature: FeatureEntry['summary']; bundle: Bundle }[]
  runner: Runner
}) {
  const { bundles, runner } = props
  return (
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
              bundle.feature.tasks.find((task) => task.id === run.taskId)?.title ??
              run.taskId,
          })),
        ),
      ),
    )
  )
    .flat()
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
}

/** A feature's row in the agents inbox with its agents' rows. */
export async function inboxFeature(props: {
  feature: FeatureEntry['summary']
  bundle: Bundle
  sidebar: boolean
  runner: Runner
}) {
  const { feature, bundle, sidebar, runner } = props
  const featureGoal =
    bundle.feature.discovery.desiredOutcome?.trim() || bundle.feature.description?.trim()
  const agents = readFeatureAgents({
    state: bundle.state,
    legacyGoal: featureGoal
      ? { name: bundle.feature.title, goal: featureGoal }
      : undefined,
  })
  const active =
    agents.agents.find((agent) => agent.id === agents.activeAgentId) ?? agents.agents[0]
  const inboxAgents = await Promise.all(
    agents.agents.map((agent) =>
      inboxAgent({
        agent,
        bundle,
        featureId: feature.id,
        activeAgentId: agents.activeAgentId,
        sidebar,
        runner,
      }),
    ),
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
}

/** One feature agent's inbox row: status, unread state and latest activity. */
async function inboxAgent(props: {
  agent: FeatureAgentRecord
  bundle: Bundle
  featureId: string
  activeAgentId: string | undefined
  sidebar: boolean
  runner: Runner
}) {
  const { agent, bundle, sidebar, runner } = props
  const agents = { activeAgentId: props.activeAgentId }
  const feature = { id: props.featureId }
  const latestRun = [...(bundle.state.agentRuns ?? [])]
    .filter((run) => run.agentId === agent.id)
    .sort((left, right) => right.startedAt.localeCompare(left.startedAt))[0]
  const running = Boolean(latestRun && ['starting', 'running'].includes(latestRun.status))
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
        (latestRun.finishedAt ?? latestRun.startedAt) >= agent.lastAgentActivityAt))
  const unread = Boolean(
    lastAgentActivityAt && (!agent.lastReadAt || lastAgentActivityAt > agent.lastReadAt),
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
}

/** Agent conversations grouped by type; a broken types file is reported, not thrown. */
export async function inboxConversations(props: {
  root: string
  summaries: Parameters<typeof groupAgentConversationSummaries>[0]['summaries']
  conversationErrors: Awaited<
    ReturnType<RouteContext['conversationSummaries']['list']>
  >['errors']
}) {
  const { summaries, conversationErrors } = props
  const options = { root: props.root }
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
  return agentConversations
}
