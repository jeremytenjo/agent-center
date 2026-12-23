import type { AgentRunnerServices } from './agentRunnerTypes'
import { rm } from 'node:fs/promises'
import { deleteFeatureAgent } from '../../../core/agents/featureAgents/featureAgents'
import { handoffFeatureAgentModel } from '../../../core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import { featureAgentStarted } from '../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { resolveAgentModelConfig } from '../../../core/agents/agentModelSettings/agentModelSettings'
import type { FeatureAgentMessage } from '../../../schemas/state.schema'
import { agentRunId } from './utils/agentRunIds/agentRunIds'
import { createAgentRunnerContext } from './agentRunnerContext/agentRunnerContext'
import { createStartClient } from './startClient/startClient'
import { createSendDsh } from './sendDsh/sendDsh'
import { createAgentClients } from './agentClients/agentClients'
import { createTaskRunMethods } from './taskRunMethods/taskRunMethods'
import { createFeatureAgentTurns } from './featureAgentTurns/featureAgentTurns'

export function createAgentRunner(props: {
  root: string
  command?: string
  dshCommand?: string
}) {
  const context = createAgentRunnerContext(props)
  const {
    clients,
    dshJobs,
    claudePool,
    sentBriefings,
    key,
    dshKey,
    resolveAgent,
    stopClient,
    activeRunForAgent,
  } = context
  const { sendDsh } = createSendDsh(context)
  const { startClient } = createStartClient(context)
  const agentClients = createAgentClients({ ...context, startClient })
  const { readAgentTranscript } = agentClients
  const services: AgentRunnerServices = {
    ...context,
    ...agentClients,
    startClient,
    sendDsh,
  }
  const runner = {
    ...createTaskRunMethods(services),
    stopAgent: async (args: { featureId: string; agentId?: string }) => {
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
    },
    ...createFeatureAgentTurns(services),
    readAgentHistory: async (args: {
      featureId: string
      agentId: string
    }): Promise<FeatureAgentMessage[]> => {
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: args.agentId,
      })
      if (
        !resolved.agent.threadId &&
        !resolved.agent.dshSessionId &&
        (resolved.agent.messages?.length ?? 0) === 0
      )
        return []
      return readAgentTranscript({
        featureId: args.featureId,
        agent: resolved.agent,
        model: resolved.model,
      })
    },
    featureAgentBusy: (args: { featureId: string; agentId: string }): boolean => {
      const chat = clients.get(key(args.featureId, agentRunId(args.agentId)))
      if (chat?.busy) return true
      return Boolean(dshJobs.get(dshKey(args.featureId, args.agentId))?.busy)
    },
    setModel: async (args: { featureId: string; agentId?: string; modelId: string }) => {
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: args.agentId,
      })
      if (resolved.agent.modelId === args.modelId)
        return { model: args.modelId, agentId: resolved.agent.id, handedOff: false }
      const target = await resolveAgentModelConfig({ root: props.root, id: args.modelId })
      const started = featureAgentStarted({ agent: resolved.agent })
      const chatKey = key(args.featureId, agentRunId(resolved.agent.id))
      const chatClient = clients.get(chatKey)
      if (chatClient?.busy)
        throw new Error(
          'Wait for the current response to finish before changing the model.',
        )
      const jobKey = dshKey(args.featureId, resolved.agent.id)
      const job = dshJobs.get(jobKey)
      if (job?.busy)
        throw new Error(
          'Wait for the current response to finish before changing the model.',
        )
      const active = await activeRunForAgent({
        featureId: args.featureId,
        agent: resolved.agent,
      })
      if (active)
        throw new Error(
          'Wait for the active task run to finish before changing the model.',
        )
      const messages = started
        ? await readAgentTranscript({
            featureId: args.featureId,
            agent: resolved.agent,
            model: resolved.model,
          })
        : (resolved.agent.messages ?? [])
      if (chatClient) {
        clients.delete(chatKey)
        await stopClient(chatClient)
      }
      claudePool.stop({ key: jobKey })
      sentBriefings.delete(jobKey)
      if (job) {
        dshJobs.delete(jobKey)
        job.child.kill()
        if (job.patchDirectory)
          void rm(job.patchDirectory, { recursive: true, force: true }).catch(
            () => undefined,
          )
        if (job.questionDirectory)
          void rm(job.questionDirectory, { recursive: true, force: true }).catch(
            () => undefined,
          )
      }
      await handoffFeatureAgentModel({
        root: props.root,
        featureId: args.featureId,
        agentId: resolved.agent.id,
        modelId: target.id,
        messages,
      })
      return { model: target.id, agentId: resolved.agent.id, handedOff: started }
    },
    deleteAgent: async (args: { featureId: string; agentId: string }) => {
      const chatKey = key(args.featureId, agentRunId(args.agentId))
      const client = clients.get(chatKey)
      if (client?.busy)
        throw new Error('This agent is still responding. Try again when it finishes.')
      const jobKey = dshKey(args.featureId, args.agentId)
      const job = dshJobs.get(jobKey)
      if (job?.busy)
        throw new Error('This agent is still responding. Try again when it finishes.')
      const result = await deleteFeatureAgent({
        root: props.root,
        featureId: args.featureId,
        agentId: args.agentId,
      })
      if (client) {
        clients.delete(chatKey)
        await stopClient(client)
      }
      claudePool.stop({ key: jobKey })
      sentBriefings.delete(jobKey)
      if (job) {
        dshJobs.delete(jobKey)
        job.child.kill()
        if (job.patchDirectory)
          void rm(job.patchDirectory, { recursive: true, force: true }).catch(
            () => undefined,
          )
        if (job.questionDirectory)
          void rm(job.questionDirectory, { recursive: true, force: true }).catch(
            () => undefined,
          )
      }
      return result
    },
    close: () => {
      clients.forEach((client) => {
        if (client.busy) client.activity?.finish({ status: 'interrupted' })
        client.child.kill()
      })
      clients.clear()
      claudePool.close()
      dshJobs.forEach((job) => {
        if (job.busy) job.activity.finish({ status: 'interrupted' })
        job.child.kill()
        if (job.patchDirectory)
          void rm(job.patchDirectory, { recursive: true, force: true }).catch(
            () => undefined,
          )
        if (job.questionDirectory)
          void rm(job.questionDirectory, { recursive: true, force: true }).catch(
            () => undefined,
          )
      })
      dshJobs.clear()
    },
  }
  return runner
}
