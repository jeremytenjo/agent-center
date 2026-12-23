import { observeCodexTurn } from '../../codexTurns/codexTurns'
import type { AgentRunnerContext } from '../agentRunnerContext/agentRunnerContext'
import { codexSignInRequiredMessage } from '../../../../modules/projectSetup/core/providerSetupSteps/providerSetupSteps'
import { prepareRuntimeCapabilities } from '../../agentCapabilities/runtimeCapabilityAdapters/runtimeCapabilityAdapters'
import { translateProviderEvent } from '../../providerEvents/providerEvents'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { updateRun } from '../../../../core/agents/agentRuns/agentRuns'
import { describeCodexTurnFailure } from '../../runtimeFailures/runtimeFailures'
import { worktreeSandboxDirectories } from '../../../../core/agents/agentWorktrees/agentWorktrees'
import { noteFeatureAgentActivity } from '../../../../core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import { type AgentModelConnection } from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { loadFeatureBundle } from '../../../../core/features/loadFeatureBundle/loadFeatureBundle'
import { resolveFeaturesRoot } from '../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { type Client, type RpcMessage } from '../agentRunnerTypes'
import { featureBrowserAgentId, sandboxTempRoot } from '../utils/agentRunIds/agentRunIds'

export function createStartClient(context: AgentRunnerContext) {
  const { props, clients, key, appendMessages } = context
  const startClient = async (args: {
    featureId: string
    runId: string
    connection: AgentModelConnection
    cwd?: string
  }): Promise<Client> => {
    // The canonical feature directory is outside the agent worktree. Grant it as
    // an additional writable root so plan edits work with the Codex runtime too.
    const { featuresRoot, featuresPath } = await resolveFeaturesRoot({
      root: props.root,
    })
    const featureDirectory = join(featuresRoot, args.featureId)
    const featurePath = `${featuresPath}/${args.featureId}`
    const sandboxDirectories = await worktreeSandboxDirectories({
      root: props.root,
      cwd: args.cwd ?? props.root,
    })
    const { launch: codexCapabilities } = await prepareRuntimeCapabilities({
      runtime: 'codex',
      browserAgentId: featureBrowserAgentId(args.featureId, args.runId),
    })
    const child = spawn(
      args.connection.command,
      [
        '--add-dir',
        featureDirectory,
        '--add-dir',
        sandboxTempRoot,
        ...sandboxDirectories.flatMap((directory) => ['--add-dir', directory]),
        'app-server',
        ...codexCapabilities.cliArgs,
        '--listen',
        'stdio://',
      ],
      {
        cwd: props.root,
        stdio: 'pipe',
        env: {
          ...args.connection.env,
          AC_ROOT: props.root,
          AC_FEATURE_ID: args.featureId,
          AC_FEATURES_PATH: featuresPath,
          AC_FEATURE_PATH: featurePath,
          AC_FEATURE_DIR: featureDirectory,
          AC_CLI: join(
            process.env.AGENT_CENTER_HOME ??
              join(props.root, 'integrations', 'agent-center'),
            'scripts',
            'ac',
          ),
        },
      },
    )
    let sequence = 0
    let registered = false
    let exited = false
    const pending = new Map<
      number,
      {
        resolve: (result: any) => void
        reject: (error: Error) => void
        timer: NodeJS.Timeout
      }
    >()
    const client: Client = {
      child,
      progress: '',
      busy: false,
      signature: args.connection.signature,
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
      approvals: [],
    }
    const fail = (error: Error): void => {
      if (exited) return
      exited = true
      client.approvals = []
      pending.forEach((entry) => {
        clearTimeout(entry.timer)
        entry.reject(error)
      })
      pending.clear()
      if (clients.get(key(args.featureId, args.runId)) === client)
        clients.delete(key(args.featureId, args.runId))
      if (!registered) return
      client.activity?.finish({ status: 'interrupted' })
      void loadFeatureBundle({ root: props.root, featureId: args.featureId })
        .then(({ state }) => {
          const run = (state.agentRuns ?? []).find(
            (candidate) => candidate.id === args.runId,
          )
          if (run && ['starting', 'running'].includes(run.status))
            return updateRun({
              root: props.root,
              featureId: args.featureId,
              runId: args.runId,
              expectedStatuses: ['starting', 'running'],
              patch: {
                status: 'interrupted',
                error:
                  'Codex app-server exited. Resume the conversation from Agent Center.',
                finishedAt: new Date().toISOString(),
              },
            })
        })
        .catch(() => undefined)
    }
    child.on('error', fail)
    child.on('exit', () =>
      fail(
        new Error(
          'Codex app-server exited. Check that Codex is installed and signed in.',
        ),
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
        nativeFeatureTranscript: true,
        providerTurnId:
          typeof message.params?.turn?.id === 'string'
            ? message.params.turn.id
            : undefined,
        providerItem:
          message.method === 'item/completed' ? message.params?.item : undefined,
      })
      if (message.id !== undefined && !message.method && typeof message.id === 'number') {
        const entry = pending.get(message.id)
        if (entry) {
          clearTimeout(entry.timer)
          pending.delete(message.id)
          if (message.error)
            entry.reject(new Error(message.error.message ?? 'Codex request failed.'))
          else entry.resolve(message.result)
        }
      } else if (message.id !== undefined && message.method) {
        const method = message.method
        if (method.endsWith('/requestApproval')) {
          const params = message.params ?? {}
          const normalizedApproval = normalized.find((item) => item.kind === 'approval')
          if (normalizedApproval?.kind !== 'approval') return
          client.approvals.push({
            id: normalizedApproval.id,
            requestId: message.id,
            method,
            kind: normalizedApproval.approvalKind,
            title: normalizedApproval.title,
            ...(normalizedApproval.command
              ? { command: normalizedApproval.command }
              : {}),
            ...(normalizedApproval.cwd ? { cwd: normalizedApproval.cwd } : {}),
            ...(normalizedApproval.reason ? { reason: normalizedApproval.reason } : {}),
            ...(params.permissions && typeof params.permissions === 'object'
              ? { permissions: params.permissions as Record<string, unknown> }
              : {}),
          })
          client.busy = true
          return
        }
        child.stdin.write(
          `${JSON.stringify({ id: message.id, error: { code: -32601, message: 'This client cannot approve this request.' } })}\n`,
        )
      } else if (message.method === 'item/agentMessage/delta') {
        const event = normalized.find((item) => item.kind === 'message')
        client.progress = (
          client.progress + (event?.kind === 'message' ? event.text : '')
        ).slice(-30000)
      } else if (message.method === 'turn/completed') {
        client.busy = false
        client.approvals = []
        const turn = message.params?.turn as
          | { status?: string; error?: { message?: string } }
          | undefined
        const status = turn?.status
        client.activity?.finish({
          status:
            status === 'completed' || status === 'interrupted'
              ? status
              : client.stopped
                ? 'interrupted'
                : 'failed',
          observedTurn: status === 'completed',
        })
        // Codex reports the reason a turn failed; keep it instead of a generic status.
        const failure = describeCodexTurnFailure({
          message:
            turn?.error?.message ??
            (typeof message.params?.error?.message === 'string'
              ? message.params.error.message
              : ''),
          status,
        })
        void loadFeatureBundle({ root: props.root, featureId: args.featureId })
          .then(({ state }) => {
            const run = (state.agentRuns ?? []).find(
              (candidate) => candidate.id === args.runId,
            )
            const agentId = args.runId.startsWith('agent:')
              ? args.runId.slice('agent:'.length)
              : run?.agentId
            const stopped = Boolean(client.stopped)
            client.stopped = false
            if (agentId && !stopped)
              void noteFeatureAgentActivity({
                root: props.root,
                featureId: args.featureId,
                agentId,
                role: status === 'completed' ? 'agent' : 'error',
                text: client.progress || (status === 'completed' ? '' : failure),
              }).catch(() => undefined)
            // A failed turn leaves no agent message in the thread, so record the
            // reason in the transcript. Otherwise the run looks idle with no reply
            // and the supervisor settles it as interrupted instead of failed.
            if (agentId && !stopped && status !== 'completed') {
              void appendMessages({
                featureId: args.featureId,
                agentId,
                messages: [{ role: 'error', text: failure }],
              }).catch(() => undefined)
            }
            if (run && ['starting', 'running'].includes(run.status))
              return updateRun({
                root: props.root,
                featureId: args.featureId,
                runId: args.runId,
                expectedStatuses: ['starting', 'running'],
                patch: {
                  status:
                    status === 'completed'
                      ? 'completed'
                      : status === 'interrupted'
                        ? 'interrupted'
                        : 'failed',
                  finishedAt: new Date().toISOString(),
                  ...(status === 'completed' ? {} : { error: failure }),
                },
              })
          })
          .catch(() => undefined)
      }
    })
    try {
      await client.call('initialize', {
        clientInfo: {
          name: 'feature_manager',
          title: 'Agent Center',
          version: '1.0.0',
        },
        capabilities: {},
      })
      client.notify('initialized')
      const account = await client.call('account/read', { refreshToken: false })
      if (account?.requiresOpenaiAuth && !account.account)
        throw new Error(codexSignInRequiredMessage)
      if (exited) throw new Error('Codex app-server exited during startup.')
      clients.set(key(args.featureId, args.runId), client)
      registered = true
      return client
    } catch (error) {
      child.kill()
      throw error
    }
  }
  return { startClient }
}

export type StartClient = ReturnType<typeof createStartClient>['startClient']
