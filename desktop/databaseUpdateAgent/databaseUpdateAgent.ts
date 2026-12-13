import { findAgentCenterRepository } from '../../src/core/repositories/selfProject/selfProject'
import { DATABASE_UPDATE_AGENT_TYPE_ID } from '../../src/schemas/agentType.schema'
import type { AgentCenterBuild } from '../buildIdentity/buildIdentity'

type Fetch = typeof fetch

/** The first message of a Database Update Agent conversation. */
export function databaseUpdateKickoff(props: {
  build: AgentCenterBuild
  problem: string | undefined
}): string {
  const behind =
    props.build === 'dev'
      ? 'Agent Center Dev, running from this checkout, cannot open the shared database: it was migrated by newer code than this checkout has.'
      : 'The everyday Agent Center cannot open the shared database: Agent Center Dev migrated it past what the everyday build knows.'
  return [
    behind,
    props.problem ? `Agent Center reports: ${props.problem}` : '',
    props.build === 'dev'
      ? 'Find the migrations this checkout is missing and help me get them, then restart Agent Center Dev.'
      : 'Find the migrations, get them onto local main (ask me before merging anything), and run `npm run promote` so the everyday build updates.',
  ]
    .filter(Boolean)
    .join('\n\n')
}

/** What the database health route says is wrong, when it says anything. */
async function readDatabaseProblem(props: {
  serverUrl: string
  fetch: Fetch
}): Promise<string | undefined> {
  try {
    const response = await props.fetch(props.serverUrl + '/api/database/health', {
      signal: AbortSignal.timeout(5_000),
    })
    const body = (await response.json()) as {
      error?: { message?: string }
      migrations?: {
        owner: string
        appliedVersion: number
        latestVersion: number
        state: string
      }[]
    }
    if (body.error?.message) return body.error.message
    const newer = (body.migrations ?? []).filter(
      (item) => item.state === 'newer_than_code',
    )
    return newer.length
      ? newer
          .map(
            (item) =>
              `"${item.owner}" is at version ${item.appliedVersion}; this build knows ${item.latestVersion}.`,
          )
          .join(' ')
      : undefined
  } catch {
    return undefined
  }
}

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
 * Starts a Database Update Agent conversation in the Agent Center repository:
 * opens its project window, creates the conversation and sends the first
 * message, which starts the agent's turn. The caller shows the conversation.
 */
export async function startDatabaseUpdateAgent(props: {
  build: AgentCenterBuild
  home: string
  /** Opens (or focuses) the project window and resolves to its server URL. */
  openProject: (directory: string) => Promise<string | undefined>
  fetch?: Fetch
}): Promise<{ projectPath: string; conversationId: string }> {
  const fetchImpl = props.fetch ?? fetch
  const { repo } = await findAgentCenterRepository({ hostHome: props.home })
  if (!repo)
    throw new Error(
      'The Agent Center repository was not found, so the agent has nowhere to work.',
    )
  const serverUrl = await props.openProject(repo)
  if (!serverUrl) throw new Error('The Agent Center project did not open.')
  const problem = await readDatabaseProblem({ serverUrl, fetch: fetchImpl })
  const { conversation } = await postJson<{ conversation: { id: string } }>({
    fetch: fetchImpl,
    url: serverUrl + '/api/agent-conversations',
    body: { typeId: DATABASE_UPDATE_AGENT_TYPE_ID, title: 'Database update' },
  })
  await postJson({
    fetch: fetchImpl,
    url: `${serverUrl}/api/agent-conversations/${encodeURIComponent(conversation.id)}/messages`,
    body: { message: databaseUpdateKickoff({ build: props.build, problem }) },
  })
  return { projectPath: repo, conversationId: conversation.id }
}

/**
 * Starts the agent from the database banner and hands its conversation to the
 * Agent Center project window. The window takes it when it asks, so one that
 * was still loading when the conversation started opens it too.
 */
export function createDatabaseUpdateAgentLauncher(props: {
  build: AgentCenterBuild
  home: string
  openProject: (directory: string) => Promise<string | undefined>
  /** Tells an open project window that a conversation waits for it. */
  notify: (directory: string) => void
  fetch?: Fetch
}) {
  const pending = new Map<string, string>()
  return {
    async start(): Promise<{ conversationId: string }> {
      const started = await startDatabaseUpdateAgent(props)
      pending.set(started.projectPath, started.conversationId)
      props.notify(started.projectPath)
      return { conversationId: started.conversationId }
    },
    /** The conversation waiting for this project's window, taken once. */
    takePending(directory: string): string | null {
      const id = pending.get(directory) ?? null
      pending.delete(directory)
      return id
    },
  }
}
