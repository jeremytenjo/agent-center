import { startCodexTurn } from '../../../../codexTurns/codexTurns'
import type { StartClient } from '../../../startClient/startClient'
import type { AgentRunnerContext } from '../../../agentRunnerContext/agentRunnerContext'
import { createRuntimeActivity } from '../../../../runtimeActivity/runtimeActivity'
import { activityKey } from '../../../../../../core/activity/projectActivity/projectActivity'
import type { DevelopmentSession } from '../../../../../../schemas/activity.schema'
import { FEATURE_AGENT_TYPE_ID } from '../../../../../../schemas/agentType.schema'
import { randomUUID } from 'node:crypto'
import { type AgentModelConnection } from '../../../../../../core/agents/agentModelSettings/agentModelSettings'
import type { AgentModelConfig } from '../../../../../../schemas/agentModel.schema'
import type { AgentRun } from '../../../../../../schemas/state.schema'
import { type PendingAttachment } from '../../../agentRunnerTypes'
import type { createGetAgentClient } from '../getAgentClient/getAgentClient'

/** Starts or steers a turn on a run's thread, recording its activity. */
export function createSendWithConnection(
  context: AgentRunnerContext & { startClient: StartClient } & {
    getClient: ReturnType<typeof createGetAgentClient>['getClient']
  },
) {
  const { props, writeAttachments, getClient } = context
  const sendWithConnection = async (args: {
    featureId: string
    run: AgentRun
    message: string
    attachments?: PendingAttachment[]
    connection: AgentModelConnection
    model: AgentModelConfig
    workspaceId?: string
    planVersion?: string
    newThread?: boolean
    recordUser?: boolean
    storeUser?: (session?: DevelopmentSession) => Promise<void>
    effort?: string
    runtimeRoot?: string
  }) => {
    const client = await getClient({
      featureId: args.featureId,
      run: args.run,
      connection: args.connection,
      allowRestart: true,
      cwd: args.runtimeRoot,
    })
    const prepared = await writeAttachments({
      featureId: args.featureId,
      attachments: args.attachments,
    })
    const text = [args.message, prepared.text].filter(Boolean).join('\n\n')
    const input = [{ type: 'text', text, text_elements: [] }]
    try {
      if (client.busy) {
        await args.storeUser?.(client.activity?.session())
        if (!client.turnId)
          throw new Error('The current turn is starting; try again shortly.')
        await client.call('turn/steer', {
          threadId: args.run.threadId,
          expectedTurnId: client.turnId,
          input,
        })
        if (args.recordUser)
          client.activity?.recordUserMessage({ id: randomUUID(), text: args.message })
        return { delivered: true }
      }
      const activity = createRuntimeActivity({
        root: props.root,
        model: args.model,
        nativeSessionId: args.run.threadId,
        runSession:
          args.run.taskId && ['starting', 'running'].includes(args.run.status)
            ? {
                id: activityKey({ parts: [args.featureId, args.run.id, 'run'] }),
                startedAt: args.run.startedAt,
              }
            : undefined,
        identity: {
          featureId: args.featureId,
          agentId: args.run.agentId,
          conversationId: args.run.agentId,
          agentTypeId: FEATURE_AGENT_TYPE_ID,
          taskId: args.run.taskId || undefined,
          runId: args.run.taskId ? args.run.id : undefined,
          planVersion: args.run.planVersion || args.planVersion,
          workspaceId: args.workspaceId,
        },
      })
      client.activity = activity
      activity.start()
      if (args.run.threadId && !args.newThread)
        activity.setNativeSession({ id: args.run.threadId, resumed: true })
      client.busy = true
      client.progress = ''
      client.stopped = false
      if (args.recordUser) activity.recordUserMessage({ id: 'user', text: args.message })
      try {
        await args.storeUser?.(activity.session())
        await startCodexTurn({
          client,
          params: {
            threadId: args.run.threadId,
            input,
            model: args.model.model,
            ...(args.effort ? { effort: args.effort } : {}),
          },
        })
        return { delivered: true }
      } catch (error) {
        activity.finish({ status: 'failed' })
        client.busy = false
        throw error
      }
    } catch (error) {
      await prepared.cleanup()
      throw error
    }
  }
  return { sendWithConnection }
}
