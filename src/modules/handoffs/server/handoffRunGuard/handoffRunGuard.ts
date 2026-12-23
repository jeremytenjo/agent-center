import type { IncomingMessage } from 'node:http'

import { isDatabaseError } from '../../../../core/database/databaseError/databaseError'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { hasActiveHandoffRun } from '../../core/handoffPermissions/handoffPermissions'
import { isTrustedHostRequest } from '../handoffRoutes/handoffRoutes'

/**
 * Refuses an answer to a provider approval or native question of a
 * conversation that is executing a handoff run, unless the desktop host sent
 * it. Those requests always stay with the person (see docs/agent-handoffs.md):
 * the local API has no user authentication and agents can reach it, so a
 * Manager or any other agent could otherwise answer on the person's behalf.
 * Other conversations keep answering over the local API as before.
 */
export async function assertPersonAnswersHandoffRun(props: {
  root: string
  conversationId: string
  request: IncomingMessage
  hostToken: string | undefined
}): Promise<void> {
  if (
    isTrustedHostRequest({ request: props.request, hostToken: props.hostToken }).trusted
  )
    return
  // Without the database no coordinator runs a handoff, so nothing is bound;
  // failing closed here would block every conversation's approvals instead.
  const { active } = await hasActiveHandoffRun({
    root: props.root,
    conversationId: props.conversationId,
  }).catch((error: unknown) => {
    if (isDatabaseError(error)) return { active: false }
    throw error
  })
  if (!active) return
  throw new AgentCenterError({
    code: ERROR_CODES.repositoryBoundary,
    message:
      'This conversation is running a handoff. Answer its permission requests and questions in the Agent Center desktop app.',
  })
}
