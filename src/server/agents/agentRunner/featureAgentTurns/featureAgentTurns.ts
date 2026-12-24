import type { AgentRunnerServices } from '../agentRunnerTypes'
import { createInspectFeatureAgent } from './utils/inspectFeatureAgent/inspectFeatureAgent'
import { createFeatureAgentInteractions } from './utils/featureAgentInteractions/featureAgentInteractions'
import { createSendFeatureMessage } from './utils/sendFeatureMessage/sendFeatureMessage'

export function createFeatureAgentTurns(services: AgentRunnerServices) {
  const { inspectFeature } = createInspectFeatureAgent(services)
  const { respondToApproval, answerQuestion } = createFeatureAgentInteractions(services)
  const { sendFeature } = createSendFeatureMessage(services)
  return {
    inspectFeature,
    respondToApproval,
    answerQuestion,
    sendFeature,
  }
}
