import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

import { listAgentConversations } from '../../../../core/agents/agentConversations/agentConversations'
import { withLocalStoreLock } from '../../../../core/agents/notifications/notifications'
import { AgentCenterError, ERROR_CODES } from '../../../../core/errors/AgentCenterError'
import {
  scheduledAgentStateFileSchema,
  type ScheduledAgentStateFile,
} from '../../../../schemas/scheduledAgent.schema'
import { scheduledAgentStateFile } from '../scheduledAgentPaths/scheduledAgentPaths'

/** Runs older than this drop off the history. */
const MAX_RUNS = 1_000

export const emptyScheduledAgentState = (): ScheduledAgentStateFile => ({
  schemaVersion: 1,
  agents: {},
  runs: [],
})

/**
 * Run history and last-run times aren't committed: on a Mac without this
 * project's local state they are rebuilt from its Scheduled run conversations,
 * so a schedule doesn't fire again for a run that already happened.
 */
async function rebuildScheduledAgentState(props: {
  root: string
}): Promise<ScheduledAgentStateFile> {
  const state = emptyScheduledAgentState()
  const { conversations } = await listAgentConversations({ root: props.root }).catch(
    () => ({
      conversations: [],
    }),
  )
  const runs = conversations
    .flatMap((conversation) =>
      conversation.subject?.kind === 'scheduled' && conversation.subject.purpose === 'run'
        ? [
            {
              agentId: conversation.subject.agentId,
              conversationId: conversation.id,
              at: conversation.createdAt,
            },
          ]
        : [],
    )
    .sort((left, right) => left.at.localeCompare(right.at))
  for (const run of runs) {
    state.runs.push({ ...run, outcome: 'started' })
    state.agents[run.agentId] = { lastRunAt: run.at }
  }
  return scheduledAgentStateFileSchema.parse(state)
}

/** The project's Scheduled agent state; a missing file is rebuilt from run conversations. */
export async function readScheduledAgentState(props: {
  root: string
}): Promise<{ state: ScheduledAgentStateFile }> {
  const { file } = scheduledAgentStateFile(props)
  const text = await readFile(file, 'utf8').catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null
    throw error
  })
  if (text === null) return { state: await rebuildScheduledAgentState(props) }
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    value = null
  }
  const parsed = scheduledAgentStateFileSchema.safeParse(value)
  if (!parsed.success)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: `${file} is not a valid Scheduled agent state file. Fix or delete it to reset its run history.`,
    })
  return { state: parsed.data }
}

/**
 * Changes the state under the local store lock and writes it atomically, so a
 * window and a windowless server can't both fire one schedule.
 */
export async function mutateScheduledAgentState<T>(props: {
  root: string
  mutate: (state: ScheduledAgentStateFile) => T
}): Promise<{ state: ScheduledAgentStateFile; result: T }> {
  return withLocalStoreLock({
    root: props.root,
    name: 'scheduled-agents',
    run: async () => {
      const { state } = await readScheduledAgentState({ root: props.root })
      const result = props.mutate(state)
      state.runs = state.runs.slice(-MAX_RUNS)
      const valid = scheduledAgentStateFileSchema.parse(state)
      const { file } = scheduledAgentStateFile({ root: props.root })
      await mkdir(dirname(file), { recursive: true, mode: 0o700 })
      const temporary = `${file}.${randomUUID()}.tmp`
      await writeFile(temporary, `${JSON.stringify(valid, null, 2)}\n`, { mode: 0o600 })
      await rename(temporary, file)
      return { state: valid, result }
    },
  })
}
