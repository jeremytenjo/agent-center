import type { Socket } from 'node:net'

import { type Request, methods } from '../../../supervisorProtocol/supervisorProtocol'
import {
  AgentCenterError,
  ERROR_CODES,
  isAgentCenterError,
} from '../../../../../../core/errors/AgentCenterError'
import type { SupervisorState } from '../../supervisorState/supervisorState'
import { dispatchSupervisorMethod } from '../../dispatchSupervisorMethod/dispatchSupervisorMethod'

export type SupervisorLifecycle = {
  /** Set once a restart or shutdown was accepted; new work is declined. */
  retiring: boolean
  shutdown: () => void
}

/** Answers one request line on a supervisor socket and ends the connection. */
export async function answerSupervisorRequest(props: {
  state: SupervisorState
  lifecycle: SupervisorLifecycle
  socket: Socket
  line: string
}): Promise<void> {
  const { state, lifecycle, socket } = props
  try {
    const message = JSON.parse(props.line) as Request
    if (message.method === 'ping') {
      socket.end(`${JSON.stringify({ value: state.props.root })}\n`)
      return
    }
    if (message.method === 'stamp') {
      socket.end(`${JSON.stringify({ value: await state.stamp })}\n`)
      return
    }
    if (message.method === 'bridge') {
      socket.end(
        `${JSON.stringify({ value: process.env.AGENT_CENTER_BROWSER_CONTROL_URL?.trim() ?? '' })}\n`,
      )
      return
    }
    // Decline new work before dispatch once restart has been accepted.
    // The client may safely retry this response even for mutations.
    if (lifecycle.retiring)
      throw new AgentCenterError({
        code: ERROR_CODES.conflict,
        message: 'The agent runtime is being replaced.',
        details: { runtimeRestarting: true },
      })
    if (message.method === 'restart') {
      const { active, genericActive, starting, locks } = state
      if (
        active.size > 0 ||
        genericActive.size > 0 ||
        starting.size > 0 ||
        locks.size > 0
      )
        throw new AgentCenterError({
          code: ERROR_CODES.conflict,
          message:
            'An agent is still running. Wait for it to finish before restarting the runtime.',
        })
      lifecycle.retiring = true
      socket.end(
        `${JSON.stringify({ value: { restarted: true } })}\n`,
        lifecycle.shutdown,
      )
      return
    }
    if (!methods.includes(message.method))
      throw new Error('Unknown agent runtime operation.')
    const value = await dispatchSupervisorMethod(state, {
      method: message.method,
      args: message.args,
    })
    socket.end(`${JSON.stringify({ value })}\n`)
  } catch (error) {
    const failure = isAgentCenterError(error)
      ? { message: error.message, code: error.code, details: error.details }
      : { message: error instanceof Error ? error.message : 'Agent runtime failed.' }
    socket.end(`${JSON.stringify({ error: failure })}\n`)
  }
}
