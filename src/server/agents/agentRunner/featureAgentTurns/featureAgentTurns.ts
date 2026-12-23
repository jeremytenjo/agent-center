import type { AgentRunnerServices, PendingAttachment } from '../agentRunnerTypes'
import type { DevelopmentSession } from '../../../../schemas/activity.schema'
import { recordQuestionAnswers } from '../../../../core/agents/questionAnswers/questionAnswers'
import { providerActivityItems } from '../../providerEvents/providerEvents'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { renameFeatureAgent } from '../../../../core/agents/featureAgents/featureAgents'
import {
  appendFeatureAgentMessages,
  noteFeatureAgentActivity,
  markFeatureAgentStarted,
} from '../../../../core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import { setFeatureAgentModel } from '../../../../core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import { featureAgentStarted } from '../../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import {
  agentModelRuntimeError,
  resolveAgentModelConfig,
  type AgentModelConnection,
} from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { loadFeatureBundle } from '../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { agentNameFromMessage } from '../../../../modules/conversations/core/agentName/agentName'
import { assertFeatureWritable } from '../../../../core/features/assertFeatureWritable/assertFeatureWritable'
import type { AgentRun } from '../../../../schemas/state.schema'
import { agentRunId } from '../utils/agentRunIds/agentRunIds'

