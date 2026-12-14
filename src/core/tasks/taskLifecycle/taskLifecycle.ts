import { resolveFeaturesRoot } from '../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { randomUUID } from 'node:crypto'
import { stat } from 'node:fs/promises'

import type { FeatureDefinition } from '../../../schemas/feature.schema'
import type { FeatureState, TaskState, TaskStatus } from '../../../schemas/state.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { resolvePlanApproval } from '../../approvals/resolvePlanApproval/resolvePlanApproval'
import { resolveRepositoryPath } from '../../repositories/repositoryScanner/scanRepository/scanRepository'
import { mutateFeatureState } from '../../repositories/stateRepository/stateRepository'
import { deriveTaskReadiness } from '../deriveTaskReadiness/deriveTaskReadiness'
import { deriveTaskRisk } from '../deriveTaskRisk/deriveTaskRisk'
import { inspectTaskScope } from '../inspectTaskScope/inspectTaskScope'
import { integrateMainIntoWorktree } from '../../features/integrateMainIntoWorktree/integrateMainIntoWorktree'
import { getTaskState } from '../getTaskState/getTaskState'
import {
  captureVerifiedRevision,
  isGitWorktree,
} from '../../features/mergeGate/mergeGate'
import { assertFeatureWritable } from '../../features/assertFeatureWritable/assertFeatureWritable'

export const ALLOWED_TASK_TRANSITIONS: Record<TaskStatus, TaskStatus[]> = {
  todo: ['in_progress', 'blocked'],
  in_progress: ['implemented', 'blocked', 'todo'],
  implemented: ['in_review', 'changes_required', 'blocked', 'todo'],
  in_review: ['verified', 'changes_required', 'blocked'],
  verified: [],
  blocked: ['todo', 'in_progress'],
  changes_required: ['in_progress', 'blocked', 'todo'],
}

function nowIso(value?: string): string {
  return value ?? new Date().toISOString()
}

function historyEntry(props: {
  from: TaskStatus
  to: TaskStatus
  at: string
  actor: string
  session?: string
  reason?: string
}): TaskState['history'][number] {
  return {
    from: props.from,
    to: props.to,
    at: props.at,
    actor: props.actor,
    ...(props.session ? { session: props.session } : {}),
    ...(props.reason ? { reason: props.reason } : {}),
  }
}

function requireTask(props: {
  feature: FeatureDefinition
  taskId: string
}): FeatureDefinition['tasks'][number] {
  const task = props.feature.tasks.find((candidate) => candidate.id === props.taskId)
  if (!task) {
    throw new AgentCenterError({
      code: ERROR_CODES.taskNotFound,
      message: `Task ${props.taskId} does not exist in feature ${props.feature.id}.`,
      details: { taskId: props.taskId, featureId: props.feature.id },
    })
  }
  return task
}

function requireCurrentPlan(props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
}): void {
  const approval = resolvePlanApproval({
    planVersion: props.planVersion,
    approvals: props.state.plan.approvals,
    sectionApprovals: props.state.sectionApprovals,
  })
  if (!approval.approved) {
    throw new AgentCenterError({
      code: approval.stale ? ERROR_CODES.planStale : ERROR_CODES.planNotApproved,
      message: `Plan ${props.planVersion} is not approved for feature ${props.feature.id}.`,
      details: {
        featureId: props.feature.id,
        planVersion: props.planVersion,
        latestApprovedPlanVersion: props.state.plan.approvedPlanVersion,
      },
    })
  }
}

async function assertTaskFilesAvailable(props: {
  root: string
  taskId: string
  files: FeatureDefinition['tasks'][number]['files']
}): Promise<void> {
  for (const file of props.files) {
    if (file.operation === 'create') continue
    const resolved = await resolveRepositoryPath({ root: props.root, path: file.path })
    const info = await stat(resolved.absolutePath).catch(() => null)
    if (!info?.isFile()) {
      throw new AgentCenterError({
        code: ERROR_CODES.taskNotReady,
        message: `Task ${props.taskId} cannot be claimed: ${file.operation} file ${file.path} does not exist.`,
        details: { taskId: props.taskId, path: file.path, operation: file.operation },
      })
    }
  }
}

function assertClaimOwner(props: {
  taskState: TaskState
  taskId: string
  agent: string
  session: string
  force?: boolean
}): void {
  if (props.force) return
  if (
    props.taskState.claimedBy !== props.agent ||
    props.taskState.claimSession !== props.session
  ) {
    throw new AgentCenterError({
      code: ERROR_CODES.conflict,
      message: `Task ${props.taskId} is claimed by ${props.taskState.claimedBy ?? 'nobody'} (${props.taskState.claimSession ?? 'no session'}), not ${props.agent} (${props.session}).`,
      details: {
        taskId: props.taskId,
        claimedBy: props.taskState.claimedBy,
        claimSession: props.taskState.claimSession,
      },
    })
  }
}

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
      const current = getTaskState({ feature: props.feature, state, taskId: task.id })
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

