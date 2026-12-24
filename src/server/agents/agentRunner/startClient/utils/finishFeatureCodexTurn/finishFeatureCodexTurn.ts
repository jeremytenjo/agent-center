import { updateRun } from '../../../../../../core/agents/agentRuns/agentRuns'
import { noteFeatureAgentActivity } from '../../../../../../core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import { loadFeatureBundle } from '../../../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import type { AgentRunnerContext } from '../../../agentRunnerContext/agentRunnerContext'
import type { Client } from '../../../agentRunnerTypes'

const LIVE_STATUSES: ('starting' | 'running')[] = ['starting', 'running']

/**
 * Records a finished Codex turn of a feature agent: its activity, the reply
 * or failure in the agent's transcript, and the run's final status.
 */
export async function finishFeatureCodexTurn(props: {
  context: AgentRunnerContext
  client: Client
  featureId: string
  runId: string
  status: string | undefined
  failure: string
}): Promise<void> {
  const { client, featureId, runId, status, failure } = props
  const root = props.context.props.root
  client.busy = false
  client.approvals = []
  client.activity?.finish({
    status:
      status === 'completed' || status === 'interrupted'
        ? status
        : client.stopped
          ? 'interrupted'
          : 'failed',
    observedTurn: status === 'completed',
  })
  const { state } = await loadFeatureBundle({ root, featureId })
  const run = (state.agentRuns ?? []).find((candidate) => candidate.id === runId)
  const agentId = runId.startsWith('agent:') ? runId.slice('agent:'.length) : run?.agentId
  const stopped = Boolean(client.stopped)
  client.stopped = false
  if (agentId && !stopped)
    void noteFeatureAgentActivity({
      root,
      featureId,
      agentId,
      role: status === 'completed' ? 'agent' : 'error',
      text: client.progress || (status === 'completed' ? '' : failure),
    }).catch(() => undefined)
  // A failed turn leaves no agent message in the thread, so record the
  // reason in the transcript. Otherwise the run looks idle with no reply
  // and the supervisor settles it as interrupted instead of failed.
  if (agentId && !stopped && status !== 'completed') {
    void props.context
      .appendMessages({
        featureId,
        agentId,
        messages: [{ role: 'error', text: failure }],
      })
      .catch(() => undefined)
  }
  if (run && LIVE_STATUSES.includes(run.status as 'starting' | 'running'))
    await updateRun({
      root,
      featureId,
      runId,
      expectedStatuses: LIVE_STATUSES,
      patch: {
        status:
          status === 'completed'
            ? 'completed'
            : status === 'interrupted'
              ? 'interrupted'
              : 'failed',
        finishedAt: new Date().toISOString(),
        ...(status === 'completed' ? {} : { error: failure }),
      },
    })
}

/** Marks a run interrupted when its app server exited while the run was live. */
export async function interruptFeatureRun(props: {
  root: string
  featureId: string
  runId: string
}): Promise<void> {
  const { state } = await loadFeatureBundle({
    root: props.root,
    featureId: props.featureId,
  })
  const run = (state.agentRuns ?? []).find((candidate) => candidate.id === props.runId)
  if (run && LIVE_STATUSES.includes(run.status as 'starting' | 'running'))
    await updateRun({
      ...props,
      expectedStatuses: LIVE_STATUSES,
      patch: {
        status: 'interrupted',
        error: 'Codex app-server exited. Resume the conversation from Agent Center.',
        finishedAt: new Date().toISOString(),
      },
    })
}
