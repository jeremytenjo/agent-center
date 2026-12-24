import type { AgentRunnerServices } from '../agentRunnerTypes'
import { updateRun } from '../../../../core/agents/agentRuns/agentRuns'
import { agentModelRuntimeError } from '../../../../core/agents/agentModelSettings/agentModelSettings'
import type { AgentRun } from '../../../../schemas/state.schema'
import { type PendingAttachment } from '../agentRunnerTypes'
import { launchTaskRun } from './utils/launchTaskRun/launchTaskRun'

export function createTaskRunMethods(services: AgentRunnerServices) {
  const {
    clients,
    props,
    resolveAgent,
    connectionForModel,
    key,
    getRun,
    ownerAlive,
    inspectRun,
    sendWithConnection,
  } = services
  return {
    launch: (args: { featureId: string; taskId: string }) =>
      launchTaskRun({ services, args }),
    reconcile: async (args: { featureId: string; run: AgentRun }) => {
      if (
        ['starting', 'running'].includes(args.run.status) &&
        !ownerAlive(args.run) &&
        !clients.has(key(args.featureId, args.run.id))
      ) {
        return (
          await updateRun({
            root: props.root,
            featureId: args.featureId,
            runId: args.run.id,
            expectedStatuses: ['starting', 'running'],
            patch: {
              status: 'interrupted',
              finishedAt: new Date().toISOString(),
              error: 'Agent Center restarted while this run was active.',
            },
          })
        ).run
      }
      return args.run
    },
    inspect: async (args: { featureId: string; runId: string }) => {
      const run = await getRun(args.featureId, args.runId)
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: run.agentId,
      })
      const readiness = agentModelRuntimeError({
        model: resolved.model,
        commandOverride: props.command,
        dshCommandOverride: props.dshCommand,
      })
      if (readiness)
        return {
          run,
          history: null,
          progress: '',
          busy: false,
          approval: null,
          question: null,
          historyError: null,
          runtimeError: readiness,
          model: resolved.model.id,
          runtime: resolved.model.runtime,
        }
      const connection = connectionForModel(resolved.model)
      return inspectRun({
        featureId: args.featureId,
        run,
        model: resolved.model,
        connection,
      })
    },
    send: async (args: {
      featureId: string
      runId: string
      message: string
      attachments?: PendingAttachment[]
    }) => {
      const run = await getRun(args.featureId, args.runId)
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: run.agentId,
      })
      const readiness = agentModelRuntimeError({
        model: resolved.model,
        commandOverride: props.command,
        dshCommandOverride: props.dshCommand,
      })
      if (readiness) throw new Error(readiness)
      const connection = connectionForModel(resolved.model)
      return sendWithConnection({
        featureId: args.featureId,
        run,
        message: args.message,
        attachments: args.attachments,
        connection,
        model: resolved.model,
        workspaceId: resolved.agent.worktreeBranch,
        recordUser: true,
        effort: resolved.agent.reasoningEffort,
      })
    },
  }
}