export async function completeTask(props: {
  feature: FeatureDefinition
  stateFile: string
  planVersion: string
  taskId: string
  agent: string
  session: string
  note?: string
  expectedRevision?: number
  root?: string
  worktreeRoot?: string
  now?: string
}): Promise<{
  state: FeatureState
  taskState: TaskState
  scope?: ReturnType<typeof inspectTaskScope>
}> {
  const task = requireTask({ feature: props.feature, taskId: props.taskId })
  const at = nowIso(props.now)
  let lastScope: ReturnType<typeof inspectTaskScope> | undefined
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: async (state) => {
      requireCurrentPlan({
        feature: props.feature,
        state,
        planVersion: props.planVersion,
      })
      assertFeatureWritable({ state, featureId: props.feature.id })
      const current = getTaskState({ feature: props.feature, state, taskId: task.id })
      assertClaimOwner({
        taskState: current,
        taskId: task.id,
        agent: props.agent,
        session: props.session,
      })
      if (current.status !== 'in_progress') {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Task ${task.id} is ${current.status}; only an in_progress task can be completed by its implementer.`,
        })
      }
      if (current.planVersion && current.planVersion !== props.planVersion) {
        throw new AgentCenterError({
          code: ERROR_CODES.planStale,
          message: `Task ${task.id} was claimed under plan ${current.planVersion}; the current plan is ${props.planVersion}.`,
        })
      }
      const scopeRoot = props.worktreeRoot ?? props.root
      const scope = scopeRoot
        ? inspectTaskScope({
            root: scopeRoot,
            files: task.files,
            featureId: props.feature.id,
            featuresPath: (await resolveFeaturesRoot({ root: props.root ?? scopeRoot }))
              .featuresPath,
            ...(current.baseRevision ? { baseRevision: current.baseRevision } : {}),
            ...(current.claimChangedFiles
              ? { claimChangedFiles: current.claimChangedFiles }
              : {}),
          })
        : undefined
      lastScope = scope
      if (scope?.outOfScopeFiles.length) {
        throw new AgentCenterError({
          code: ERROR_CODES.taskScopeViolation,
          message: `Task ${task.id} changed files outside its declared scope: ${scope.outOfScopeFiles.join(', ')}.`,
          details: {
            taskId: task.id,
            outOfScopeFiles: scope.outOfScopeFiles,
            allowedFiles: task.files
              .filter((file) => file.operation !== 'reuse')
              .map((file) => file.path),
          },
        })
      }

      const nextTaskState: TaskState = {
        ...current,
        status: 'implemented',
        completionNote: props.note,
        updatedAt: at,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'implemented',
            at,
            actor: props.agent,
            session: props.session,
            reason: props.note ?? 'Implementation complete',
          }),
        ],
      }
      return {
        state: { ...state, tasks: { ...state.tasks, [task.id]: nextTaskState } },
        result: nextTaskState,
      }
    },
  })
  return {
    state: mutated.state,
    taskState: mutated.result,
    ...(lastScope ? { scope: lastScope } : {}),
  }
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
      const current = getTaskState({ feature: props.feature, state, taskId: task.id })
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
        state: { ...state, tasks: { ...state.tasks, [task.id]: nextTaskState } },
        result: nextTaskState,
      }
    },
  })
  return { state: mutated.state, taskState: mutated.result }
}

export async function blockTask(props: {
  root?: string
  feature: FeatureDefinition
  stateFile: string
  taskId: string
  agent: string
  reason: string
  session?: string
  expectedRevision?: number
  now?: string
}): Promise<{ state: FeatureState; taskState: TaskState }> {
  const task = requireTask({ feature: props.feature, taskId: props.taskId })
  if (!props.reason.trim()) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A blocker reason is required.',
    })
  }
  const at = nowIso(props.now)
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: (state) => {
      assertFeatureWritable({ state, featureId: props.feature.id })
      const current = getTaskState({ feature: props.feature, state, taskId: task.id })
      if (current.status === 'verified') {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Verified task ${task.id} cannot be blocked.`,
        })
      }
      const nextTaskState: TaskState = {
        ...current,
        status: 'blocked',
        blockedReason: props.reason,
        updatedAt: at,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'blocked',
            at,
            actor: props.agent,
            session: props.session ?? current.claimSession,
            reason: props.reason,
          }),
        ],
      }
      return {
        state: { ...state, tasks: { ...state.tasks, [task.id]: nextTaskState } },
        result: nextTaskState,
      }
    },
  })
  return { state: mutated.state, taskState: mutated.result }
}

