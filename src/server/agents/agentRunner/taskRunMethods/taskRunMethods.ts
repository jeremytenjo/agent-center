import { startCodexTurn } from '../../codexTurns/codexTurns'
import type { AgentRunnerServices } from '../agentRunnerTypes'
import { createRuntimeActivity } from '../../runtimeActivity/runtimeActivity'
import { activityKey } from '../../../../core/activity/projectActivity/projectActivity'
import { FEATURE_AGENT_TYPE_ID } from '../../../../schemas/agentType.schema'
import { reserveRun, updateRun } from '../../../../core/agents/agentRuns/agentRuns'
import { codexSandboxMode } from '../../../../core/agents/codexSandboxMode/codexSandboxMode'
import {
  noteFeatureAgentActivity,
  markFeatureAgentStarted,
} from '../../../../core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import { agentModelRuntimeError } from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { loadFeatureBundle } from '../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { resolveFeaturesRoot } from '../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { assertFeatureWritable } from '../../../../core/features/assertFeatureWritable/assertFeatureWritable'
import type { AgentRun } from '../../../../schemas/state.schema'
import { type PendingAttachment } from '../agentRunnerTypes'
import { agentSystemInstructions } from '../utils/agentSystemInstructions/agentSystemInstructions'
import { agentRunId } from '../utils/agentRunIds/agentRunIds'

export function createTaskRunMethods(services: AgentRunnerServices) {
  const {
    props,
    resolveAgent,
    connectionForModel,
    key,
    clients,
    stopClient,
    startClient,
    getRun,
    ownerAlive,
    inspectRun,
    sendWithConnection,
  } = services
  return {
    launch: async (args: { featureId: string; taskId: string }) => {
      const { run } = await reserveRun({ root: props.root, ...args })
      try {
        const { feature, state } = await loadFeatureBundle({
          root: props.root,
          featureId: args.featureId,
        })
        assertFeatureWritable({ state, featureId: args.featureId })
        const resolved = await resolveAgent({
          featureId: args.featureId,
          agentId: run.agentId,
        })
        if (resolved.model.runtime !== 'codex')
          throw new Error(
            'Task launches use a Codex agent. Switch this feature to a Codex agent before launching.',
          )
        const connection = connectionForModel(resolved.model)
        const chatKey = key(args.featureId, agentRunId(resolved.agent.id))
        const chatClient = clients.get(chatKey)
        if (chatClient?.busy)
          throw new Error('This agent is still responding. Try again when it finishes.')
        if (chatClient) {
          clients.delete(chatKey)
          await stopClient(chatClient)
        }
        if (run.threadId) {
          const { state } = await loadFeatureBundle({
            root: props.root,
            featureId: args.featureId,
          })
          for (const previous of state.agentRuns ?? []) {
            if (previous.id !== run.id && previous.threadId === run.threadId) {
              const oldKey = key(args.featureId, previous.id)
              const oldClient = clients.get(oldKey)
              if (oldClient?.busy)
                throw new Error(
                  'This conversation is still responding. Try again when it finishes.',
                )
              if (oldClient) {
                clients.delete(oldKey)
                await stopClient(oldClient)
              }
            }
          }
        }
        const client = await startClient({
          featureId: args.featureId,
          runId: run.id,
          connection,
        })
        const developerInstructions = agentSystemInstructions({
          featureId: args.featureId,
          agentName: resolved.agent.name,
          agentGoal: resolved.agent.goal,
          feature,
          featuresPath: (await resolveFeaturesRoot({ root: props.root })).featuresPath,
        })
        const result = await client.call(
          run.threadId ? 'thread/resume' : 'thread/start',
          {
            ...(run.threadId
              ? { threadId: run.threadId }
              : { model: resolved.model.model }),
            cwd: props.root,
            approvalPolicy: 'never',
            ...codexSandboxMode(),
            developerInstructions,
          },
        )
        const threadId = result?.thread?.id
        if (typeof threadId !== 'string' || !threadId)
          throw new Error('Codex did not return a thread ID.')
        await updateRun({
          root: props.root,
          featureId: args.featureId,
          runId: run.id,
          patch: { threadId, status: 'running' },
        })
        client.activity = createRuntimeActivity({
          root: props.root,
          model: resolved.model,
          runSession: {
            id: activityKey({ parts: [args.featureId, run.id, 'run'] }),
            startedAt: run.startedAt,
          },
          identity: {
            featureId: args.featureId,
            taskId: run.taskId,
            planVersion: run.planVersion,
            runId: run.id,
            agentId: resolved.agent.id,
            conversationId: resolved.agent.id,
            agentTypeId: FEATURE_AGENT_TYPE_ID,
            workspaceId: resolved.agent.worktreeBranch,
          },
        })
        client.activity.setNativeSession({ id: threadId, resumed: Boolean(run.threadId) })
        client.busy = true
        await startCodexTurn({
          client,
          params: {
            threadId,
            model: resolved.model.model,
            effort: resolved.agent.reasoningEffort,
            input: [
              {
                type: 'text',
                text: `Implement task ${args.taskId} of feature ${args.featureId}. Follow the repository feature-implementation skill, retrieve the task context, claim the task yourself, and follow its stop policy. Do not approve or verify.`,
                text_elements: [],
              },
            ],
          },
        })
        await markFeatureAgentStarted({
          root: props.root,
          featureId: args.featureId,
          agentId: resolved.agent.id,
        }).catch(() => undefined)
        await noteFeatureAgentActivity({
          root: props.root,
          featureId: args.featureId,
          agentId: resolved.agent.id,
          role: 'user',
          text: `Implement task ${args.taskId} of feature ${args.featureId}.`,
        }).catch(() => undefined)
        return { run: await getRun(args.featureId, run.id) }
      } catch (error) {
        const client = clients.get(key(args.featureId, run.id))
        if (client) {
          clients.delete(key(args.featureId, run.id))
          client.child.kill()
        }
        await updateRun({
          root: props.root,
          featureId: args.featureId,
          runId: run.id,
          patch: {
            status: 'failed',
            error: error instanceof Error ? error.message : 'Codex startup failed.',
            finishedAt: new Date().toISOString(),
          },
        })
        throw error
      }
    },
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
