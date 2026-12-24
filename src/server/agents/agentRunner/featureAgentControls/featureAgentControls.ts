import { rm } from 'node:fs/promises'
import { deleteFeatureAgent } from '../../../../core/agents/featureAgents/featureAgents'
import { handoffFeatureAgentModel } from '../../../../core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import { featureAgentStarted } from '../../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { resolveAgentModelConfig } from '../../../../core/agents/agentModelSettings/agentModelSettings'
import type { AgentRunnerServices } from '../agentRunnerTypes'
import { agentRunId } from '../utils/agentRunIds/agentRunIds'

type DshJob = NonNullable<ReturnType<AgentRunnerServices['dshJobs']['get']>>

/** Removes a harness job's temporary patch and question directories. */
export function removeJobDirectories(props: { job: DshJob }): void {
  if (props.job.patchDirectory)
    void rm(props.job.patchDirectory, { recursive: true, force: true }).catch(
      () => undefined,
    )
  if (props.job.questionDirectory)
    void rm(props.job.questionDirectory, { recursive: true, force: true }).catch(
      () => undefined,
    )
}

/** Stops, retargets and deletes feature agents, ending their processes first. */
export function createFeatureAgentControls(services: AgentRunnerServices) {
  const {
    props,
    clients,
    dshJobs,
    claudePool,
    sentBriefings,
    key,
    dshKey,
    resolveAgent,
    stopClient,
    activeRunForAgent,
    readAgentTranscript,
  } = services

  /** Ends the agent's Codex client and harness processes and forgets them. */
  const discardProcesses = async (args: { featureId: string; agentId: string }) => {
    const chatKey = key(args.featureId, agentRunId(args.agentId))
    const client = clients.get(chatKey)
    if (client) {
      clients.delete(chatKey)
      await stopClient(client)
    }
    const jobKey = dshKey(args.featureId, args.agentId)
    const job = dshJobs.get(jobKey)
    claudePool.stop({ key: jobKey })
    sentBriefings.delete(jobKey)
    if (job) {
      dshJobs.delete(jobKey)
      job.child.kill()
      removeJobDirectories({ job })
    }
  }

  const assertIdle = (args: { featureId: string; agentId: string; message: string }) => {
    const client = clients.get(key(args.featureId, agentRunId(args.agentId)))
    const job = dshJobs.get(dshKey(args.featureId, args.agentId))
    if (client?.busy || job?.busy) throw new Error(args.message)
  }

  const stopAgent = async (args: { featureId: string; agentId?: string }) => {
    const resolved = await resolveAgent({
      featureId: args.featureId,
      agentId: args.agentId,
    })
    const job = dshJobs.get(dshKey(args.featureId, resolved.agent.id))
    if (job?.busy) {
      job.stopped = true
      if (job.antigravity) job.antigravity.stop()
      else job.child.kill()
      // A harness that ignores SIGTERM must not leave the conversation busy.
      setTimeout(() => {
        if (job.child.exitCode === null) job.child.kill('SIGKILL')
      }, 3000).unref()
      return { stopped: true }
    }
    const chatKey = key(args.featureId, agentRunId(resolved.agent.id))
    const client = clients.get(chatKey)
    if (!client?.busy) throw new Error('This agent is not running.')
    if (!resolved.agent.threadId)
      throw new Error('The conversation is still starting; try again in a moment.')
    // Codex may keep a turn alive while a tool call is stuck. Interrupt it, then
    // stop reporting the conversation as busy and end the app-server process so
    // the stop is real. The thread is persisted and resumes on the next message.
    const turnId = client.turnId
    client.stopped = true
    client.busy = false
    client.approvals = []
    client.turnId = undefined
    client.turnStart = undefined
    clients.delete(chatKey)
    try {
      if (turnId) {
        await Promise.race([
          client.call('turn/interrupt', { threadId: resolved.agent.threadId, turnId }),
          new Promise((_, reject) =>
            setTimeout(() => reject(new Error('Codex interrupt timed out.')), 2500),
          ),
        ])
        await new Promise((resolve) => setTimeout(resolve, 300))
      }
    } catch {
      // The process is killed below regardless.
    }
    client.child.kill()
    setTimeout(() => {
      if (client.child.exitCode === null) client.child.kill('SIGKILL')
    }, 3000).unref()
    return { stopped: true }
  }

  const setModel = async (args: {
    featureId: string
    agentId?: string
    modelId: string
  }) => {
    const resolved = await resolveAgent({
      featureId: args.featureId,
      agentId: args.agentId,
    })
    if (resolved.agent.modelId === args.modelId)
      return { model: args.modelId, agentId: resolved.agent.id, handedOff: false }
    const target = await resolveAgentModelConfig({ root: props.root, id: args.modelId })
    const started = featureAgentStarted({ agent: resolved.agent })
    assertIdle({
      featureId: args.featureId,
      agentId: resolved.agent.id,
      message: 'Wait for the current response to finish before changing the model.',
    })
    const active = await activeRunForAgent({
      featureId: args.featureId,
      agent: resolved.agent,
    })
    if (active)
      throw new Error('Wait for the active task run to finish before changing the model.')
    const messages = started
      ? await readAgentTranscript({
          featureId: args.featureId,
          agent: resolved.agent,
          model: resolved.model,
        })
      : (resolved.agent.messages ?? [])
    await discardProcesses({ featureId: args.featureId, agentId: resolved.agent.id })
    await handoffFeatureAgentModel({
      root: props.root,
      featureId: args.featureId,
      agentId: resolved.agent.id,
      modelId: target.id,
      messages,
    })
    return { model: target.id, agentId: resolved.agent.id, handedOff: started }
  }

  const deleteAgent = async (args: { featureId: string; agentId: string }) => {
    assertIdle({
      ...args,
      message: 'This agent is still responding. Try again when it finishes.',
    })
    const result = await deleteFeatureAgent({
      root: props.root,
      featureId: args.featureId,
      agentId: args.agentId,
    })
    await discardProcesses(args)
    return result
  }

  return { stopAgent, setModel, deleteAgent }
}
