import { randomUUID } from 'node:crypto'
import { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'
import { loadFeatureDetail } from '../../features/loadFeatureDetail/loadFeatureDetail'
import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'
import { validateFeature } from '../../validation/validateFeature/validateFeature'
import { resolvePlanApproval } from '../../approvals/resolvePlanApproval/resolvePlanApproval'
import { deriveTaskReadiness } from '../../tasks/deriveTaskReadiness/deriveTaskReadiness'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { featureAgentById } from '../featureAgents/featureAgents'
import { readFeatureAgents } from '../featureAgents/featureAgentStore/featureAgentStore'
import type { AgentRun } from '../../../schemas/state.schema'

export async function reserveRun(props: {
  root: string
  featureId: string
  taskId: string
}): Promise<{ run: AgentRun }> {
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  const { detail } = await loadFeatureDetail({
    root: props.root,
    featureId: props.featureId,
  })
  if (detail.validation.errors.length || !detail.summary.approval.approved) {
    throw new AgentCenterError({
      code: ERROR_CODES.validationFailed,
      message: 'The current feature plan is not approved or has validation errors.',
    })
  }
  const run: AgentRun = {
    id: randomUUID(),
    taskId: props.taskId,
    planVersion: bundle.planVersion,
    status: 'starting',
    startedAt: new Date().toISOString(),
    ownerPid: process.pid,
  }
  await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.featureId,
    stateFile: bundle.stateFile,
    expectedRevision: bundle.state.revision,
    mutate: async (state) => {
      const latest = await loadFeatureBundle({
        root: props.root,
        featureId: props.featureId,
      })
      if (
        latest.planVersion !== bundle.planVersion ||
        validateFeature({
          feature: latest.feature,
          state,
          planVersion: latest.planVersion,
          loaderDiagnostics: latest.diagnostics,
        }).blocking
      ) {
        throw new AgentCenterError({
          code: ERROR_CODES.validationFailed,
          message: 'The plan changed or is no longer valid.',
        })
      }
      const approval = resolvePlanApproval({
        feature: bundle.feature,
        planVersion: bundle.planVersion,
        approvals: state.plan.approvals,
        sectionApprovals: state.sectionApprovals,
      })
      const readiness = deriveTaskReadiness({
        feature: bundle.feature,
        state,
        planVersion: bundle.planVersion,
        planApproved: approval.approved,
      })
      if (
        !readiness.tasks.find((task) => task.task.id === props.taskId)?.ready ||
        (state.agentRuns ?? []).some((candidate) =>
          ['starting', 'running'].includes(candidate.status),
        )
      ) {
        throw new AgentCenterError({
          code: ERROR_CODES.conflict,
          message: 'Task is not ready or this feature already has an active agent.',
        })
      }
      const task = bundle.feature.tasks.find(
        (candidate) => candidate.id === props.taskId,
      )!
      const writable = new Set(
        task.files.filter((file) => file.operation !== 'reuse').map((file) => file.path),
      )
      const conflict = bundle.feature.tasks.some(
        (other) =>
          other.id !== task.id &&
          (['in_progress', 'implemented', 'in_review'].includes(
            state.tasks[other.id]?.status ?? '',
          ) ||
            (state.agentRuns ?? []).some(
              (run) =>
                run.taskId === other.id && ['starting', 'running'].includes(run.status),
            )) &&
          other.files.some(
            (file) => file.operation !== 'reuse' && writable.has(file.path),
          ),
      )
      if (conflict)
        throw new AgentCenterError({
          code: ERROR_CODES.conflict,
          message: 'A task with overlapping files is already active.',
        })
      const agentsState = readFeatureAgents({ state })
      const agent = featureAgentById({
        agents: agentsState.agents,
        activeAgentId: agentsState.activeAgentId,
      })
      run.agentId = agent.id
      if (agent.threadId) run.threadId = agent.threadId
      return {
        state: {
          ...state,
          agentRuns: [...(state.agentRuns ?? []), run],
          featureAgents: agentsState.agents,
          activeFeatureAgentId: agentsState.activeAgentId,
          featureAgentThreadId: agent.threadId,
          featureAgentModel: agent.modelId,
          featureAgentDshSessionId: agent.dshSessionId,
          featureAgentMessages: agent.messages,
        },
        result: run,
      }
    },
  })
  return { run }
}

export async function updateRun(props: {
  root: string
  featureId: string
  runId: string
  patch: Partial<Pick<AgentRun, 'status' | 'threadId' | 'error' | 'finishedAt'>>
  expectedStatuses?: AgentRun['status'][]
}): Promise<{ run: AgentRun }> {
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  const result = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.featureId,
    stateFile: bundle.stateFile,
    mutate: (state) => {
      const current = (state.agentRuns ?? []).find((run) => run.id === props.runId)
      if (!current)
        throw new AgentCenterError({
          code: ERROR_CODES.invalidArguments,
          message: 'Agent run not found.',
        })
      if (props.expectedStatuses && !props.expectedStatuses.includes(current.status))
        return { state, result: current }
      const run = { ...current, ...props.patch }
      const agentsState = readFeatureAgents({ state })
      const agents =
        props.patch.threadId && current.agentId
          ? agentsState.agents.map((agent) =>
              agent.id === current.agentId
                ? { ...agent, threadId: props.patch.threadId }
                : agent,
            )
          : agentsState.agents
      const active =
        agents.find((agent) => agent.id === agentsState.activeAgentId) ?? agents[0]
      return {
        state: {
          ...state,
          agentRuns: (state.agentRuns ?? []).map((candidate) =>
            candidate.id === run.id ? run : candidate,
          ),
          featureAgents: agents,
          activeFeatureAgentId: active.id,
          featureAgentThreadId: active.threadId,
          featureAgentModel: active.modelId,
          featureAgentDshSessionId: active.dshSessionId,
          featureAgentMessages: active.messages,
        },
        result: run,
      }
    },
  })
  return { run: result.result }
}
