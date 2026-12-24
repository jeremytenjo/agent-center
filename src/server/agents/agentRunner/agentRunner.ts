import type { AgentRunnerServices } from './agentRunnerTypes'
import type { FeatureAgentMessage } from '../../../schemas/state.schema'
import { agentRunId } from './utils/agentRunIds/agentRunIds'
import { createAgentRunnerContext } from './agentRunnerContext/agentRunnerContext'
import { createStartClient } from './startClient/startClient'
import { createSendDsh } from './sendDsh/sendDsh'
import { createAgentClients } from './agentClients/agentClients'
import { createTaskRunMethods } from './taskRunMethods/taskRunMethods'
import { createFeatureAgentTurns } from './featureAgentTurns/featureAgentTurns'
import {
  createFeatureAgentControls,
  removeJobDirectories,
} from './featureAgentControls/featureAgentControls'

export function createAgentRunner(props: {
  root: string
  command?: string
  dshCommand?: string
}) {
  const context = createAgentRunnerContext(props)
  const { clients, dshJobs, claudePool, key, dshKey, resolveAgent } = context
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
    ...createFeatureAgentControls(services),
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
        removeJobDirectories({ job })
      })
      dshJobs.clear()
    },
  }
  return runner
}