export function createFeatureAgentTurns(services: AgentRunnerServices) {
  const {
    resolveAgent,
    props,
    dshJobs,
    dshKey,
    syntheticRun,
    readDshQuestion,
    connectionForModel,
    activeRunForAgent,
    inspectRun,
    inspectAgentConversation,
    clients,
    key,
    agentRuntimeRoot,
    sendDsh,
    sendWithConnection,
    ensureAgentThread,
  } = services
  return {
    inspectFeature: async (args: { featureId: string; agentId?: string }) => {
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: args.agentId,
      })
      const readiness = agentModelRuntimeError({
        model: resolved.model,
        commandOverride: props.command,
        dshCommandOverride: props.dshCommand,
      })
      const agentInfo = { id: resolved.agent.id, name: resolved.agent.name }
      if (resolved.model.runtime !== 'codex') {
        const job = dshJobs.get(dshKey(args.featureId, resolved.agent.id))
        const items = [
          ...(resolved.agent.messages ?? []).map((message) => ({
            id: message.id,
            type:
              message.role === 'user'
                ? 'userMessage'
                : message.role === 'agent'
                  ? 'agentMessage'
                  : 'errorMessage',
            text: message.text,
            ...(message.answers?.length ? { answers: message.answers } : {}),
          })),
          ...(job
            ? providerActivityItems({ activities: job.providerActivities }).items.filter(
                (item) => job.busy || item.type === 'fileChange',
              )
            : []),
        ]
        const run: AgentRun = {
          ...syntheticRun(resolved.agent),
          status: job?.busy ? 'running' : 'completed',
        }
        const question = await readDshQuestion(job?.questionDirectory)
        return {
          run,
          history: { turns: items.length ? [{ items }] : [] },
          progress: job?.busy ? job.progress : '',
          busy: job?.busy ?? false,
          approval: job?.antigravity?.approval().approval ?? null,
          question,
          historyError: null,
          runtimeError: readiness,
          model: resolved.model.id,
          runtime: resolved.model.runtime,
          agent: agentInfo,
        }
      }
      if (readiness)
        return {
          run: syntheticRun(resolved.agent),
          history: null,
          progress: '',
          busy: false,
          approval: null,
          question: null,
          historyError: null,
          runtimeError: readiness,
          model: resolved.model.id,
          runtime: resolved.model.runtime,
          agent: agentInfo,
        }
      let connection: AgentModelConnection
      try {
        connection = connectionForModel(resolved.model)
      } catch (error) {
        return {
          run: syntheticRun(resolved.agent),
          history: null,
          progress: '',
          busy: false,
          approval: null,
          question: null,
          historyError: null,
          runtimeError:
            error instanceof Error ? error.message : 'The selected model is not ready.',
          model: resolved.model.id,
          runtime: resolved.model.runtime,
          agent: agentInfo,
        }
      }
      const active = await activeRunForAgent({
        featureId: args.featureId,
        agent: resolved.agent,
      })
      if (active)
        return {
          ...(await inspectRun({
            featureId: args.featureId,
            run: active,
            model: resolved.model,
            connection,
          })),
          agent: agentInfo,
        }
      return inspectAgentConversation({
        featureId: args.featureId,
        agent: resolved.agent,
        model: resolved.model,
        connection,
      })
    },
    respondToApproval: async (args: {
      featureId: string
      agentId?: string
      approvalId: string
      decision: 'accept' | 'acceptForSession' | 'decline'
    }) => {
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: args.agentId,
      })
      const job = dshJobs.get(dshKey(args.featureId, resolved.agent.id))
      if (
        job?.busy &&
        job.antigravity?.respondToApproval({
          id: args.approvalId,
          decision: args.decision,
        }).answered
      ) {
        job.activity.resolveApproval({ id: args.approvalId, decision: args.decision })
        return { ok: true }
      }
      const client = clients.get(key(args.featureId, agentRunId(resolved.agent.id)))
      if (!client) throw new Error('This agent is not waiting for approval.')
      const approval = client.approvals.find(
        (candidate) => candidate.id === args.approvalId,
      )
      if (!approval) throw new Error('This approval is no longer pending.')
      const result =
        approval.kind === 'permissions'
          ? args.decision === 'decline'
            ? { permissions: {}, scope: 'turn' }
            : {
                permissions: approval.permissions ?? {},
                scope: args.decision === 'acceptForSession' ? 'session' : 'turn',
              }
          : { decision: args.decision }
      client.child.stdin.write(`${JSON.stringify({ id: approval.requestId, result })}\n`)
      client.approvals = client.approvals.filter(
        (candidate) => candidate.id !== approval.id,
      )
      client.activity?.resolveApproval({ id: approval.id, decision: args.decision })
      return { ok: true }
    },
    answerQuestion: async (args: {
      featureId: string
      agentId?: string
      questionId: string
      answer: unknown
    }) => {
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: args.agentId,
      })
      const job = dshJobs.get(dshKey(args.featureId, resolved.agent.id))
      if (!job?.questionDirectory)
        throw new Error('This agent is not waiting for an answer.')
      const question = await readDshQuestion(job.questionDirectory)
      await writeFile(
        join(job.questionDirectory, `answer-${args.questionId}.json`),
        JSON.stringify(args.answer),
        'utf8',
      )
      // The runtime has its answer; the thread keeps what was asked and answered.
      if (question?.id === args.questionId) {
        const record = recordQuestionAnswers({ question, answer: args.answer })
        await appendFeatureAgentMessages({
          root: props.root,
          featureId: args.featureId,
          agentId: resolved.agent.id,
          activitySession: job.activity.session(),
          messages: [{ role: 'user', text: record.text, answers: record.answers }],
        }).catch(() => undefined)
      }
      return { ok: true }
    },
    sendFeature: async (args: {
      featureId: string
      agentId?: string
      message: string
      attachments?: PendingAttachment[]
      model?: string
    }) => {
      const archived = await loadFeatureBundle({
        root: props.root,
        featureId: args.featureId,
      })
      assertFeatureWritable({ state: archived.state, featureId: args.featureId })
      const resolved = await resolveAgent({
        featureId: args.featureId,
        agentId: args.agentId,
      })
      const requested = args.model
        ? await resolveAgentModelConfig({ root: props.root, id: args.model })
        : resolved.model
      if (
        resolved.agent.modelId !== requested.id &&
        featureAgentStarted({ agent: resolved.agent })
      )
        throw new Error(
          'Change the model in the composer before sending the message so the conversation can be handed off.',
        )
      if (resolved.agent.modelId !== requested.id)
        await setFeatureAgentModel({
          root: props.root,
          featureId: args.featureId,
          agentId: resolved.agent.id,
          modelId: requested.id,
        })
      const readiness = agentModelRuntimeError({
        model: requested,
        commandOverride: props.command,
        dshCommandOverride: props.dshCommand,
      })
      if (readiness) throw new Error(readiness)
      const connection = connectionForModel(requested)
      let agent = { ...resolved.agent, modelId: requested.id }
      const runtime = await agentRuntimeRoot({ featureId: args.featureId, agent })
      agent = runtime.agent
      const runtimeRoot = runtime.root
      let userRecorded = false
      const storeUser = async (activitySession?: DevelopmentSession): Promise<void> => {
        if (userRecorded) return
        userRecorded = true
        await noteFeatureAgentActivity({
          root: props.root,
          featureId: args.featureId,
          agentId: agent.id,
          activitySession,
          role: 'user',
          text: [
            args.message,
            ...(args.attachments ?? []).map(
              (attachment) => `Attached: ${attachment.name}`,
            ),
          ].join('\n'),
          searchText: true,
        }).catch(() => undefined)
      }
      try {
        if (
          agent.name.trim() === 'New agent' &&
          !agent.startedAt &&
          !(agent.messages?.length ?? 0)
        ) {
          const derivedName = agentNameFromMessage(args.message)
          if (derivedName) {
            await renameFeatureAgent({
              root: props.root,
              featureId: args.featureId,
              agentId: agent.id,
              name: derivedName,
              goal: args.message.trim().slice(0, 500),
            }).catch(() => undefined)
            agent = { ...agent, name: derivedName }
          }
        }
        if (requested.runtime !== 'codex') {
          const result = await sendDsh({
            featureId: args.featureId,
            agent,
            model: requested,
            connection,
            message: args.message,
            attachments: args.attachments,
            runtimeRoot,
          })
          await markFeatureAgentStarted({
            root: props.root,
            featureId: args.featureId,
            agentId: agent.id,
          }).catch(() => undefined)
          return result
        }
        const result = await (async () => {
          const active = await activeRunForAgent({ featureId: args.featureId, agent })
          if (active)
            return sendWithConnection({
              featureId: args.featureId,
              run: active,
              message: args.message,
              attachments: args.attachments,
              connection,
              model: requested,
              storeUser,
              workspaceId: agent.worktreeBranch,
              planVersion: archived.planVersion,
              effort: agent.reasoningEffort,
              runtimeRoot,
            })
          const run = await ensureAgentThread({
            featureId: args.featureId,
            agent,
            model: requested,
            connection,
            runtimeRoot,
          })
          return sendWithConnection({
            featureId: args.featureId,
            run,
            message: args.message,
            attachments: args.attachments,
            connection,
            model: requested,
            workspaceId: agent.worktreeBranch,
            planVersion: archived.planVersion,
            newThread: !agent.threadId,
            storeUser,
            effort: agent.reasoningEffort,
            runtimeRoot,
          })
        })()
        await markFeatureAgentStarted({
          root: props.root,
          featureId: args.featureId,
          agentId: agent.id,
        }).catch(() => undefined)
        return result
      } catch (error) {
        if (requested.runtime === 'codex') await storeUser()
        await noteFeatureAgentActivity({
          root: props.root,
          featureId: args.featureId,
          agentId: agent.id,
          role: 'error',
          text: error instanceof Error ? error.message : 'Delivery failed.',
        }).catch(() => undefined)
        throw error
      }
    },
  }
}