export async function unblockTask(props: {
  root?: string
  feature: FeatureDefinition
  stateFile: string
  taskId: string
  agent: string
  reason?: string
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
      const current = getTaskState({ feature: props.feature, state, taskId: task.id })
      if (current.status !== 'blocked') {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Task ${task.id} is ${current.status}, not blocked.`,
        })
      }
      const nextTaskState: TaskState = {
        ...current,
        status: 'todo',
        claimedBy: undefined,
        claimSession: undefined,
        claimedAt: undefined,
        blockedReason: undefined,
        updatedAt: at,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'todo',
            at,
            actor: props.agent,
            reason: props.reason ?? 'Unblocked',
          }),
        ],
      }
      return {
        state: { ...state, tasks: { ...state.tasks, [task.id]: nextTaskState } },
        result: nextTaskState,
      }
    },
  })
  return { state: mutated.state, taskState: mutated.result }
}

export async function startReview(props: {
  root?: string
  feature: FeatureDefinition
  stateFile: string
  taskId: string
  reviewer: string
  session?: string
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
      const current = getTaskState({ feature: props.feature, state, taskId: task.id })
      if (current.status !== 'implemented') {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Task ${task.id} is ${current.status}; only implemented tasks can enter review.`,
        })
      }
      const nextTaskState: TaskState = {
        ...current,
        status: 'in_review',
        reviewedBy: props.reviewer,
        reviewSession: props.session,
        reviewedAt: at,
        updatedAt: at,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'in_review',
            at,
            actor: props.reviewer,
            session: props.session,
            reason: 'Review started',
          }),
        ],
      }
      return {
        state: { ...state, tasks: { ...state.tasks, [task.id]: nextTaskState } },
        result: nextTaskState,
      }
    },
  })
  return { state: mutated.state, taskState: mutated.result }
}

export async function reworkTask(props: {
  root?: string
  feature: FeatureDefinition
  stateFile: string
  taskId: string
  reviewer: string
  reason: string
  expectedRevision?: number
  now?: string
}): Promise<{ state: FeatureState; taskState: TaskState }> {
  const task = requireTask({ feature: props.feature, taskId: props.taskId })
  if (!props.reason.trim()) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A changes-required reason is required.',
    })
  }
  const at = nowIso(props.now)
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: (state) => {
      assertFeatureWritable({ state, featureId: props.feature.id })
      const current = getTaskState({ feature: props.feature, state, taskId: task.id })
      if (current.status !== 'in_review') {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Task ${task.id} is ${current.status}; only an in_review task can be sent back for changes.`,
        })
      }
      const nextTaskState: TaskState = {
        ...current,
        status: 'changes_required',
        changesRequiredReason: props.reason,
        claimedBy: undefined,
        claimSession: undefined,
        claimedAt: undefined,
        updatedAt: at,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'changes_required',
            at,
            actor: props.reviewer,
            reason: props.reason,
          }),
        ],
      }
      return {
        state: { ...state, tasks: { ...state.tasks, [task.id]: nextTaskState } },
        result: nextTaskState,
      }
    },
  })
  return { state: mutated.state, taskState: mutated.result }
}

export async function reopenTask(props: {
  root?: string
  feature: FeatureDefinition
  stateFile: string
  taskId: string
  actor: string
  reason: string
  expectedRevision?: number
  now?: string
}): Promise<{ state: FeatureState; taskState: TaskState }> {
  const task = requireTask({ feature: props.feature, taskId: props.taskId })
  if (!props.reason.trim()) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'A reopen reason is required.',
    })
  }
  const at = nowIso(props.now)
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: (state) => {
      assertFeatureWritable({ state, featureId: props.feature.id })
      // Intentionally does not require the current plan approval: reopening is how a
      // plan change invalidates work that was completed or verified under the old plan.
      assertFeatureWritable({ state, featureId: props.feature.id })
      const current = getTaskState({ feature: props.feature, state, taskId: task.id })
      if (!['implemented', 'in_review', 'verified'].includes(current.status)) {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Task ${task.id} is ${current.status}; only completed or verified work can be reopened.`,
        })
      }
      const nextTaskState: TaskState = {
        ...current,
        status: 'changes_required',
        changesRequiredReason: props.reason,
        claimedBy: undefined,
        claimSession: undefined,
        claimedAt: undefined,
        updatedAt: at,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'changes_required',
            at,
            actor: props.actor,
            reason: props.reason,
          }),
        ],
      }
      return {
        state: { ...state, tasks: { ...state.tasks, [task.id]: nextTaskState } },
        result: nextTaskState,
      }
    },
  })
  return { state: mutated.state, taskState: mutated.result }
}

