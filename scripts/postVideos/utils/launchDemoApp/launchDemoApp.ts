import { join } from 'node:path'

import { freePort } from '../../../../e2e/fixtures/freePort/freePort'
import { connectClaude } from '../../../../e2e/fixtures/connectClaude/connectClaude'
import { launchApp } from '../../../../e2e/fixtures/launchApp/launchApp'

export type DemoReply = {
  match: string
  title?: string
  /** Browser panel actions the agent takes before replying, through the real bridge. */
  browser?: Array<{ action: string; afterMs?: number } & Record<string, unknown>>
  /** Scripted tool calls emitted before the reply text. */
  tools?: Array<{
    name: string
    input: Record<string, unknown>
    result: string
    beforeMs?: number
    afterMs?: number
  }>
} & (
  | { reply: string }
  /** A reply streamed in parts, optionally ending in a provider error. */
  | { chunks: string[]; error?: string }
)

/**
 * Launches the real desktop app on a temporary project, as the e2e specs do,
 * but as the shipped Agent Center build, so a post video shows what readers
 * install rather than the Preview badge and Promote action. Agent turns go to
 * `demoClaude`, which answers with the scenario's scripted `replies`.
 */
export async function launchDemoApp(
  props: { replies?: DemoReply[]; files?: Record<string, string>; name?: string } = {},
): ReturnType<typeof launchApp> {
  // A preview port nothing listens on, so the Browser tab never shows another
  // local app (and its path) that happens to use the default port.
  const { port } = await freePort()
  const result = await launchApp({
    files: {
      'agent-center.config.ts': `export default { features: { path: 'features' }, preview: { port: ${port} } }\n`,
      ...props.files,
    },
    // A plain project name for the title bar instead of a random temporary one.
    name: props.name ?? 'storefront',
    env: {
      AGENT_CENTER_BUILD: 'everyday',
      AC_CLAUDE_COMMAND: join(import.meta.dirname, '..', 'demoClaude', 'demoClaude.mjs'),
      DEMO_CLAUDE_REPLIES: JSON.stringify(props.replies ?? []),
    },
  })
  await connectClaude({ launched: result.launched })
  return result
}
