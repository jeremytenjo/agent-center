import { observeCodexTurn } from '../../../codexTurns/codexTurns'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

import { updateAgentConversationRuntime } from '../../../../../core/agents/agentConversations/agentConversations'
import { appendAgentConversationMessages } from '../../../../../core/agents/agentConversations/agentConversationMessages/agentConversationMessages'
import type { AgentModelConnection } from '../../../../../core/agents/agentModelSettings/agentModelSettings'
import { codexSignInRequiredMessage } from '../../../../../modules/projectSetup/core/providerSetupSteps/providerSetupSteps'
import type { AgentMcpServerSpec } from '../../../agentCapabilities/resolveAgentCapabilities/resolveAgentCapabilities'
import { prepareRuntimeCapabilities } from '../../../agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'
import {
  appendWorkingTreeChanges,
  dropFileChangeActivities,
  turnFileChanges,
} from '../../../gitChanges/gitChanges'
import {
  applyProviderEvents,
  failedTurnMessages,
  partialResponseText,
  translateProviderEvent,
} from '../../../providerEvents/providerEvents'
import { describeCodexTurnFailure } from '../../../runtimeFailures/runtimeFailures'
import { codexSandboxMode } from '../../../../../core/agents/codexSandboxMode/codexSandboxMode'
import type { CodexClient } from '../../conversationRunnerTypes'
import {
  generatedImagePath,
  saveGeneratedImages,
} from '../saveGeneratedImages/saveGeneratedImages'

