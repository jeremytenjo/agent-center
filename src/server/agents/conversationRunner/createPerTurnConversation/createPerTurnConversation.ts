import type { PerTurnEvent } from '../../claudeStream/claudeStream'
import { freshSessionMessage } from '../../claudeStream/missingClaudeSession/missingClaudeSession'
import { createRuntimeTurnHandlers } from '../../turnEngine/runtimeTurnHandlers/runtimeTurnHandlers'
import { updateAgentConversationRuntime } from '../../../../core/agents/agentConversations/agentConversations'
import { createClaudeProcessPool } from '../../claudeProcessPool/createClaudeProcessPool'
import { conversationInstructions } from '../../conversationInstructions/conversationInstructions'
import { type ConversationCapabilities } from '../utils/conversationCapabilities/conversationCapabilities'
import {
  type DshEvent,
  type DshJob,
  type ResolvedConversation,
} from '../conversationRunnerTypes'
import { isSetupConversation } from '../utils/isSetupConversation/isSetupConversation'
import {
  preparePerTurnLaunch,
  type PerTurnArgs,
} from './preparePerTurnLaunch/preparePerTurnLaunch'
import { startPerTurnProcess } from './startPerTurnProcess/startPerTurnProcess'
import { handlePerTurnEvent } from './handlePerTurnEvent/handlePerTurnEvent'
import { settlePerTurnJob, type PerTurnResult } from './settlePerTurnJob/settlePerTurnJob'

export function createPerTurnConversation(props: {
  root: string
  dshJobs: Map<string, DshJob>
  claudePool: ReturnType<typeof createClaudeProcessPool>['pool']
  enqueueSettle: <T>(operation: () => Promise<T>) => Promise<T>
  capabilitiesFor: (
    conversation: ResolvedConversation['conversation'],
  ) => Promise<ConversationCapabilities>
  promptFor: (
    conversation: ResolvedConversation['conversation'],
    capabilities: ConversationCapabilities,
  ) => ReturnType<typeof conversationInstructions>
  /** Called once a failed turn settled, with the failure it recorded. */
  onTurnFailed?: (input: { conversationId: string; failure: string }) => void
}) {
  const { root, dshJobs, claudePool, enqueueSettle } = props

  const finishDsh = (job: DshJob, result: PerTurnResult): void => {
    if (job.finished) return
    job.finished = true
    job.progress = ''
    void enqueueSettle(async () => {
      const failure = await settlePerTurnJob({ root, job, result })
      if (failure)
        props.onTurnFailed?.({ conversationId: result.conversationId, failure })
    })
  }

  const sendDsh = async (args: PerTurnArgs): Promise<{ delivered: boolean }> => {
    const launch = await preparePerTurnLaunch({ ...props, args })
    const conversationId = args.conversation.id
    const { handlers } = createRuntimeTurnHandlers({
      runtime: launch.runtime,
      onEvent: (event) => handleEvent(event),
      onError: (error) => finishDsh(job, { conversationId, error: error.message }),
      onExit: ({ code, stderr }) => {
        if (job.finished) return
        const error = job.stopped
          ? undefined
          : stderr.trim() || `${launch.runtimeLabel} exited with code ${String(code)}.`
        finishDsh(job, { conversationId, ...(error ? { error } : {}) })
      },
    })
    const started = await startPerTurnProcess({
      root,
      args,
      launch,
      claudePool,
      handlers,
      onEvent: (event) => handleEvent(event),
    })
    const job: DshJob = {
      runtime: launch.runtime,
      activity: args.activity,
      setupConversation: isSetupConversation(args.conversation),
      child: started.child,
      antigravity: started.antigravity,
      busy: true,
      progress: 'Starting agent…',
      runtimeRoot: launch.runtimeRoot,
      baseline: launch.changesBaseline,
      startRevision: launch.startRevision,
      questionDirectory: started.questionDirectory,
      turnDirectories: started.turnDirectories,
      end: started.end,
      activities: [],
      sequence: 0,
    }
    dshJobs.set(conversationId, job)
    const handleEvent = (event: DshEvent | PerTurnEvent): void =>
      handlePerTurnEvent({
        root,
        event,
        job,
        args,
        launch,
        enqueueSettle,
        finish: (result) => finishDsh(job, result),
        restartInFreshSession: () => void restartInFreshSession(job, args),
      })
    void started.antigravity?.run()
    return { delivered: true }
  }

  // Claude could not resume the stored session (it was saved under another
  // Claude account or folder). Forget it and run the same turn in a new
  // session that gets the earlier thread as context.
  const restartInFreshSession = async (job: DshJob, args: PerTurnArgs): Promise<void> => {
    job.end()
    claudePool.stop({ key: args.conversation.id })
    try {
      await enqueueSettle(() =>
        updateAgentConversationRuntime({
          root,
          id: args.conversation.id,
          patch: { dshSessionId: null },
        }),
      )
      await sendDsh({
        ...args,
        conversation: { ...args.conversation, dshSessionId: undefined },
        message: freshSessionMessage({
          messages: args.conversation.messages,
          message: args.message,
        }),
        freshSession: true,
      })
    } catch (error) {
      job.finished = false
      finishDsh(job, {
        conversationId: args.conversation.id,
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  return { sendDsh }
}
