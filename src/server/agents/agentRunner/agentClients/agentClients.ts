import type { StartClient } from '../startClient/startClient'
import type { AgentRunnerContext } from '../agentRunnerContext/agentRunnerContext'
import { createGetAgentClient } from './utils/getAgentClient/getAgentClient'
import { createEnsureAgentThread } from './utils/ensureAgentThread/ensureAgentThread'
import { createReadAgentTranscript } from './utils/readAgentTranscript/readAgentTranscript'
import { createInspectAgentConversation } from './utils/inspectAgentConversation/inspectAgentConversation'
import { createInspectRun } from './utils/inspectRun/inspectRun'
import { createSendWithConnection } from './utils/sendWithConnection/sendWithConnection'

export function createAgentClients(
  context: AgentRunnerContext & { startClient: StartClient },
) {
  const { getClient } = createGetAgentClient(context)
  const { ensureAgentThread } = createEnsureAgentThread(context)
  const { readAgentTranscript } = createReadAgentTranscript({ ...context, getClient })
  const { inspectAgentConversation } = createInspectAgentConversation({
    ...context,
    getClient,
    ensureAgentThread,
  })
  const { inspectRun } = createInspectRun({ ...context, getClient })
  const { sendWithConnection } = createSendWithConnection({ ...context, getClient })
  return {
    getClient,
    ensureAgentThread,
    readAgentTranscript,
    inspectAgentConversation,
    inspectRun,
    sendWithConnection,
  }
}

export type AgentClients = ReturnType<typeof createAgentClients>
