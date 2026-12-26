import { observeCodexTurn } from '../../codexTurns/codexTurns'
import type { AgentRunnerContext } from '../agentRunnerContext/agentRunnerContext'
import { codexSignInRequiredMessage } from '../../../../modules/projectSetup/core/providerSetupSteps/providerSetupSteps'
import { translateProviderEvent } from '../../providerEvents/providerEvents'
import type { AgentModelConnection } from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { type Client } from '../agentRunnerTypes'
import {
  codexApproval,
  codexTurnOutcome,
  createCodexRpc,
  initializeCodexServer,
  readCodexMessages,
  refuseCodexRequest,
} from '../../codexAppServer/codexAppServer'
import { spawnFeatureCodex } from './utils/spawnFeatureCodex/spawnFeatureCodex'
import {
  finishFeatureCodexTurn,
  interruptFeatureRun,
} from './utils/finishFeatureCodexTurn/finishFeatureCodexTurn'
import { isPersonRequest } from '../../codexAppServer/mcpElicitation/mcpElicitation'
import {
  codexPendingQuestion,
  isCodexUserInputRequest,
} from '../../codexAppServer/userInputRequest/userInputRequest'

export function createStartClient(context: AgentRunnerContext) {
  const { props, clients, key } = context
  const startClient = async (args: {
    featureId: string
    runId: string
    connection: AgentModelConnection
    cwd?: string
  }): Promise<Client> => {
    const { featureId, runId } = args
    const child = await spawnFeatureCodex({ root: props.root, ...args })
    const rpc = createCodexRpc(child)
    const lifecycle = { registered: false, exited: false }
    const client: Client = {
      child,
      progress: '',
      busy: false,
      signature: args.connection.signature,
      call: rpc.call,
      notify: rpc.notify,
      approvals: [],
    }
    const fail = (error: Error): void => {
      if (lifecycle.exited) return
      lifecycle.exited = true
      client.approvals = []
      client.pendingQuestion = null
      rpc.rejectAll(error)
      if (clients.get(key(featureId, runId)) === client)
        clients.delete(key(featureId, runId))
      if (!lifecycle.registered) return
      client.activity?.finish({ status: 'interrupted' })
      void interruptFeatureRun({ root: props.root, featureId, runId }).catch(
        () => undefined,
      )
    }
    child.on('error', fail)
    child.on('exit', () =>
      fail(
        new Error(
          'Codex app-server exited. Check that Codex is installed and signed in.',
        ),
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
          nativeFeatureTranscript: true,
          providerTurnId:
            typeof message.params?.turn?.id === 'string'
              ? message.params.turn.id
              : undefined,
          providerItem:
            message.method === 'item/completed' ? message.params?.item : undefined,
        })
        if (rpc.settleResponse(message)) return
        if (message.id !== undefined && message.method) {
          if (isCodexUserInputRequest({ method: message.method })) {
            const { question } = codexPendingQuestion({
              message: { ...message, id: message.id },
            })
            if (question) {
              client.pendingQuestion = question
              client.busy = true
            } else {
              refuseCodexRequest({ child, id: message.id })
            }
            return
          }
          if (!isPersonRequest({ method: message.method }))
            return refuseCodexRequest({ child, id: message.id })
          const approval = codexApproval({
            message: { ...message, id: message.id },
            normalized,
          })
          if (!approval) return
          client.approvals.push({ ...approval, method: message.method })
          client.busy = true
        } else if (message.method === 'item/agentMessage/delta') {
          const event = normalized.find((item) => item.kind === 'message')
          client.progress = (
            client.progress + (event?.kind === 'message' ? event.text : '')
          ).slice(-30000)
        } else if (message.method === 'turn/completed') {
          client.pendingQuestion = null
          void finishFeatureCodexTurn({
            context,
            client,
            featureId,
            runId,
            ...codexTurnOutcome(message),
          }).catch(() => undefined)
        }
      },
    })
    try {
      await initializeCodexServer({
        call: client.call,
        notify: client.notify,
        clientInfo: { name: 'feature_manager', title: 'Agent Center', version: '1.0.0' },
        signedOut: () => new Error(codexSignInRequiredMessage),
      })
      if (lifecycle.exited) throw new Error('Codex app-server exited during startup.')
      clients.set(key(featureId, runId), client)
      lifecycle.registered = true
      return client
    } catch (error) {
      child.kill()
      throw error
    }
  }
  return { startClient }
}

export type StartClient = ReturnType<typeof createStartClient>['startClient']