type RpcMessage = {
  id?: number | string
  method?: string
  params?: Record<string, any>
  result?: any
  error?: { message?: string }
}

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
}): Promise<CodexClient> {
  const runtimeRoot = args.runtimeRoot
  const { launch: codexCapabilities } = await prepareRuntimeCapabilities({
    runtime: 'codex',
    browserAgentId: `conversation:${args.conversationId}`,
    ...(args.additionalServers ? { additionalServers: args.additionalServers } : {}),
  })
  const child = spawn(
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
      cwd: runtimeRoot,
      env: {
        ...args.connection.env,
        AC_ROOT: args.root,
        AC_CONVERSATION_ID: args.conversationId,
        AC_AGENT_TYPE_NAME: args.typeName,
      },
      stdio: 'pipe',
    },
  )
  let sequence = 0
  let exited = false
  const pending = new Map<
    number,
    {
      resolve: (result: any) => void
      reject: (error: Error) => void
      timer: NodeJS.Timeout
    }
  >()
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
    call: (method, params) =>
      new Promise((resolve, reject) => {
        const id = ++sequence
        const timer = setTimeout(() => {
          pending.delete(id)
          reject(new Error(`Codex ${method} timed out.`))
        }, 30_000)
        pending.set(id, { resolve, reject, timer })
        child.stdin.write(`${JSON.stringify({ id, method, params })}\n`, (error) => {
          if (error) {
            clearTimeout(timer)
            pending.delete(id)
            reject(error)
          }
        })
      }),
    notify: (method, params = {}) => {
      child.stdin.write(`${JSON.stringify({ method, params })}\n`)
    },
  }
  const fail = (error: Error): void => {
    if (exited) return
    exited = true
    pending.forEach((entry) => {
      clearTimeout(entry.timer)
      entry.reject(error)
    })
    pending.clear()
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
  child.stderr.resume()
  createInterface({ input: child.stdout }).on('line', (line) => {
    let message: RpcMessage
    try {
      message = JSON.parse(line) as RpcMessage
    } catch {
      return
    }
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
        typeof message.params?.turn?.id === 'string' ? message.params.turn.id : undefined,
    })
    client.activities = applyProviderEvents({
      activities: client.activities,
      events: normalized,
    }).activities
    if (message.id !== undefined && !message.method && typeof message.id === 'number') {
      const entry = pending.get(message.id)
      if (!entry) return
      clearTimeout(entry.timer)
      pending.delete(message.id)
      if (message.error)
        entry.reject(new Error(message.error.message ?? 'Codex request failed.'))
      else entry.resolve(message.result)
      return
    }
    if (message.id !== undefined && message.method) {
      if (message.method.endsWith('/requestApproval')) {
        const params = message.params ?? {}
        const translatedApproval = normalized.find((item) => item.kind === 'approval')
        if (translatedApproval?.kind !== 'approval') return
        client.approvals.push({
          id: translatedApproval.id,
          requestId: message.id,
          kind: translatedApproval.approvalKind,
          title: translatedApproval.title,
          ...(translatedApproval.command ? { command: translatedApproval.command } : {}),
          ...(translatedApproval.cwd ? { cwd: translatedApproval.cwd } : {}),
          ...(translatedApproval.reason ? { reason: translatedApproval.reason } : {}),
          ...(params.permissions && typeof params.permissions === 'object'
            ? { permissions: params.permissions as Record<string, unknown> }
            : {}),
        })
        return
      }
      child.stdin.write(
        `${JSON.stringify({ id: message.id, error: { code: -32601, message: 'This client cannot approve this request.' } })}\n`,
      )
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
      const turn = message.params?.turn as
        | { status?: string; error?: { message?: string } }
        | undefined
      const status = turn?.status
      // Codex reports the reason a turn failed; keep it instead of a generic status.
      const failure = describeCodexTurnFailure({
        message:
          turn?.error?.message ??
          (typeof message.params?.error?.message === 'string'
            ? message.params.error.message
            : ''),
        status,
      })
      client.approvals = []
      const generatedImages = client.generatedImages
      client.generatedImages = []
      const stopped = Boolean(client.stopped)
      const activity = client.activity
      client.stopped = false
      // Keep busy true until the turn's writes settle, then go idle.
      void args.enqueueSettle(async () => {
        try {
          if (stopped) {
            activity?.finish({ status: 'interrupted' })
            await updateAgentConversationRuntime({
              root: args.root,
              id: args.conversationId,
              patch: { workingSince: null },
            }).catch(() => undefined)
            return
          }
          if (!stopped) {
            await appendWorkingTreeChanges({
              root: client.runtimeRoot,
              activities: client.activities,
              baseline: client.baseline,
              ...(client.startRevision ? { revision: client.startRevision } : {}),
            }).catch(() => undefined)
          }
          // The final message keeps the turn's changes so its card survives later turns.
          const changes = turnFileChanges(client.activities)
          activity?.finish({
            status:
              status === 'completed' || status === 'interrupted' ? status : 'failed',
            observedTurn: status === 'completed',
            changes:
              status === 'completed' && !client.progress.trim()
                ? changes.length
                : undefined,
          })
          if (status === 'completed') {
            const text = client.progress.trim()
            const { attachments } = await saveGeneratedImages({
              root: args.root,
              conversationId: args.conversationId,
              paths: generatedImages,
            }).catch(() => ({ attachments: [] }))
            if (text || attachments.length) {
              await appendAgentConversationMessages({
                root: args.root,
                id: args.conversationId,
                activitySession: activity?.session(),
                messages: [
                  {
                    role: 'agent',
                    text,
                    changes,
                    ...(attachments.length ? { attachments } : {}),
                  },
                ],
              })
                .then(() => dropFileChangeActivities(client.activities))
                .catch(() => undefined)
            } else {
              await updateAgentConversationRuntime({
                root: args.root,
                id: args.conversationId,
                patch: { workingSince: null },
              }).catch(() => undefined)
            }
            return
          }
          const partialText = partialResponseText({
            activities: client.activities,
            text: client.progress,
            error: failure,
          }).text
          const { attachments } = await saveGeneratedImages({
            root: args.root,
            conversationId: args.conversationId,
            paths: generatedImages,
          }).catch(() => ({ attachments: [] }))
          await appendAgentConversationMessages({
            root: args.root,
            id: args.conversationId,
            activitySession: activity?.session(),
            messages: [
              ...(partialText || attachments.length
                ? [
                    {
                      role: 'agent' as const,
                      text: partialText,
                      ...(attachments.length ? { attachments } : {}),
                    },
                  ]
                : []),
              { role: 'error', text: failure, changes },
            ],
          })
            .then(() => dropFileChangeActivities(client.activities))
            .catch(() => undefined)
        } finally {
          client.busy = false
        }
      })
    }
  })
  try {
    await client.call('initialize', {
      clientInfo: { name: 'agent_center', title: 'Agent Center', version: '1.0.0' },
      capabilities: {},
    })
    client.notify('initialized')
    const account = await client.call('account/read', { refreshToken: false })
    if (account?.requiresOpenaiAuth && !account.account)
      throw new CodexSignInRequiredError()
    if (exited) throw new Error('Codex app-server exited during startup.')
    args.codexClients.set(args.conversationId, client)
    return client
  } catch (error) {
    child.kill()
    throw error
  }
}
