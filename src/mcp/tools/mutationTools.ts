import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { completeTask } from '../../core/tasks/taskLifecycle/taskLifecycle'
import { verifyTask } from '../../core/tasks/verifyTask/verifyTask'
import {
  reworkTask,
  startReview,
} from '../../core/tasks/taskLifecycle/taskReview/taskReview'
import {
  blockTask,
  unblockTask,
} from '../../core/tasks/taskLifecycle/taskBlocking/taskBlocking'
import {
  claimTask,
  releaseTask,
} from '../../core/tasks/taskLifecycle/taskClaims/taskClaims'
import { safeTool } from './helpers'
import { resolveTaskBundleForTool } from './taskBundle'
import { registerEvaluationWrites } from './evaluationWrites/evaluationWrites'
const taskRef = {
  taskId: z.string(),
  featureId: z.string().optional(),
}

export type MutationToolContext = {
  server: McpServer
  root: string
  worktreeRoot?: string
}

export function registerMutationTools(props: MutationToolContext): void {
  registerTaskWork(props)
  registerTaskAvailability(props)
  registerTaskReview(props)
  registerEvaluationWrites(props)
}

function registerTaskWork(props: MutationToolContext): void {
  props.server.registerTool(
    'task_claim',
    {
      title: 'Claim task',
      description:
        'Atomically claim a ready task. Checks current plan approval, dependencies, ownership, optional implementation model/provider, and optional expected state revision. Returns the claim session required to complete the task.',
      inputSchema: {
        ...taskRef,
        agent: z.string(),
        session: z.string().optional(),
        model: z.string().optional(),
        provider: z.string().optional(),
        expectedRevision: z.number().int().nonnegative().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const resolved = await resolveTaskBundleForTool({
            root: props.root,
            taskId: args.taskId,
            ...(args.featureId ? { featureId: args.featureId } : {}),
          })
          const result = await claimTask({
            feature: resolved.bundle.feature,
            stateFile: resolved.bundle.stateFile,
            planVersion: resolved.bundle.planVersion,
            taskId: args.taskId,
            agent: args.agent,
            root: props.root,
            ...(props.worktreeRoot ? { worktreeRoot: props.worktreeRoot } : {}),
            ...(args.session ? { session: args.session } : {}),
            ...(args.model ? { model: args.model } : {}),
            ...(args.provider ? { provider: args.provider } : {}),
            ...(args.expectedRevision !== undefined
              ? { expectedRevision: args.expectedRevision }
              : {}),
          })
          return {
            featureId: resolved.featureId,
            taskId: args.taskId,
            status: result.taskState.status,
            claimedBy: result.taskState.claimedBy,
            session: result.session,
            planVersion: resolved.bundle.planVersion,
            revision: result.state.revision,
          }
        },
      }),
  )

  props.server.registerTool(
    'task_complete',
    {
      title: 'Complete task implementation',
      description:
        'Mark an in-progress claimed task implemented. This does not verify the task; review and passing evaluations are required first.',
      inputSchema: {
        ...taskRef,
        agent: z.string(),
        session: z.string(),
        note: z.string().optional(),
        expectedRevision: z.number().int().nonnegative().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const resolved = await resolveTaskBundleForTool({
            root: props.root,
            taskId: args.taskId,
            ...(args.featureId ? { featureId: args.featureId } : {}),
          })
          const result = await completeTask({
            feature: resolved.bundle.feature,
            stateFile: resolved.bundle.stateFile,
            planVersion: resolved.bundle.planVersion,
            taskId: args.taskId,
            agent: args.agent,
            session: args.session,
            root: props.root,
            ...(props.worktreeRoot ? { worktreeRoot: props.worktreeRoot } : {}),
            ...(args.note ? { note: args.note } : {}),
            ...(args.expectedRevision !== undefined
              ? { expectedRevision: args.expectedRevision }
              : {}),
          })
          return {
            featureId: resolved.featureId,
            taskId: args.taskId,
            status: result.taskState.status,
            scope: result.scope,
            revision: result.state.revision,
          }
        },
      }),
  )
}

