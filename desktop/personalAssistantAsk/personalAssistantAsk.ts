import path from 'node:path'

import { z } from 'zod'

import { hqProjectId } from '../../src/modules/hq/core/hqProjectId/hqProjectId'
import { PERSONAL_ASSISTANT_TYPE_ID } from '../../src/schemas/agentType.schema'
import { hqPageIdSchema } from '../../src/schemas/hq.schema'

type Fetch = typeof fetch

/** What an HQ window may ask for: the page it shows, never a project. */
export const personalAssistantAskSchema = z
  .object({
    pageId: hqPageIdSchema.optional(),
    pageTitle: z.string().trim().max(200).optional(),
  })
  .strict()

async function postJson<T>(props: {
  fetch: Fetch
  url: string
  body: unknown
}): Promise<T> {
  const response = await props.fetch(props.url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(props.body),
    signal: AbortSignal.timeout(30_000),
  })
  const body = (await response.json().catch(() => null)) as
    | (T & { error?: { message?: string } })
    | null
  if (!response.ok || !body)
    throw new Error(body?.error?.message ?? `Agent Center answered ${response.status}.`)
  return body
}

/**
 * Starts a Personal Assistant conversation about one project's HQ (and one
 * page of it) in the Projects window, where the global Personal Assistant
 * lives. The project comes from the asking window, never from the request.
 * The conversation starts empty so the person types the question; its subject
 * tells the assistant what it is about.
 */
export function createPersonalAssistantAsk(props: {
  /** Opens (or focuses) the Projects window and resolves to its server URL. */
  openProjects: () => Promise<string | undefined>
  /** Tells the Projects window that a conversation waits for it. */
  notify: () => void
  fetch?: Fetch
}) {
  let pending: string | null = null
  return {
    async start(input: { projectPath: string; ask: unknown }): Promise<{
      conversationId: string
    }> {
      const ask = personalAssistantAskSchema.parse(input.ask ?? {})
      const serverUrl = await props.openProjects()
      if (!serverUrl) throw new Error('The Personal Assistant did not open.')
      const projectId = hqProjectId({ path: input.projectPath }).id
      const name = path.basename(input.projectPath)
      const { conversation } = await postJson<{ conversation: { id: string } }>({
        fetch: props.fetch ?? fetch,
        url: `${serverUrl}/api/agent-conversations`,
        body: {
          typeId: PERSONAL_ASSISTANT_TYPE_ID,
          title: ask.pageTitle
            ? `${name} · ${ask.pageTitle}`.slice(0, 120)
            : `${name} · HQ`,
          subject: {
            kind: 'hq',
            projectId,
            ...(ask.pageId ? { pageId: ask.pageId } : {}),
          },
        },
      })
      pending = conversation.id
      props.notify()
      return { conversationId: conversation.id }
    },
    /** The conversation waiting for the Projects window, taken once. */
    takePending(): string | null {
      const id = pending
      pending = null
      return id
    },
  }
}
