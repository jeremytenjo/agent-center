import { startCodexTurn } from '../../codexTurns/codexTurns'
import type { StartClient } from '../startClient/startClient'
import type { AgentRunnerContext } from '../agentRunnerContext/agentRunnerContext'
import { createRuntimeActivity } from '../../runtimeActivity/runtimeActivity'
import { activityKey } from '../../../../core/activity/projectActivity/projectActivity'
import type { DevelopmentSession } from '../../../../schemas/activity.schema'
import { FEATURE_AGENT_TYPE_ID } from '../../../../schemas/agentType.schema'
import { normalizeCodexHistory } from '../../providerEvents/providerEvents'
import { randomUUID } from 'node:crypto'
import { updateRun } from '../../../../core/agents/agentRuns/agentRuns'
import { codexSandboxMode } from '../../../../core/agents/codexSandboxMode/codexSandboxMode'
import { setFeatureAgentThread } from '../../../../core/agents/featureAgents/featureAgentSettings/featureAgentSettings'
import { readFeatureAgents } from '../../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { type AgentModelConnection } from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { loadFeatureBundle } from '../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { resolveFeaturesRoot } from '../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { resolveAgentRuntimeRoot } from '../../../../core/agents/agentRuntimeRoot/resolveAgentRuntimeRoot'
import type { AgentModelConfig } from '../../../../schemas/agentModel.schema'
import type {
  AgentRun,
  FeatureAgent,
  FeatureAgentMessage,
} from '../../../../schemas/state.schema'
import { type Client, type PendingAttachment } from '../agentRunnerTypes'
import {
  handoffText,
  transcriptFromItems,
  emptyThreadError,
  withAgentMessages,
} from '../utils/agentTranscript/agentTranscript'
import { agentSystemInstructions } from '../utils/agentSystemInstructions/agentSystemInstructions'
import { agentRunId } from '../utils/agentRunIds/agentRunIds'

