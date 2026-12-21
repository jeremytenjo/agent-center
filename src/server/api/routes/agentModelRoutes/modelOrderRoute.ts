import { z } from 'zod'
import { reorderProviderModels } from '../../../../core/agents/agentModelSettings/agentModelSettings'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import { readBody, sendJson } from '../../http/http'
import type { Route } from '../../routeContext/routeContext'

export const modelOrderRoute: Route = {
  method: 'POST',
  path: '/api/agent-models/provider/reorder',
  handle: async ({ request, response, modelRoot }) => {
    const parsed = z
      .object({
        providerName: z.string().trim().min(1).max(40),
        modelIds: z.array(z.string().min(1).max(64)).min(1),
      })
      .strict()
      .safeParse(await readBody({ request }))
    if (!parsed.success)
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: 'Choose a valid model order.',
      })
    try {
      sendJson({
        response,
        status: 200,
        body: await reorderProviderModels({ root: modelRoot, ...parsed.data }),
      })
    } catch (error) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: error instanceof Error ? error.message : 'Could not reorder models.',
      })
    }
  },
}
