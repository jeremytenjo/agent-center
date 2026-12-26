import type { FeatureDefinition } from '../../../../schemas/feature.schema'
import type { FeatureState, TaskState } from '../../../../schemas/state.schema'
import {
  requireTask,
  nowIso,
  requireCurrentPlan,
  historyEntry,
} from '../taskLifecycleShared'
import {
  assertTaskFilesAvailable,
  assertClaimOwner,
} from '../taskLifecycleGuards/taskLifecycleGuards'
import { inspectTaskScope } from '../../inspectTaskScope/inspectTaskScope'
import { resolveFeaturesRoot } from '../../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { randomUUID } from 'node:crypto'
import { taskScopeVersion } from '../../taskScopeVersion/taskScopeVersion'
import { AgentCenterError, ERROR_CODES } from '../../../errors/AgentCenterError'
import { mutateFeatureState } from '../../../repositories/stateRepository/stateRepository'
import { assertFeatureWritable } from '../../../features/assertFeatureWritable/assertFeatureWritable'
import { getTaskState } from '../../getTaskState/getTaskState'
import { deriveTaskReadiness } from '../../deriveTaskReadiness/deriveTaskReadiness'

export async function claimTask(props: {
  feature: FeatureDefinition
  stateFile: string
  planVersion: string
  taskId: string
  agent: string
  session?: string
  expectedRevision?: number
  root?: string
  worktreeRoot?: string
  model?: string
  provider?: string
  now?: string
}): Promise<{ state: FeatureState; taskState: TaskState; session: string }> {
  const task = requireTask({ feature: props.feature, taskId: props.taskId })
  const worktreeRoot = props.worktreeRoot ?? props.root
  if (worktreeRoot) {
    await assertTaskFilesAvailable({
      root: worktreeRoot,
      taskId: task.id,
      files: task.files,
    })
  }
  const baseline = worktreeRoot
    ? inspectTaskScope({
        root: worktreeRoot,
        files: task.files,
        featureId: props.feature.id,
        featuresPath: (await resolveFeaturesRoot({ root: props.root ?? worktreeRoot }))
          .featuresPath,
      })
    : undefined
  const session = props.session?.trim() || `session-${randomUUID()}`
  const agent = props.agent.trim()
  if (!agent) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A claiming agent name is required.',
    })
  }
  const at = nowIso(props.now)

  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: (state) => {
      requireCurrentPlan({
        feature: props.feature,
        state,
        planVersion: props.planVersion,
      })
      assertFeatureWritable({ state, featureId: props.feature.id })
      const current = getTaskState({
        feature: props.feature,
        state,
        taskId: task.id,
      })
      if (
        current.claimedBy &&
        ['in_progress', 'implemented', 'in_review'].includes(current.status)
      ) {
        throw new AgentCenterError({
          code: ERROR_CODES.taskClaimed,
          message: `Task ${task.id} is already claimed by ${current.claimedBy}.`,
          details: {
            taskId: task.id,
            claimedBy: current.claimedBy,
            claimSession: current.claimSession,
            claimedAt: current.claimedAt,
            hint: 'Use the recover command if the session was interrupted.',
          },
        })
      }
      if (current.status === 'verified') {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Task ${task.id} is already verified.`,
        })
      }

      const readiness = deriveTaskReadiness({
        feature: props.feature,
        state,
        planVersion: props.planVersion,
        planApproved: true,
      })
      const taskReadiness = readiness.tasks.find(
        (candidate) => candidate.task.id === task.id,
      )
      if (!taskReadiness?.ready) {
        throw new AgentCenterError({
          code: ERROR_CODES.taskNotReady,
          message: `Task ${task.id} is not ready to claim.`,
          details: { taskId: task.id, blockers: taskReadiness?.blockers ?? [] },
        })
      }

      const nextTaskState: TaskState = {
        ...current,
        status: 'in_progress',
        claimedBy: agent,
        claimSession: session,
        claimedAt: at,
        planVersion: props.planVersion,
        scopeVersion: taskScopeVersion({ feature: props.feature, taskId: task.id }),
        scopeRequest: undefined,
        implementationBaseRevision: current.history.some(
          (event) => event.to === 'verified',
        )
          ? (current.implementationBaseRevision ?? current.baseRevision)
          : undefined,
        ...(baseline?.baseRevision ? { baseRevision: baseline.baseRevision } : {}),
        ...(baseline ? { claimChangedFiles: baseline.changedFiles } : {}),
        ...(props.model ? { implementationModel: props.model } : {}),
        ...(props.provider ? { implementationProvider: props.provider } : {}),
        updatedAt: at,
        blockedReason: undefined,
        changesRequiredReason: undefined,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'in_progress',
            at,
            actor: agent,
            session,
            reason: 'Task claimed',
          }),
        ],
      }
      return {
        state: {
          ...state,
          tasks: { ...state.tasks, [task.id]: nextTaskState },
        },
        result: nextTaskState,
      }
    },
  })

  return { state: mutated.state, taskState: mutated.result, session }
}

export async function releaseTask(props: {
  root?: string
  feature: FeatureDefinition
  stateFile: string
  taskId: string
  agent: string
  session: string
  reason?: string
  force?: boolean
  expectedRevision?: number
  now?: string
}): Promise<{ state: FeatureState; taskState: TaskState }> {
  const task = requireTask({ feature: props.feature, taskId: props.taskId })
  const at = nowIso(props.now)
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: (state) => {
      assertFeatureWritable({ state, featureId: props.feature.id })
      const current = getTaskState({
        feature: props.feature,
        state,
        taskId: task.id,
      })
      assertClaimOwner({
        taskState: current,
        taskId: task.id,
        agent: props.agent,
        session: props.session,
        force: props.force,
      })
      if (current.status === 'verified' || current.status === 'todo') {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Task ${task.id} is ${current.status}; there is no active claim to release.`,
        })
      }
      const nextTaskState: TaskState = {
        ...current,
        status: 'todo',
        claimedBy: undefined,
        claimSession: undefined,
        claimedAt: undefined,
        updatedAt: at,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'todo',
            at,
            actor: props.agent,
            session: props.session,
            reason: props.reason ?? 'Claim released',
          }),
        ],
      }
      return {
        state: {
          ...state,
          tasks: { ...state.tasks, [task.id]: nextTaskState },
        },
        result: nextTaskState,
      }
    },
  })
  return { state: mutated.state, taskState: mutated.result }
}

