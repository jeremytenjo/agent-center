import { startCodexTurn } from '../../../../codexTurns/codexTurns'
import type { AgentRunnerServices } from '../../../agentRunnerTypes'
import { createRuntimeActivity } from '../../../../runtimeActivity/runtimeActivity'
import { activityKey } from '../../../../../../core/activity/projectActivity/projectActivity'
import { FEATURE_AGENT_TYPE_ID } from '../../../../../../schemas/agentType.schema'
import { reserveRun, updateRun } from '../../../../../../core/agents/agentRuns/agentRuns'
import { codexSandboxMode } from '../../../../../../core/agents/codexSandboxMode/codexSandboxMode'
import {
  noteFeatureAgentActivity,
  markFeatureAgentStarted,
} from '../../../../../../core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import { loadFeatureBundle } from '../../../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { resolveFeaturesRoot } from '../../../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { assertFeatureWritable } from '../../../../../../core/features/assertFeatureWritable/assertFeatureWritable'
import type { AgentRun } from '../../../../../../schemas/state.schema'
import { agentSystemInstructions } from '../../../utils/agentSystemInstructions/agentSystemInstructions'
import { agentRunId } from '../../../utils/agentRunIds/agentRunIds'

type LaunchArgs = { featureId: string; taskId: string }
type ResolvedAgent = Awaited<ReturnType<AgentRunnerServices['resolveAgent']>>
type TaskClient = Awaited<ReturnType<AgentRunnerServices['startClient']>>

/**
 * Starts a task run in a Codex agent: frees the agent's chat client and any
 * client on the same thread, starts or resumes the thread, and sends the
 * implementation turn. A failed launch marks the run failed.
 */
export async function launchTaskRun(props: {
  services: AgentRunnerServices
  args: LaunchArgs
}): Promise<{ run: AgentRun }> {
  const { services, args } = props
  const { clients, key } = services
  const root = services.props.root
  const { run } = await reserveRun({ root, ...args })
  try {
    const { feature, state } = await loadFeatureBundle({
      root,
      featureId: args.featureId,
    })
    assertFeatureWritable({ state, featureId: args.featureId })
    const resolved = await services.resolveAgent({
      featureId: args.featureId,
      agentId: run.agentId,
    })
    if (resolved.model.runtime !== 'codex')
      throw new Error(
        'Task launches use a Codex agent. Switch this feature to a Codex agent before launching.',
      )
    await stopSharedClients({ services, args, run, agentId: resolved.agent.id })
    const client = await services.startClient({
      featureId: args.featureId,
      runId: run.id,
      connection: services.connectionForModel(resolved.model),
    })
    const developerInstructions = agentSystemInstructions({
      featureId: args.featureId,
      agentName: resolved.agent.name,
      agentGoal: resolved.agent.goal,
      feature,
      featuresPath: (await resolveFeaturesRoot({ root })).featuresPath,
    })
    const threadId = await openTaskThread({
      root,
      client,
      run,
      resolved,
      developerInstructions,
    })
    await updateRun({
      root,
      featureId: args.featureId,
      runId: run.id,
      patch: { threadId, status: 'running' },
    })
    await startTaskTurn({ root, client, args, run, resolved, threadId })
    return { run: await services.getRun(args.featureId, run.id) }
  } catch (error) {
    const client = clients.get(key(args.featureId, run.id))
    if (client) {
      clients.delete(key(args.featureId, run.id))
      client.child.kill()
    }
    await updateRun({
      root,
      featureId: args.featureId,
      runId: run.id,
      patch: {
        status: 'failed',
        error: error instanceof Error ? error.message : 'Codex startup failed.',
        finishedAt: new Date().toISOString(),
      },
    })
    throw error
  }
}

/** Stops the agent's chat client and earlier runs' clients on the same thread. */
async function stopSharedClients(props: {
  services: AgentRunnerServices
  args: LaunchArgs
  run: AgentRun
  agentId: string
}) {
  const { services, args, run } = props
  const { clients, key, stopClient } = services
  const chatKey = key(args.featureId, agentRunId(props.agentId))
  const chatClient = clients.get(chatKey)
  if (chatClient?.busy)
    throw new Error('This agent is still responding. Try again when it finishes.')
  if (chatClient) {
    clients.delete(chatKey)
    await stopClient(chatClient)
  }
  if (!run.threadId) return
  const { state } = await loadFeatureBundle({
    root: services.props.root,
    featureId: args.featureId,
  })
  for (const previous of state.agentRuns ?? []) {
    if (previous.id === run.id || previous.threadId !== run.threadId) continue
    const oldKey = key(args.featureId, previous.id)
    const oldClient = clients.get(oldKey)
    if (oldClient?.busy)
      throw new Error(
        'This conversation is still responding. Try again when it finishes.',
      )
    if (oldClient) {
      clients.delete(oldKey)
      await stopClient(oldClient)
    }
  }
}

/** Starts or resumes the run's Codex thread and returns its id. */
async function openTaskThread(props: {
  root: string
  client: TaskClient
  run: AgentRun
  resolved: ResolvedAgent
  developerInstructions: string
}): Promise<string> {
  const { run } = props
  const result = await props.client.call(
    run.threadId ? 'thread/resume' : 'thread/start',
    {
      ...(run.threadId
        ? { threadId: run.threadId }
        : { model: props.resolved.model.model }),
      cwd: props.root,
      approvalPolicy: 'never',
      ...codexSandboxMode(),
      developerInstructions: props.developerInstructions,
    },
  )
  const threadId = result?.thread?.id
  if (typeof threadId !== 'string' || !threadId)
    throw new Error('Codex did not return a thread ID.')
  return threadId
}

/** Records the run's activity and sends the implementation turn. */
async function startTaskTurn(props: {
  root: string
  client: TaskClient
  args: LaunchArgs
  run: AgentRun
  resolved: ResolvedAgent
  threadId: string
}) {
  const { root, client, args, run, resolved, threadId } = props
  client.activity = createRuntimeActivity({
    root,
    model: resolved.model,
    runSession: {
      id: activityKey({ parts: [args.featureId, run.id, 'run'] }),
      startedAt: run.startedAt,
    },
    identity: {
      featureId: args.featureId,
      taskId: run.taskId,
      planVersion: run.planVersion,
      runId: run.id,
      agentId: resolved.agent.id,
      conversationId: resolved.agent.id,
      agentTypeId: FEATURE_AGENT_TYPE_ID,
      workspaceId: resolved.agent.worktreeBranch,
    },
  })
  client.activity.setNativeSession({ id: threadId, resumed: Boolean(run.threadId) })
  client.busy = true
  await startCodexTurn({
    client,
    params: {
      threadId,
      model: resolved.model.model,
      effort: resolved.agent.reasoningEffort,
      input: [
        {
          type: 'text',
          text: `Implement task ${args.taskId} of feature ${args.featureId}. Follow the repository feature-implementation skill, retrieve the task context, claim the task yourself, and follow its stop policy. Do not approve or verify.`,
          text_elements: [],
        },
      ],
    },
  })
  await markFeatureAgentStarted({
    root,
    featureId: args.featureId,
    agentId: resolved.agent.id,
  }).catch(() => undefined)
  await noteFeatureAgentActivity({
    root,
    featureId: args.featureId,
    agentId: resolved.agent.id,
    role: 'user',
    text: `Implement task ${args.taskId} of feature ${args.featureId}.`,
  }).catch(() => undefined)
}
