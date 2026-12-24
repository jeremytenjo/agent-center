import type { AgentRunnerServices } from '../../../agentRunnerTypes'
import { providerActivityItems } from '../../../../providerEvents/providerEvents'
import {
  agentModelRuntimeError,
  type AgentModelConnection,
} from '../../../../../../core/agents/agentModelSettings/agentModelSettings'
import type { AgentRun } from '../../../../../../schemas/state.schema'

/** A feature agent's conversation and live state for the chat, from its harness job or Codex thread. */
export function createInspectFeatureAgent(context: AgentRunnerServices) {
  const {
    resolveAgent,
    props,
    dshJobs,
    dshKey,
    syntheticRun,
    readDshQuestion,
    connectionForModel,
    activeRunForAgent,
    inspectRun,
    inspectAgentConversation,
  } = context
  const inspectFeature = async (args: { featureId: string; agentId?: string }) => {
    const resolved = await resolveAgent({
      featureId: args.featureId,
      agentId: args.agentId,
    })
    const readiness = agentModelRuntimeError({
      model: resolved.model,
      commandOverride: props.command,
      dshCommandOverride: props.dshCommand,
    })
    const agentInfo = { id: resolved.agent.id, name: resolved.agent.name }
    if (resolved.model.runtime !== 'codex') {
      const job = dshJobs.get(dshKey(args.featureId, resolved.agent.id))
      const items = [
        ...(resolved.agent.messages ?? []).map((message) => ({
          id: message.id,
          type:
            message.role === 'user'
              ? 'userMessage'
              : message.role === 'agent'
                ? 'agentMessage'
                : 'errorMessage',
          text: message.text,
          ...(message.answers?.length ? { answers: message.answers } : {}),
        })),
        ...(job
          ? providerActivityItems({ activities: job.providerActivities }).items.filter(
              (item) => job.busy || item.type === 'fileChange',
            )
          : []),
      ]
      const run: AgentRun = {
        ...syntheticRun(resolved.agent),
        status: job?.busy ? 'running' : 'completed',
      }
      const question = await readDshQuestion(job?.questionDirectory)
      return {
        run,
        history: { turns: items.length ? [{ items }] : [] },
        progress: job?.busy ? job.progress : '',
        busy: job?.busy ?? false,
        approval: job?.antigravity?.approval().approval ?? null,
        question,
        historyError: null,
        runtimeError: readiness,
        model: resolved.model.id,
        runtime: resolved.model.runtime,
        agent: agentInfo,
      }
    }
    if (readiness)
      return {
        run: syntheticRun(resolved.agent),
        history: null,
        progress: '',
        busy: false,
        approval: null,
        question: null,
        historyError: null,
        runtimeError: readiness,
        model: resolved.model.id,
        runtime: resolved.model.runtime,
        agent: agentInfo,
      }
    let connection: AgentModelConnection
    try {
      connection = connectionForModel(resolved.model)
    } catch (error) {
      return {
        run: syntheticRun(resolved.agent),
        history: null,
        progress: '',
        busy: false,
        approval: null,
        question: null,
        historyError: null,
        runtimeError:
          error instanceof Error ? error.message : 'The selected model is not ready.',
        model: resolved.model.id,
        runtime: resolved.model.runtime,
        agent: agentInfo,
      }
    }
    const active = await activeRunForAgent({
      featureId: args.featureId,
      agent: resolved.agent,
    })
    if (active)
      return {
        ...(await inspectRun({
          featureId: args.featureId,
          run: active,
          model: resolved.model,
          connection,
        })),
        agent: agentInfo,
      }
    return inspectAgentConversation({
      featureId: args.featureId,
      agent: resolved.agent,
      model: resolved.model,
      connection,
    })
  }
  return { inspectFeature }
}