function registerTaskAvailability(props: MutationToolContext): void {
  props.server.registerTool(
    'task_release',
    {
      title: 'Release task claim',
      description: 'Release an active task claim owned by the given agent and session.',
      inputSchema: {
        ...taskRef,
        agent: z.string(),
        session: z.string(),
        reason: z.string().optional(),
        expectedRevision: z.number().int().nonnegative().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const resolved = await resolveTaskBundleForTool({
            root: props.root,
            taskId: args.taskId,
            ...(args.featureId ? { featureId: args.featureId } : {}),
          })
          const result = await releaseTask({
            root: props.root,
            feature: resolved.bundle.feature,
            stateFile: resolved.bundle.stateFile,
            taskId: args.taskId,
            agent: args.agent,
            session: args.session,
            ...(args.reason ? { reason: args.reason } : {}),
            ...(args.expectedRevision !== undefined
              ? { expectedRevision: args.expectedRevision }
              : {}),
          })
          return {
            featureId: resolved.featureId,
            taskId: args.taskId,
            status: result.taskState.status,
            revision: result.state.revision,
          }
        },
      }),
  )

  props.server.registerTool(
    'task_block',
    {
      title: 'Block task',
      description:
        'Record a blocker and reason on a task. Blocked tasks are not ready for claiming.',
      inputSchema: {
        ...taskRef,
        agent: z.string(),
        reason: z.string(),
        session: z.string().optional(),
        expectedRevision: z.number().int().nonnegative().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const resolved = await resolveTaskBundleForTool({
            root: props.root,
            taskId: args.taskId,
            ...(args.featureId ? { featureId: args.featureId } : {}),
          })
          const result = await blockTask({
            root: props.root,
            feature: resolved.bundle.feature,
            stateFile: resolved.bundle.stateFile,
            taskId: args.taskId,
            agent: args.agent,
            reason: args.reason,
            ...(args.session ? { session: args.session } : {}),
            ...(args.expectedRevision !== undefined
              ? { expectedRevision: args.expectedRevision }
              : {}),
          })
          return {
            featureId: resolved.featureId,
            taskId: args.taskId,
            status: result.taskState.status,
            revision: result.state.revision,
          }
        },
      }),
  )

  props.server.registerTool(
    'task_unblock',
    {
      title: 'Unblock task',
      description:
        'Remove a blocker and return the task to todo. It must be claimed again.',
      inputSchema: {
        ...taskRef,
        agent: z.string(),
        reason: z.string().optional(),
        expectedRevision: z.number().int().nonnegative().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const resolved = await resolveTaskBundleForTool({
            root: props.root,
            taskId: args.taskId,
            ...(args.featureId ? { featureId: args.featureId } : {}),
          })
          const result = await unblockTask({
            root: props.root,
            feature: resolved.bundle.feature,
            stateFile: resolved.bundle.stateFile,
            taskId: args.taskId,
            agent: args.agent,
            ...(args.reason ? { reason: args.reason } : {}),
            ...(args.expectedRevision !== undefined
              ? { expectedRevision: args.expectedRevision }
              : {}),
          })
          return {
            featureId: resolved.featureId,
            taskId: args.taskId,
            status: result.taskState.status,
            revision: result.state.revision,
          }
        },
      }),
  )
}

function registerTaskReview(props: MutationToolContext): void {
  props.server.registerTool(
    'task_start_review',
    {
      title: 'Start task review',
      description: 'Move an implemented task into review under a named reviewer.',
      inputSchema: {
        ...taskRef,
        by: z.string(),
        session: z.string().optional(),
        expectedRevision: z.number().int().nonnegative().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const resolved = await resolveTaskBundleForTool({
            root: props.root,
            taskId: args.taskId,
            ...(args.featureId ? { featureId: args.featureId } : {}),
          })
          const result = await startReview({
            root: props.root,
            feature: resolved.bundle.feature,
            stateFile: resolved.bundle.stateFile,
            taskId: args.taskId,
            reviewer: args.by,
            ...(args.session ? { session: args.session } : {}),
            ...(args.expectedRevision !== undefined
              ? { expectedRevision: args.expectedRevision }
              : {}),
          })
          return {
            featureId: resolved.featureId,
            taskId: args.taskId,
            status: result.taskState.status,
            revision: result.state.revision,
          }
        },
      }),
  )

  props.server.registerTool(
    'task_rework',
    {
      title: 'Return task for changes',
      description: 'Move an in-review task to changes_required with a reason.',
      inputSchema: {
        ...taskRef,
        by: z.string(),
        reason: z.string(),
        expectedRevision: z.number().int().nonnegative().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const resolved = await resolveTaskBundleForTool({
            root: props.root,
            taskId: args.taskId,
            ...(args.featureId ? { featureId: args.featureId } : {}),
          })
          const result = await reworkTask({
            root: props.root,
            feature: resolved.bundle.feature,
            stateFile: resolved.bundle.stateFile,
            taskId: args.taskId,
            reviewer: args.by,
            reason: args.reason,
            ...(args.expectedRevision !== undefined
              ? { expectedRevision: args.expectedRevision }
              : {}),
          })
          return {
            featureId: resolved.featureId,
            taskId: args.taskId,
            status: result.taskState.status,
            revision: result.state.revision,
          }
        },
      }),
  )

  props.server.registerTool(
    'task_verify',
    {
      title: 'Verify task',
      description:
        'Verify an in-review task only when applicable evaluations have passing recorded runs. Scope is rechecked, and high-risk tasks require model inversion between implementation and review. The implementer cannot verify their own task.',
      inputSchema: {
        ...taskRef,
        by: z.string(),
        model: z.string().optional(),
        provider: z.string().optional(),
        note: z.string().optional(),
        allowSelfReview: z.boolean().optional(),
        expectedRevision: z.number().int().nonnegative().optional(),
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) =>
      safeTool({
        run: async () => {
          const resolved = await resolveTaskBundleForTool({
            root: props.root,
            taskId: args.taskId,
            ...(args.featureId ? { featureId: args.featureId } : {}),
          })
          const result = await verifyTask({
            feature: resolved.bundle.feature,
            stateFile: resolved.bundle.stateFile,
            planVersion: resolved.bundle.planVersion,
            taskId: args.taskId,
            reviewer: args.by,
            root: props.root,
            ...(args.model ? { reviewerModel: args.model } : {}),
            ...(args.provider ? { reviewerProvider: args.provider } : {}),
            ...(args.note ? { note: args.note } : {}),
            ...(args.allowSelfReview !== undefined
              ? { allowSelfReview: args.allowSelfReview }
              : {}),
            ...(args.expectedRevision !== undefined
              ? { expectedRevision: args.expectedRevision }
              : {}),
          })
          return {
            featureId: resolved.featureId,
            taskId: args.taskId,
            status: result.taskState.status,
            scope: result.scope,
            revision: result.state.revision,
          }
        },
      }),
  )
}
