import type { LaunchedApp } from '../launchApp/launchApp'

/** The model and effort end-to-end agents run with unless a test picks its own. */
export const E2E_AGENT_MODEL = { modelId: 'claude-haiku-5-5', effort: 'medium' }

/**
 * Connects the fake Claude for the project and makes Haiku at medium effort the
 * default, so test turns never default to the largest model. The settings
 * defaults spec checks the shipped defaults and connects on its own instead.
 */
export async function connectClaude(props: { launched: LaunchedApp }): Promise<void> {
  await props.launched.api({
    path: '/api/agent-models/connect-claude',
    body: { account: 'project' },
  })
  await props.launched.api({
    path: `/api/agent-models/${E2E_AGENT_MODEL.modelId}/default`,
    body: {},
  })
  await props.launched.api({
    path: '/api/agent-models/default-effort',
    body: { effort: E2E_AGENT_MODEL.effort },
  })
}