export async function recoverStaleClaims(props: {
  root?: string
  feature: FeatureDefinition
  stateFile: string
  olderThanMinutes: number
  agent: string
  expectedRevision?: number
  now?: string
}): Promise<{ state: FeatureState; recoveredTaskIds: string[] }> {
  const now = props.now ? new Date(props.now) : new Date()
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: (state) => {
      assertFeatureWritable({ state, featureId: props.feature.id })
      const recovered: string[] = []
      const nextTasks = { ...state.tasks }
      for (const task of props.feature.tasks) {
        const current = state.tasks[task.id]
        if (!current?.claimedAt) continue
        if (!['in_progress', 'implemented', 'in_review'].includes(current.status))
          continue
        const ageMinutes =
          (now.getTime() - new Date(current.claimedAt).getTime()) / 60_000
        if (ageMinutes < props.olderThanMinutes) continue
        const nextTaskState: TaskState = {
          ...current,
          status: 'todo',
          claimedBy: undefined,
          claimSession: undefined,
          claimedAt: undefined,
          updatedAt: now.toISOString(),
          history: [
            ...current.history,
            historyEntry({
              from: current.status,
              to: 'todo',
              at: now.toISOString(),
              actor: props.agent,
              reason: `Recovered stale claim from ${current.claimedBy ?? 'unknown'} older than ${props.olderThanMinutes} minutes`,
            }),
          ],
        }
        nextTasks[task.id] = nextTaskState
        recovered.push(task.id)
      }
      return {
        state: { ...state, tasks: nextTasks },
        result: recovered,
      }
    },
  })
  return { state: mutated.state, recoveredTaskIds: mutated.result }
}
