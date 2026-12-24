import type { SupervisorState } from '../../../supervisorState/supervisorState'
import type { Runner } from '../../../../supervisorProtocol/supervisorProtocol'

/**
 * A feature agent's conversation for the chat. While an earlier process may
 * still own the agent it shows the stored messages; otherwise it reflects the
 * run journal: finishing, interrupted or failed.
 */
export async function inspectSupervisedFeature(props: {
  state: SupervisorState
  args: Record<string, unknown>
}): Promise<unknown> {
  const { state, args } = props
  const { runner, active, withAgentLock, key, readAgent, resolveAgentId, reconcile } =
    state
  const agentId = await resolveAgentId(args)
  return await withAgentLock(key(String(args.featureId ?? ''), agentId), async () => {
    const recovered = await reconcile({ ...args, agentId })
    if (recovered.uncertain) {
      const agent = await readAgent(args)
      const items = (agent.messages ?? []).map((item) => ({
        id: item.id,
        type:
          item.role === 'user'
            ? 'userMessage'
            : item.role === 'agent'
              ? 'agentMessage'
              : 'errorMessage',
        text: item.text,
        ...(item.answers?.length ? { answers: item.answers } : {}),
      }))
      return {
        run: {
          id: `agent:${agent.id}`,
          taskId: '',
          planVersion: '',
          status: 'interrupted',
          startedAt: agent.createdAt,
          threadId: agent.threadId,
          agentId: agent.id,
        },
        history: { turns: items.length ? [{ items }] : [] },
        progress: '',
        busy: false,
        approval: null,
        question: null,
        historyError: null,
        runtimeError:
          'An earlier agent process may still be running. Wait for it to exit before retrying; its last request may have partially completed.',
        model: agent.modelId,
        agent: { id: agent.id, name: agent.name },
      }
    } else {
      const result = await runner.inspectFeature(
        args as Parameters<Runner['inspectFeature']>[0],
      )
      const entry = active.get(key(String(args.featureId ?? ''), agentId))
      if (entry && !result.busy)
        return {
          ...result,
          busy: true,
          progress: 'Finishing response…',
          runtimeError: entry.error ?? result.runtimeError,
        }
      if (recovered.journal?.status === 'interrupted' && !result.busy)
        return {
          ...result,
          run: { ...result.run, status: 'interrupted' },
          runtimeError:
            'The previous agent run was interrupted. Check its work before sending another message.',
        }
      if (recovered.journal?.status === 'failed' && !result.busy)
        return { ...result, run: { ...result.run, status: 'failed' } }
      return result
    }
  })
}
