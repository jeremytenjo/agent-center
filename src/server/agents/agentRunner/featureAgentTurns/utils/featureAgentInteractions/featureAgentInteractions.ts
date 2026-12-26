import type { AgentRunnerServices } from '../../../agentRunnerTypes'
import { recordQuestionAnswers } from '../../../../../../core/agents/questionAnswers/questionAnswers'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { appendFeatureAgentMessages } from '../../../../../../core/agents/featureAgents/featureAgentActivity/featureAgentActivity'
import { agentRunId } from '../../../utils/agentRunIds/agentRunIds'
import { elicitationResult } from '../../../../codexAppServer/mcpElicitation/mcpElicitation'
import { codexUserInputResult } from '../../../../codexAppServer/userInputRequest/userInputRequest'

export function createFeatureAgentInteractions(context: AgentRunnerServices) {
  const { resolveAgent, props, dshJobs, dshKey, readDshQuestion, clients, key } = context
  const respondToApproval = async (args: {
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
    client.approvals = client.approvals.filter(
      (candidate) => candidate.id !== approval.id,
    )
    client.activity?.resolveApproval({ id: approval.id, decision: args.decision })
    return { ok: true }
  }
  const answerQuestion = async (args: {
    featureId: string
    agentId?: string
    questionId: string
    answer: unknown
  }) => {
    const resolved = await resolveAgent({
      featureId: args.featureId,
      agentId: args.agentId,
    })
    const client = clients.get(key(args.featureId, agentRunId(resolved.agent.id)))
    if (client?.pendingQuestion?.id === args.questionId) {
      const pending = client.pendingQuestion
      client.pendingQuestion = null
      const { result } = codexUserInputResult({
        question: pending,
        answer: args.answer,
      })
      client.child.stdin.write(`${JSON.stringify({ id: pending.requestId, result })}\n`)
      const record = recordQuestionAnswers({ question: pending, answer: args.answer })
      await appendFeatureAgentMessages({
        root: props.root,
        featureId: args.featureId,
        agentId: resolved.agent.id,
        activitySession: client.activity?.session(),
        messages: [{ role: 'user', text: record.text, answers: record.answers }],
      }).catch(() => undefined)
      return { ok: true }
    }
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
  }
  return { respondToApproval, answerQuestion }
}