export function createAgentClients(
  context: AgentRunnerContext & { startClient: StartClient },
) {
  const {
    key,
    props,
    clients,
    recovering,
    stopClient,
    ownerAlive,
    startClient,
    syntheticRun,
    agentThreads,
    connectionForModel,
    agentRuntimeRoot,
    writeAttachments,
  } = context
  const getClient = async (args: {
    featureId: string
    run: AgentRun
    connection: AgentModelConnection
    allowRestart?: boolean
    cwd?: string
  }): Promise<Client> => {
    const clientKey = key(args.featureId, args.run.id)
    if (!args.run.threadId)
      throw new Error(
        'Conversation history is unavailable because no thread was created.',
      )
    const { state } = await loadFeatureBundle({
      root: props.root,
      featureId: args.featureId,
    })
    const { agents } = readFeatureAgents({ state })
    const runAgent = agents.find((candidate) => candidate.id === args.run.agentId)
    const active = (state.agentRuns ?? []).find(
      (candidate) =>
        candidate.id !== args.run.id &&
        candidate.threadId === args.run.threadId &&
        ['starting', 'running'].includes(candidate.status),
    )
    if (active)
      throw new Error(
        'This conversation is active in a newer run. Open that run to chat.',
      )
    const existing = clients.get(clientKey)
    if (existing) {
      if (existing.signature === args.connection.signature) return existing
      if (!args.allowRestart) return existing
      if (existing.busy)
        throw new Error(
          'The conversation is still responding with the previous model settings. Try again when it finishes.',
        )
      clients.delete(clientKey)
      recovering.delete(clientKey)
      await stopClient(existing)
    }
    if (
      ['starting', 'running'].includes(args.run.status) &&
      args.run.ownerPid !== process.pid &&
      ownerAlive(args.run)
    )
      throw new Error(
        'This run is active in another Agent Center server. Open its Agent Center to chat.',
      )
    let recovery = recovering.get(clientKey)
    if (!recovery) {
      recovery = (async () => {
        const client = await startClient({
          featureId: args.featureId,
          runId: args.run.id,
          connection: args.connection,
          ...(args.cwd ? { cwd: args.cwd } : {}),
        })
        try {
          await client.call('thread/resume', {
            threadId: args.run.threadId,
            cwd: args.cwd ?? props.root,
            approvalPolicy: 'never',
            ...codexSandboxMode({ readOnly: Boolean(runAgent?.worktreePrunedAt) }),
          })
          return client
        } catch (error) {
          clients.delete(clientKey)
          client.child.kill()
          throw error
        }
      })()
      recovering.set(clientKey, recovery)
    }
    try {
      return await recovery
    } finally {
      recovering.delete(clientKey)
    }
  }
  const ensureAgentThread = async (args: {
    featureId: string
    agent: FeatureAgent
    model: AgentModelConfig
    connection: AgentModelConnection
    runtimeRoot?: string
  }): Promise<AgentRun> => {
    if (args.agent.threadId) return syntheticRun(args.agent)
    const creationKey = key(args.featureId, agentRunId(args.agent.id))
    const pending = agentThreads.get(creationKey)
    if (pending) return pending
    const creation = (async (): Promise<AgentRun> => {
      const bundle = await loadFeatureBundle({
        root: props.root,
        featureId: args.featureId,
      })
      const latest = readFeatureAgents({ state: bundle.state })
      const current = latest.agents.find((candidate) => candidate.id === args.agent.id)
      if (current?.threadId) return syntheticRun(current)
      const client = await startClient({
        featureId: args.featureId,
        runId: agentRunId(args.agent.id),
        connection: args.connection,
        ...(args.runtimeRoot ? { cwd: args.runtimeRoot } : {}),
      })
      try {
        const handoff = args.agent.messages?.length
          ? `Conversation so far, handed off from an earlier model. Continue it using this transcript:\n\n${handoffText(args.agent.messages)}`
          : ''
        const developerInstructions = agentSystemInstructions({
          featureId: args.featureId,
          agentName: args.agent.name,
          agentGoal: args.agent.goal,
          feature: bundle.feature,
          featuresPath: (await resolveFeaturesRoot({ root: props.root })).featuresPath,
          handoff,
        })
        const result = await client.call('thread/start', {
          cwd: args.runtimeRoot ?? props.root,
          model: args.model.model,
          approvalPolicy: 'never',
          ...codexSandboxMode({ readOnly: Boolean(current?.worktreePrunedAt) }),
          developerInstructions,
        })
        const threadId = result?.thread?.id
        if (typeof threadId !== 'string' || !threadId)
          throw new Error('Codex did not return a thread ID.')
        await setFeatureAgentThread({
          root: props.root,
          featureId: args.featureId,
          agentId: args.agent.id,
          threadId,
        })
        return { ...syntheticRun({ ...args.agent, threadId }), threadId }
      } catch (error) {
        clients.delete(creationKey)
        client.child.kill()
        throw error
      }
    })()
    agentThreads.set(creationKey, creation)
    try {
      return await creation
    } finally {
      agentThreads.delete(creationKey)
    }
  }
  const readAgentTranscript = async (args: {
    featureId: string
    agent: FeatureAgent
    model: AgentModelConfig
  }): Promise<FeatureAgentMessage[]> => {
    const persisted = args.agent.messages ?? []
    if (args.model.runtime !== 'codex' || !args.agent.threadId) return persisted
    const run = syntheticRun(args.agent)
    const chatKey = key(args.featureId, run.id)
    // Resume the thread in the checkout the agent actually edits, which is the
    // feature's checkout unless the workspace gave the agent its own worktree.
    const { root: runtimeRoot } = await resolveAgentRuntimeRoot({
      root: props.root,
      featureId: args.featureId,
      agent: args.agent,
    })
    const client = await getClient({
      featureId: args.featureId,
      run,
      connection: connectionForModel(args.model),
      cwd: runtimeRoot,
    })
    let stop = true
    try {
      if (client.busy) {
        stop = false
        throw new Error('This agent is still responding.')
      }
      const history = await client.call('thread/read', {
        threadId: args.agent.threadId,
        includeTurns: true,
      })
      const items = (history?.thread?.turns ?? []).flatMap((turn: any) =>
        Array.isArray(turn?.items) ? turn.items : [],
      )
      return [...persisted, ...transcriptFromItems(items)]
    } catch (error) {
      if (emptyThreadError(error instanceof Error ? error.message : '')) return persisted
      throw error
    } finally {
      if (stop) {
        clients.delete(chatKey)
        await stopClient(client)
      }
    }
  }
  const inspectAgentConversation = async (args: {
    featureId: string
    agent: FeatureAgent
    model: AgentModelConfig
    connection: AgentModelConnection
  }) => {
    const runtime = await agentRuntimeRoot({
      featureId: args.featureId,
      agent: args.agent,
    })
    const agent = runtime.agent
    const run = await ensureAgentThread({ ...args, agent, runtimeRoot: runtime.root })
    try {
      const client = await getClient({
        featureId: args.featureId,
        run,
        connection: args.connection,
        cwd: runtime.root,
      })
      const history = await client.call('thread/read', {
        threadId: run.threadId,
        includeTurns: true,
      })
      return {
        run,
        history: withAgentMessages(
          normalizeCodexHistory({ history: history.thread }).history,
          args.agent.messages,
        ),
        progress: client.progress,
        busy: client.busy,
        approval: client.approvals[0] ?? null,
        question: null,
        historyError: null,
        runtimeError: null,
        model: args.model.id,
        runtime: args.model.runtime,
        agent: { id: args.agent.id, name: args.agent.name },
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : 'History unavailable.'
      if (emptyThreadError(message))
        return {
          run,
          history: withAgentMessages({ turns: [] }, args.agent.messages),
          progress: '',
          busy: false,
          approval: null,
          question: null,
          historyError: null,
          runtimeError: null,
          model: args.model.id,
          runtime: args.model.runtime,
          agent: { id: args.agent.id, name: args.agent.name },
        }
      return {
        run,
        history: withAgentMessages({ turns: [] }, args.agent.messages),
        progress: '',
        busy: false,
        approval: null,
        question: null,
        historyError: message,
        runtimeError: null,
        model: args.model.id,
        runtime: args.model.runtime,
        agent: { id: args.agent.id, name: args.agent.name },
      }
    }
  }
  const inspectRun = async (args: {
    featureId: string
    run: AgentRun
    model: AgentModelConfig
    connection: AgentModelConnection
  }) => {
    let run = args.run
    if (
      ['starting', 'running'].includes(run.status) &&
      !ownerAlive(run) &&
      !clients.has(key(args.featureId, run.id))
    ) {
      run = (
        await updateRun({
          root: props.root,
          featureId: args.featureId,
          runId: run.id,
          expectedStatuses: ['starting', 'running'],
          patch: {
            status: 'interrupted',
            finishedAt: new Date().toISOString(),
            error: 'Agent Center restarted while this run was active.',
          },
        })
      ).run
    }
    if (!run.threadId)
      return {
        run,
        history: null,
        progress: '',
        busy: false,
        approval: null,
        question: null,
        historyError: 'No conversation was created.',
        runtimeError: null,
        model: args.model.id,
        runtime: args.model.runtime,
      }
    try {
      const client = await getClient({
        featureId: args.featureId,
        run,
        connection: args.connection,
      })
      const history = await client.call('thread/read', {
        threadId: run.threadId,
        includeTurns: true,
      })
      return {
        run,
        history: normalizeCodexHistory({ history: history.thread }).history,
        progress: client.progress,
        busy: client.busy,
        approval: client.approvals[0] ?? null,
        question: null,
        historyError: null,
        runtimeError: null,
        model: args.model.id,
        runtime: args.model.runtime,
      }
    } catch (error) {
      return {
        run,
        history: null,
        progress: '',
        busy: false,
        approval: null,
        question: null,
        historyError: error instanceof Error ? error.message : 'History unavailable.',
        runtimeError: null,
        model: args.model.id,
        runtime: args.model.runtime,
      }
    }
  }
  const sendWithConnection = async (args: {
    featureId: string
    run: AgentRun
    message: string
    attachments?: PendingAttachment[]
    connection: AgentModelConnection
    model: AgentModelConfig
    workspaceId?: string
    planVersion?: string
    newThread?: boolean
    recordUser?: boolean
    storeUser?: (session?: DevelopmentSession) => Promise<void>
    effort?: string
    runtimeRoot?: string
  }) => {
    const client = await getClient({
      featureId: args.featureId,
      run: args.run,
      connection: args.connection,
      allowRestart: true,
      cwd: args.runtimeRoot,
    })
    const prepared = await writeAttachments({
      featureId: args.featureId,
      attachments: args.attachments,
    })
    const text = [args.message, prepared.text].filter(Boolean).join('\n\n')
    const input = [{ type: 'text', text, text_elements: [] }]
    try {
      if (client.busy) {
        await args.storeUser?.(client.activity?.session())
        if (!client.turnId)
          throw new Error('The current turn is starting; try again shortly.')
        await client.call('turn/steer', {
          threadId: args.run.threadId,
          expectedTurnId: client.turnId,
          input,
        })
        if (args.recordUser)
          client.activity?.recordUserMessage({ id: randomUUID(), text: args.message })
        return { delivered: true }
      }
      const activity = createRuntimeActivity({
        root: props.root,
        model: args.model,
        nativeSessionId: args.run.threadId,
        runSession:
          args.run.taskId && ['starting', 'running'].includes(args.run.status)
            ? {
                id: activityKey({ parts: [args.featureId, args.run.id, 'run'] }),
                startedAt: args.run.startedAt,
              }
            : undefined,
        identity: {
          featureId: args.featureId,
          agentId: args.run.agentId,
          conversationId: args.run.agentId,
          agentTypeId: FEATURE_AGENT_TYPE_ID,
          taskId: args.run.taskId || undefined,
          runId: args.run.taskId ? args.run.id : undefined,
          planVersion: args.run.planVersion || args.planVersion,
          workspaceId: args.workspaceId,
        },
      })
      client.activity = activity
      activity.start()
      if (args.run.threadId && !args.newThread)
        activity.setNativeSession({ id: args.run.threadId, resumed: true })
      client.busy = true
      client.progress = ''
      client.stopped = false
      if (args.recordUser) activity.recordUserMessage({ id: 'user', text: args.message })
      try {
        await args.storeUser?.(activity.session())
        await startCodexTurn({
          client,
          params: {
            threadId: args.run.threadId,
            input,
            model: args.model.model,
            ...(args.effort ? { effort: args.effort } : {}),
          },
        })
        return { delivered: true }
      } catch (error) {
        activity.finish({ status: 'failed' })
        client.busy = false
        throw error
      }
    } catch (error) {
      await prepared.cleanup()
      throw error
    }
  }
  return {
    getClient,
    ensureAgentThread,
    readAgentTranscript,
    inspectAgentConversation,
    inspectRun,
    sendWithConnection,
  }
}

export type AgentClients = ReturnType<typeof createAgentClients>