export async function verifyTask(props: {
  feature: FeatureDefinition
  stateFile: string
  planVersion: string
  taskId: string
  reviewer: string
  reviewerModel?: string
  reviewerProvider?: string
  note?: string
  expectedRevision?: number
  allowSelfReview?: boolean
  root?: string
  worktreeRoot?: string
  now?: string
}): Promise<{
  state: FeatureState
  taskState: TaskState
  scope?: ReturnType<typeof inspectTaskScope>
}> {
  const task = requireTask({ feature: props.feature, taskId: props.taskId })
  const at = nowIso(props.now)
  let lastScope: ReturnType<typeof inspectTaskScope> | undefined
  const mutated = await mutateFeatureState({
    activityRoot: props.root,
    featureId: props.feature.id,
    stateFile: props.stateFile,
    expectedRevision: props.expectedRevision,
    mutate: async (state) => {
      requireCurrentPlan({
        feature: props.feature,
        state,
        planVersion: props.planVersion,
      })
      assertFeatureWritable({ state, featureId: props.feature.id })
      const current = getTaskState({ feature: props.feature, state, taskId: task.id })
      if (current.status !== 'in_review') {
        throw new AgentCenterError({
          code: ERROR_CODES.invalidTransition,
          message: `Task ${task.id} is ${current.status}; only an in_review task can be verified.`,
        })
      }
      const implementer =
        [...current.history].reverse().find((entry) => entry.to === 'implemented')
          ?.actor ?? current.claimedBy
      const selfReview = Boolean(implementer && implementer === props.reviewer)
      if (!props.allowSelfReview && selfReview) {
        throw new AgentCenterError({
          code: ERROR_CODES.conflict,
          message: `Task ${task.id} cannot be verified by its implementer (${props.reviewer}). Pass --allow-self-review only when a human has explicitly accepted self-verification.`,
          details: { taskId: task.id, claimedBy: current.claimedBy, implementer },
        })
      }
      const scopeRoot = props.worktreeRoot ?? props.root
      const scope = scopeRoot
        ? inspectTaskScope({
            root: scopeRoot,
            files: task.files,
            featureId: props.feature.id,
            featuresPath: (await resolveFeaturesRoot({ root: props.root ?? scopeRoot }))
              .featuresPath,
            ...(current.baseRevision ? { baseRevision: current.baseRevision } : {}),
            ...(current.claimChangedFiles
              ? { claimChangedFiles: current.claimChangedFiles }
              : {}),
          })
        : undefined
      lastScope = scope
      if (scope?.outOfScopeFiles.length) {
        throw new AgentCenterError({
          code: ERROR_CODES.taskScopeViolation,
          message: `Task ${task.id} cannot be verified: changed files outside its declared scope: ${scope.outOfScopeFiles.join(', ')}.`,
          details: {
            taskId: task.id,
            outOfScopeFiles: scope.outOfScopeFiles,
            allowedFiles: task.files
              .filter((file) => file.operation !== 'reuse')
              .map((file) => file.path),
          },
        })
      }

      const requirementIds = new Set([
        ...task.requirementIds,
        ...props.feature.acceptanceCriteria
          .filter((criterion) => task.acceptanceCriteria.includes(criterion.id))
          .flatMap((criterion) => criterion.requirementIds),
      ])
      const taskScoped = props.feature.evaluations.filter((evaluation) =>
        evaluation.taskIds.includes(task.id),
      )
      const requirementScoped = props.feature.evaluations.filter((evaluation) =>
        evaluation.requirements.some((id) => requirementIds.has(id)),
      )
      const applicable =
        taskScoped.length > 0
          ? taskScoped
          : requirementScoped.length > 0
            ? requirementScoped
            : props.feature.evaluations
      if (applicable.length === 0) {
        throw new AgentCenterError({
          code: ERROR_CODES.missingEvidence,
          message: `Task ${task.id} has no applicable evaluation definitions; verification requires recorded evidence.`,
          details: { taskId: task.id },
        })
      }
      const { risk } = deriveTaskRisk({ task })
      if (risk.level === 'high') {
        if (applicable.length < risk.minimumEvaluations) {
          throw new AgentCenterError({
            code: ERROR_CODES.verificationProfile,
            message: `High-risk task ${task.id} requires at least ${risk.minimumEvaluations} applicable evaluations; found ${applicable.length}.`,
            details: {
              taskId: task.id,
              risk,
              applicableEvaluationIds: applicable.map((item) => item.id),
            },
          })
        }
        const selfReviewAccepted = selfReview && props.allowSelfReview === true
        if (
          !selfReviewAccepted &&
          (!current.implementationModel || !props.reviewerModel)
        ) {
          throw new AgentCenterError({
            code: ERROR_CODES.verificationProfile,
            message: `High-risk task ${task.id} requires implementation and reviewer model metadata for model inversion.`,
            details: {
              taskId: task.id,
              risk,
              implementationModel: current.implementationModel ?? null,
              reviewerModel: props.reviewerModel ?? null,
            },
          })
        }
        if (
          !selfReviewAccepted &&
          current.implementationModel &&
          props.reviewerModel &&
          current.implementationModel.trim().toLowerCase() ===
            props.reviewerModel.trim().toLowerCase()
        ) {
          throw new AgentCenterError({
            code: ERROR_CODES.verificationProfile,
            message: `High-risk task ${task.id} must be reviewed with a different model than it was implemented with (${props.reviewerModel}).`,
            details: {
              taskId: task.id,
              risk,
              implementationModel: current.implementationModel,
              reviewerModel: props.reviewerModel,
            },
          })
        }
      }

      const missingRuns = applicable
        .map((evaluation) => {
          const latest = [...state.evaluationRuns]
            .filter((run) => run.evaluationId === evaluation.id)
            .sort((left, right) => left.recordedAt.localeCompare(right.recordedAt))
            .at(-1)
          return { evaluation, latest }
        })
        .filter(
          (item) =>
            !item.latest ||
            item.latest.result !== 'pass' ||
            item.latest.planVersion !== props.planVersion ||
            item.latest.rubricVersions.some((version) => !version.approved),
        )
      if (missingRuns.length > 0) {
        throw new AgentCenterError({
          code: ERROR_CODES.missingEvidence,
          message: `Task ${task.id} cannot be verified: ${missingRuns
            .map((item) => `${item.evaluation.id} (${item.latest?.result ?? 'not run'})`)
            .join(', ')}.`,
          details: {
            taskId: task.id,
            evaluations: missingRuns.map((item) => ({
              id: item.evaluation.id,
              latestResult: item.latest?.result ?? null,
            })),
          },
        })
      }

      if (scopeRoot && scopeRoot !== props.root) {
        const integration = await integrateMainIntoWorktree({
          root: props.root ?? scopeRoot,
          worktree: scopeRoot,
        })
        if (integration.blocked) {
          throw new AgentCenterError({
            code: ERROR_CODES.conflict,
            message: `Task ${task.id} cannot be verified: ${integration.reason}`,
            details: {
              taskId: task.id,
              worktree: scopeRoot,
              integration: integration.reason,
            },
          })
        }
      }
      const revisionRoot =
        scopeRoot && isGitWorktree({ root: scopeRoot }) ? scopeRoot : undefined
      const verifiedRevision = revisionRoot
        ? captureVerifiedRevision({
            root: revisionRoot,
            task,
            baseRevision: current.implementationBaseRevision ?? current.baseRevision,
          }).revision
        : undefined
      if (revisionRoot && !verifiedRevision) {
        throw new AgentCenterError({
          code: ERROR_CODES.missingEvidence,
          message: `Task ${task.id} cannot be verified: ${scopeRoot} has no committed change to the task's files since its baseline, so no mergeable revision can be recorded. Commit the work and retry.`,
          details: {
            taskId: task.id,
            worktree: revisionRoot,
            baseRevision:
              current.implementationBaseRevision ?? current.baseRevision ?? null,
          },
        })
      }
      const nextTaskState: TaskState = {
        ...current,
        status: 'verified',
        verifiedBy: props.reviewer,
        verifiedAt: at,
        verifiedRevision,
        ...(props.reviewerModel ? { reviewModel: props.reviewerModel } : {}),
        ...(props.reviewerProvider ? { reviewProvider: props.reviewerProvider } : {}),
        updatedAt: at,
        history: [
          ...current.history,
          historyEntry({
            from: current.status,
            to: 'verified',
            at,
            actor: props.reviewer,
            reason: props.note ?? 'Verification passed',
          }),
        ],
      }
      return {
        state: { ...state, tasks: { ...state.tasks, [task.id]: nextTaskState } },
        result: nextTaskState,
      }
    },
  })
  return {
    state: mutated.state,
    taskState: mutated.result,
    ...(lastScope ? { scope: lastScope } : {}),
  }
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
