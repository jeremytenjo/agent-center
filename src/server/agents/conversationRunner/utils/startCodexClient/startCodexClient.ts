import { observeCodexTurn } from '../../../codexTurns/codexTurns'
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { appendAgentConversationMessages } from '../../../../../core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import type { AgentModelConnection } from '../../../../../core/agents/agentModelSettings/agentModelSettings'
import { codexSignInRequiredMessage } from '../../../../../modules/projectSetup/core/providerSetupSteps/providerSetupSteps'
import type { AgentMcpServerSpec } from '../../../agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'
import { prepareRuntimeCapabilities } from '../../../agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'
import {
  applyProviderEvents,
  failedTurnMessages,
  translateProviderEvent,
} from '../../../providerEvents/providerEvents'
import { codexSandboxMode } from '../../../../../core/agents/codexSandboxMode/codexSandboxMode'
import type { CodexClient } from '../../conversationRunnerTypes'
import { generatedImagePath } from '../saveGeneratedImages/saveGeneratedImages'
import {
  codexApproval,
  codexTurnOutcome,
  createCodexRpc,
  initializeCodexServer,
  readCodexMessages,
  refuseCodexRequest,
} from '../../../codexAppServer/codexAppServer'
import { finishConversationCodexTurn } from './utils/finishConversationCodexTurn/finishConversationCodexTurn'
import { isPersonRequest } from '../../../codexAppServer/mcpElicitation/mcpElicitation'
import {
  codexPendingQuestion,
  isCodexUserInputRequest,
} from '../../../codexAppServer/userInputRequest/userInputRequest'

/** The project's Codex account is signed out; setup answers with steps instead. */
export class CodexSignInRequiredError extends Error {
  constructor() {
    super(codexSignInRequiredMessage)
    this.name = 'CodexSignInRequiredError'
  }
}

/**
 * Starts the long-lived Codex app server of one conversation and wires its
 * JSON-RPC stream into the conversation: activity, approvals, progress, and
 * the final message of each turn.
 */
export async function startCodexClient(args: {
  root: string
  conversationId: string
  typeName: string
  connection: AgentModelConnection
  runtimeRoot: string
  /** Conversation-specific MCP servers; the app server keeps them for its lifetime. */
  additionalServers?: AgentMcpServerSpec[]
  codexClients: Map<string, CodexClient>
  enqueueSettle: <T>(operation: () => Promise<T>) => Promise<T>
  /** Called once a failed turn settled, with the failure it recorded. */
  onTurnFailed?: (input: { conversationId: string; failure: string }) => void
}): Promise<CodexClient> {
  const runtimeRoot = args.runtimeRoot
  const child = await spawnConversationCodex(args)
  const rpc = createCodexRpc(child)
  let exited = false
  const client: CodexClient = {
    child,
    busy: false,
    progress: '',
    approvals: [],
    activities: [],
    generatedImages: [],
    runtimeRoot,
    baseline: [],
    startRevision: null,
    call: rpc.call,
    notify: rpc.notify,
  }
  const fail = (error: Error): void => {
    if (exited) return
    exited = true
    client.pendingQuestion = null
    rpc.rejectAll(error)
    if (args.codexClients.get(args.conversationId) === client)
      args.codexClients.delete(args.conversationId)
    if (!client.busy) return
    client.activity?.finish({ status: client.stopped ? 'interrupted' : 'failed' })
    void args
      .enqueueSettle(() =>
        appendAgentConversationMessages({
          root: args.root,
          id: args.conversationId,
          messages: failedTurnMessages({
            activities: client.activities,
            text: client.progress,
            error: error.message,
            omitPartial: Boolean(client.stopped),
            errorMessage: { role: 'error' as const, text: error.message },
          }).messages,
        }),
      )
      .catch(() => undefined)
      .finally(() => {
        client.busy = false
      })
  }
  child.on('error', fail)
  child.on('exit', () =>
    fail(
      new Error('Codex app-server exited. Check that Codex is installed and signed in.'),
    ),
  )
  readCodexMessages({
    child,
    onMessage: (message) => {
      observeCodexTurn({
        client,
        method: message.method,
        turnId: message.params?.turn?.id,
      })
      const normalized = translateProviderEvent({
        provider: 'codex',
        input: message,
      }).events
      client.activity?.observe({
        normalized,
        aggregateFileChanges: true,
        providerTurnId:
          typeof message.params?.turn?.id === 'string'
            ? message.params.turn.id
            : undefined,
      })
      client.activities = applyProviderEvents({
        activities: client.activities,
        events: normalized,
      }).activities
      if (rpc.settleResponse(message)) return
      if (message.id !== undefined && message.method) {
        if (isCodexUserInputRequest({ method: message.method })) {
          const { question } = codexPendingQuestion({
            message: { ...message, id: message.id },
          })
          if (question) client.pendingQuestion = question
          else refuseCodexRequest({ child, id: message.id })
          return
        }
        if (!isPersonRequest({ method: message.method }))
          return refuseCodexRequest({ child, id: message.id })
        const approval = codexApproval({
          message: { ...message, id: message.id },
          normalized,
        })
        if (approval) client.approvals.push(approval)
        return
      }
      if (message.method === 'item/completed') {
        const { path } = generatedImagePath({ item: message.params?.item })
        if (path) client.generatedImages.push(path)
        return
      }
      if (message.method === 'item/agentMessage/delta') {
        const event = normalized.find((item) => item.kind === 'message')
        client.progress = (
          client.progress + (event?.kind === 'message' ? event.text : '')
        ).slice(-30_000)
        return
      }
      if (message.method === 'turn/completed') {
        client.pendingQuestion = null
        settleCodexTurn({ args, client, message })
      }
    },
  })
  try {
    await initializeCodexServer({
      call: client.call,
      notify: client.notify,
      clientInfo: { name: 'agent_center', title: 'Agent Center', version: '1.0.0' },
      signedOut: () => new CodexSignInRequiredError(),
    })
    if (exited) throw new Error('Codex app-server exited during startup.')
    args.codexClients.set(args.conversationId, client)
    return client
  } catch (error) {
    child.kill()
    throw error
  }
}

