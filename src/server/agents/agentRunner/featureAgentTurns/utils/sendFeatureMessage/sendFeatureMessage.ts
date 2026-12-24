import type { AgentRunnerServices, PendingAttachment } from '../../../agentRunnerTypes'
import type { DevelopmentSession } from '../../../../../../schemas/activity.schema'
import { renameFeatureAgent } from '../../../../../../core/agents/featureAgents/featureAgents'
import {
  noteFeatureAgentActivity,
  markFeatureAgentStarted,
} from '../../../../../../core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import { setFeatureAgentModel } from '../../../../../../core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import { featureAgentStarted } from '../../../../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import {
  agentModelRuntimeError,
  resolveAgentModelConfig,
} from '../../../../../../core/agents/agentModelSettings/agentModelSettings'
import { loadFeatureBundle } from '../../../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { agentNameFromMessage } from '../../../../../../modules/conversations/core/agentName/agentName'
import { assertFeatureWritable } from '../../../../../../core/features/assertFeatureWritable/assertFeatureWritable'
import type { FeatureAgent } from '../../../../../../schemas/state.schema'

export function createSendFeatureMessage(context: AgentRunnerServices) {
  const {
    resolveAgent,
    props,
    connectionForModel,
    activeRunForAgent,
    agentRuntimeRoot,
    sendDsh,
    sendWithConnection,
    ensureAgentThread,
  } = context
  const sendFeature = async (args: {
    featureId: string
    agentId?: string
    message: string
    attachments?: PendingAttachment[]
    model?: string
  }) => {
    const archived = await loadFeatureBundle({
      root: props.root,
      featureId: args.featureId,
    })
    assertFeatureWritable({ state: archived.state, featureId: args.featureId })
    const resolved = await resolveAgent({
      featureId: args.featureId,
      agentId: args.agentId,
    })
    const requested = args.model
      ? await resolveAgentModelConfig({ root: props.root, id: args.model })
      : resolved.model
    if (
      resolved.agent.modelId !== requested.id &&
      featureAgentStarted({ agent: resolved.agent })
    )
      throw new Error(
        'Change the model in the composer before sending the message so the conversation can be handed off.',
      )
    if (resolved.agent.modelId !== requested.id)
      await setFeatureAgentModel({
        root: props.root,
        featureId: args.featureId,
        agentId: resolved.agent.id,
        modelId: requested.id,
      })
    const readiness = agentModelRuntimeError({
      model: requested,
      commandOverride: props.command,
      dshCommandOverride: props.dshCommand,
    })
    if (readiness) throw new Error(readiness)
    const connection = connectionForModel(requested)
    let agent = { ...resolved.agent, modelId: requested.id }
    const runtime = await agentRuntimeRoot({ featureId: args.featureId, agent })
    agent = runtime.agent
    const runtimeRoot = runtime.root
    let userRecorded = false
    const storeUser = async (activitySession?: DevelopmentSession): Promise<void> => {
      if (userRecorded) return
      userRecorded = true
      await noteFeatureAgentActivity({
        root: props.root,
        featureId: args.featureId,
        agentId: agent.id,
        activitySession,
        role: 'user',
        text: [
          args.message,
          ...(args.attachments ?? []).map((attachment) => `Attached: ${attachment.name}`),
        ].join('\n'),
        searchText: true,
      }).catch(() => undefined)
    }
    try {
      agent = await nameNewAgent({
        root: props.root,
        featureId: args.featureId,
        agent,
        message: args.message,
      })
      if (requested.runtime !== 'codex') {
        const result = await sendDsh({
          featureId: args.featureId,
          agent,
          model: requested,
          connection,
          message: args.message,
          attachments: args.attachments,
          runtimeRoot,
        })
        await markFeatureAgentStarted({
          root: props.root,
          featureId: args.featureId,
          agentId: agent.id,
        }).catch(() => undefined)
        return result
      }
      const active = await activeRunForAgent({ featureId: args.featureId, agent })
      const run =
        active ??
        (await ensureAgentThread({
          featureId: args.featureId,
          agent,
          model: requested,
          connection,
          runtimeRoot,
        }))
      const result = await sendWithConnection({
        featureId: args.featureId,
        run,
        message: args.message,
        attachments: args.attachments,
        connection,
        model: requested,
        storeUser,
        workspaceId: agent.worktreeBranch,
        planVersion: archived.planVersion,
        ...(active ? {} : { newThread: !agent.threadId }),
        effort: agent.reasoningEffort,
        runtimeRoot,
      })
      await markFeatureAgentStarted({
        root: props.root,
        featureId: args.featureId,
        agentId: agent.id,
      }).catch(() => undefined)
      return result
    } catch (error) {
      if (requested.runtime === 'codex') await storeUser()
      await noteFeatureAgentActivity({
        root: props.root,
        featureId: args.featureId,
        agentId: agent.id,
        role: 'error',
        text: error instanceof Error ? error.message : 'Delivery failed.',
      }).catch(() => undefined)
      throw error
    }
  }
  return { sendFeature }
}

/** Names a fresh "New agent" after the first message it receives. */
async function nameNewAgent<Agent extends FeatureAgent>(props: {
  root: string
  featureId: string
  agent: Agent
  message: string
}): Promise<Agent> {
  const { agent } = props
  if (
    agent.name.trim() !== 'New agent' ||
    agent.startedAt ||
    (agent.messages?.length ?? 0)
  )
    return agent
  const derivedName = agentNameFromMessage(props.message)
  if (!derivedName) return agent
  await renameFeatureAgent({
    root: props.root,
    featureId: props.featureId,
    agentId: agent.id,
    name: derivedName,
    goal: props.message.trim().slice(0, 500),
  }).catch(() => undefined)
  return { ...agent, name: derivedName }
}
