import { projectDataDirectory } from '../../../../core/storage/projectDataDirectory/projectDataDirectory'
import { randomUUID } from 'node:crypto'
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import { z } from 'zod'

import { openHandoffStore } from '../utils/handoffStore'

/**
 * The handoff change signal: how changes made in the runtime supervisor (the
 * coordinator and the agents' handoff tools) reach the server's
 * `/api/events` stream. The supervisor is a separate process that the server
 * only calls, so after each coordinator cycle it writes the newest handoff
 * event sequence to this small file; the server's project file watcher sees
 * the file change and broadcasts `handoffs-changed`. The signal names the
 * changed records by id only, never their content, and the database stays
 * the only authority: a missed or merged signal just means the UI refetches.
 */
export type HandoffChangeSignal = {
  version: 1
  projectId: string
  /** The newest handoff event sequence the signal covers. */
  sequence: number
  initiativeIds: string[]
  handoffIds: string[]
  at: string
}

/** How file watchers report the signal: the project's app data folder is reported as `.agent-center/`. */
export const HANDOFF_CHANGE_SIGNAL_PATH = '.agent-center/handoffs/changes.json'

const MAX_IDS = 100

const signalSchema = z.object({
  version: z.literal(1),
  projectId: z.string().max(200),
  sequence: z.number().int().min(0),
  initiativeIds: z.array(z.string().max(80)).max(MAX_IDS),
  handoffIds: z.array(z.string().max(80)).max(MAX_IDS),
  at: z.string().max(40),
})

/** On disk the signal lives in the project's app data folder; watchers report it as HANDOFF_CHANGE_SIGNAL_PATH. */
const signalFile = (props: { root: string }): string =>
  join(projectDataDirectory({ root: props.root }), 'handoffs', 'changes.json')

export async function readHandoffChangeSignal(props: {
  root: string
}): Promise<{ signal: HandoffChangeSignal | null }> {
  try {
    const parsed = signalSchema.safeParse(
      JSON.parse(await readFile(signalFile(props), 'utf8')),
    )
    return { signal: parsed.success ? parsed.data : null }
  } catch {
    return { signal: null }
  }
}

/**
 * Writes the signal when handoff events were committed after the one it last
 * named, and returns the change; returns null when nothing changed, so an
 * idle coordinator cycle never produces an event. Events are written in the
 * same transaction as their state change, so a sequence here is always
 * persisted state.
 */
export async function publishHandoffChanges(props: {
  root: string
}): Promise<{ change: HandoffChangeSignal | null }> {
  const { store } = await openHandoffStore({ root: props.root })
  const latest = Number(
    (
      store.database
        .prepare(
          'SELECT COALESCE(MAX(sequence), 0) AS sequence FROM handoff_events WHERE project_id = ?',
        )
        .get(store.projectId) as { sequence: number }
    ).sequence,
  )
  const { signal } = await readHandoffChangeSignal({ root: props.root })
  const after = signal?.projectId === store.projectId ? signal.sequence : 0
  if (latest <= after) return { change: null }
  const rows = store.database
    .prepare(
      `SELECT DISTINCT initiative_id, handoff_id FROM handoff_events
       WHERE project_id = ? AND sequence > ? AND sequence <= ?
       ORDER BY sequence DESC LIMIT 500`,
    )
    .all(store.projectId, after, latest) as {
    initiative_id: string
    handoff_id: string | null
  }[]
  const change: HandoffChangeSignal = {
    version: 1,
    projectId: store.projectId,
    sequence: latest,
    initiativeIds: [...new Set(rows.map((row) => row.initiative_id))].slice(0, MAX_IDS),
    handoffIds: [
      ...new Set(
        rows.flatMap((row) => (row.handoff_id === null ? [] : [row.handoff_id])),
      ),
    ].slice(0, MAX_IDS),
    at: new Date().toISOString(),
  }
  const path = signalFile(props)
  await mkdir(dirname(path), { recursive: true, mode: 0o700 })
  const temp = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(temp, JSON.stringify(change), { mode: 0o600 })
    await rename(temp, path)
  } finally {
    await rm(temp, { force: true }).catch(() => undefined)
  }
  return { change }
}
