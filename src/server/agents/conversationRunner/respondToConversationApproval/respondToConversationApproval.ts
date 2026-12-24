import { elicitationResult } from '../../codexAppServer/mcpElicitation/mcpElicitation'
import type { ConversationRunnerState } from '../conversationRunnerState/conversationRunnerState'

/** Answers a pending provider approval of a conversation's Antigravity or Codex turn. */
export async function respondToConversationApproval(
  state: ConversationRunnerState,
  args: {
    conversationId: string
    approvalId: string
    decision: 'accept' | 'acceptForSession' | 'decline'
  },
): Promise<{ ok: boolean }> {
  const { dshJobs, codexClients } = state
  const job = dshJobs.get(args.conversationId)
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
  const client = codexClients.get(args.conversationId)
  const approval = client?.approvals.find((item) => item.id === args.approvalId)
  if (!client || !approval) throw new Error('This approval is no longer pending.')
  const result =
    approval.kind === 'mcp'
      ? elicitationResult({ decision: args.decision, content: approval.content })
      : approval.kind === 'permissions'
        ? args.decision === 'decline'
          ? { permissions: {}, scope: 'turn' }
          : {
              permissions: approval.permissions ?? {},
              scope: args.decision === 'acceptForSession' ? 'session' : 'turn',
            }
        : { decision: args.decision }
  client.child.stdin.write(`${JSON.stringify({ id: approval.requestId, result })}\n`)
  client.approvals = client.approvals.filter((item) => item.id !== args.approvalId)
  client.activity?.resolveApproval({ id: approval.id, decision: args.decision })
  return { ok: true }
}