/**
 * Records a completed Codex turn. The client stays busy until the turn's writes
 * settle; a failed turn then reports its failure, for a cheaper-model retry.
 */
function settleCodexTurn(props: {
  args: Parameters<typeof startCodexClient>[0]
  client: CodexClient
  message: Parameters<typeof codexTurnOutcome>[0]
}): void {
  const { args, client } = props
  const { status, failure } = codexTurnOutcome(props.message)
  client.approvals = []
  const generatedImages = client.generatedImages
  client.generatedImages = []
  const stopped = Boolean(client.stopped)
  const activity = client.activity
  client.stopped = false
  void args.enqueueSettle(async () => {
    try {
      await finishConversationCodexTurn({
        root: args.root,
        conversationId: args.conversationId,
        client,
        activity,
        stopped,
        status,
        failure,
        generatedImages,
      })
    } finally {
      client.busy = false
    }
    if (!stopped && status !== 'completed' && status !== 'interrupted' && failure)
      args.onTurnFailed?.({ conversationId: args.conversationId, failure })
  })
}

/** Starts a conversation's Codex app server with full file system access. */
async function spawnConversationCodex(
  args: Parameters<typeof startCodexClient>[0],
): Promise<ChildProcessWithoutNullStreams> {
  const { launch: codexCapabilities } = await prepareRuntimeCapabilities({
    runtime: 'codex',
    browserAgentId: `conversation:${args.conversationId}`,
    ...(args.additionalServers ? { additionalServers: args.additionalServers } : {}),
  })
  return spawn(
    args.connection.command,
    [
      // Conversations get full file system access; Codex defaults to read-only.
      '-c',
      `sandbox_mode="${codexSandboxMode().sandbox}"`,
      'app-server',
      ...codexCapabilities.cliArgs,
      '--listen',
      'stdio://',
    ],
    {
      cwd: args.runtimeRoot,
      env: {
        ...args.connection.env,
        AC_ROOT: args.root,
        AC_CONVERSATION_ID: args.conversationId,
        AC_AGENT_TYPE_NAME: args.typeName,
      },
      stdio: 'pipe',
    },
  )
}
