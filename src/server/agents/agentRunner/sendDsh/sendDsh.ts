import type { AgentRunnerContext } from '../agentRunnerContext/agentRunnerContext'
import { type PerTurnEvent } from '../../claudeStream/claudeStream'
import { createRuntimeTurnHandlers } from '../../turnEngine/runtimeTurnHandlers/runtimeTurnHandlers'
import { type DshJob, type DshEvent } from '../agentRunnerTypes'
import { prepareDshTurn, type SendDshArgs } from './utils/prepareDshTurn/prepareDshTurn'
import { startDshProcess } from './utils/startDshProcess/startDshProcess'
import {
  finishDshTurn,
  type DshTurnResult,
  type DshTurnState,
} from './utils/finishDshTurn/finishDshTurn'
import { handleDshEvent } from './utils/handleDshEvent/handleDshEvent'

export function createSendDsh(context: AgentRunnerContext) {
  const { dshJobs, sentBriefings } = context
  const sendDsh = async (args: SendDshArgs): Promise<{ delivered: boolean }> => {
    const turn = await prepareDshTurn({ context, args })
    const state: DshTurnState = {
      finished: false,
      sessionWrite: Promise.resolve(),
      turnDirectories: [],
    }
    const finish = (result: DshTurnResult) =>
      finishDshTurn({ context, turn, job, started, state, result, retry: sendDsh })
    const handleEvent = (event: DshEvent | PerTurnEvent) =>
      handleDshEvent({ context, turn, job, state, event, finish })
    const { handlers } = createRuntimeTurnHandlers({
      runtime: turn.runtime,
      onEvent: (event) => handleEvent(event),
      onError: (error) => {
        void finish({ error: error.message })
      },
      onExit: ({ code, stderr }) => {
        if (!state.finished)
          void finish({
            error: job.stopped
              ? 'Stopped by user.'
              : stderr.trim() || `${turn.runtimeLabel} exited with code ${String(code)}.`,
          })
      },
    })
    const started = await startDshProcess({
      context,
      turn,
      handlers,
      onEvent: handleEvent,
      turnDirectories: state.turnDirectories,
    })
    turn.activity.start()
    sentBriefings.set(turn.jobKey, turn.briefing)
    const job: DshJob = {
      activity: turn.activity,
      child: started.child,
      busy: true,
      progress: `Starting ${turn.runtimeLabel}…`,
      antigravity: started.antigravity,
      thinking: '',
      providerActivities: [],
      sequence: 0,
      ...(started.patchDirectory ? { patchDirectory: started.patchDirectory } : {}),
      ...(started.questionDirectory
        ? { questionDirectory: started.questionDirectory }
        : {}),
    }
    dshJobs.set(turn.jobKey, job)
    void started.antigravity?.run()
    return { delivered: true }
  }
  return { sendDsh }
}

export type SendDsh = ReturnType<typeof createSendDsh>['sendDsh']
