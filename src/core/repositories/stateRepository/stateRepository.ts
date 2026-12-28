import { projectGitFeatureEvidence } from '../../activity/gitActivity/gitEvidence/gitEvidence'
import type { DevelopmentSession } from '../../../schemas/activity.schema'
import { queueActivity } from '../../activity/activityQueue/activityQueue'
import {
  associateActivitySession,
  projectFeatureActivity,
  validateProjectedActivity,
} from '../../activity/activityProjection/activityProjection'
import { randomUUID } from 'node:crypto'
import {
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  rmdir,
  stat,
  unlink,
  writeFile,
} from 'node:fs/promises'
import { dirname, join, relative, sep } from 'node:path'

import { resolveFeaturesRoot } from '../featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { featureAttachmentsDirectory } from '../../storage/projectDataDirectory/projectDataDirectory'
import { mergeMove } from '../../storage/migrateProjectData/migrateProjectData'
import {
  featureLocalStatePaths,
  splitFeatureState,
} from './featureStateFiles/featureStateFiles'

import {
  featureStateSchema,
  type FeatureState,
  type FeatureStateInput,
  type FeatureAgentMessage,
} from '../../../schemas/state.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'

const LOCK_TIMEOUT_MS = 30_000
const LOCK_RETRY_MS = 25
const LOCK_ATTEMPTS = 400

function nowIso(): string {
  return new Date().toISOString()
}

export function createEmptyFeatureState(props: { featureId: string }): FeatureState {
  return featureStateSchema.parse({
    schemaVersion: 1,
    featureId: props.featureId,
    revision: 0,
    plan: { approvedPlanVersion: null, approvals: [] },
    rubrics: { approvals: [] },
    decisions: { approvals: [] },
    tasks: {},
    evaluationRuns: [],
    productionRuns: [],
    regressionCases: [],
    updatedAt: nowIso(),
  } satisfies FeatureStateInput)
}

const readText = (file: string): Promise<string | null> =>
  readFile(file, 'utf8').catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  })

/**
 * Reads a feature's state: the committed `state.json` (or the legacy
 * `.agent-center/state.json` beside it until the first write moves it) merged
 * with the machine-local agent fields from the project's app data folder.
 */
export async function readFeatureState(props: {
  featureId: string
  stateFile: string
}): Promise<{ state: FeatureState; exists: boolean }> {
  const paths = featureLocalStatePaths(props)
  // Until the project's storage moved, the legacy file is the one every build writes.
  const raw = paths.split
    ? ((await readText(props.stateFile)) ?? (await readText(paths.legacyFile)))
    : ((await readText(paths.legacyFile)) ?? (await readText(props.stateFile)))
  if (raw === null) {
    return {
      state: createEmptyFeatureState({ featureId: props.featureId }),
      exists: false,
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: `Feature state at ${props.stateFile} is not valid JSON: ${(error as Error).message}`,
      details: { stateFile: props.stateFile },
    })
  }

  const localRaw = paths.split ? await readText(paths.localFile) : null
  if (localRaw !== null && parsed && typeof parsed === 'object') {
    try {
      const local = splitFeatureState(
        JSON.parse(localRaw) as Record<string, unknown>,
      ).local
      parsed = {
        ...splitFeatureState(parsed as Record<string, unknown>).committed,
        ...local,
      }
    } catch {
      // Unreadable local agent records leave the committed state usable.
    }
  }

  const result = featureStateSchema.safeParse(parsed)
  if (!result.success) {
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: `Feature state at ${props.stateFile} failed schema validation: ${result.error.issues
        .slice(0, 8)
        .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
        .join('; ')}`,
      details: { stateFile: props.stateFile },
    })
  }
  if (result.data.featureId !== props.featureId) {
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: `Feature state belongs to "${result.data.featureId}", not "${props.featureId}".`,
      details: { stateFile: props.stateFile },
    })
  }

  return { state: result.data, exists: true }
}

const writeJson = async (file: string, value: unknown): Promise<void> => {
  await mkdir(dirname(file), { recursive: true })
  const tempFile = `${file}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(tempFile, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  await rename(tempFile, file)
}

/**
 * Writes the committed part to `state.json` and the agent fields to the local
 * file, or, until the project's storage moved, the whole state to the legacy file.
 */
async function writeStateFile(props: {
  stateFile: string
  state: FeatureState
}): Promise<void> {
  const paths = featureLocalStatePaths({
    stateFile: props.stateFile,
    featureId: props.state.featureId,
  })
  if (!paths.split) {
    await writeJson(paths.legacyFile, props.state)
    return
  }
  const { committed, local } = splitFeatureState(props.state)
  await writeJson(props.stateFile, committed)
  if (Object.keys(local).length) await writeJson(paths.localFile, local)
  else await rm(paths.localFile, { force: true })
  await rm(paths.legacyFile, { force: true })
  await rm(join(dirname(paths.legacyFile), 'state.lock'), { force: true })
  await rmdir(dirname(paths.legacyFile)).catch(() => undefined)
}

async function delay(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

async function acquireLock(props: { lockFile: string }): Promise<() => Promise<void>> {
  await mkdir(dirname(props.lockFile), { recursive: true })
  for (let attempt = 0; attempt < LOCK_ATTEMPTS; attempt += 1) {
    try {
      const handle = await open(props.lockFile, 'wx')
      await handle.writeFile(
        JSON.stringify({ pid: process.pid, createdAt: nowIso() }),
        'utf8',
      )
      await handle.close()
      return async () => {
        await unlink(props.lockFile).catch(() => undefined)
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
      const info = await stat(props.lockFile).catch(() => null)
      if (info && Date.now() - info.mtimeMs > LOCK_TIMEOUT_MS) {
        await unlink(props.lockFile).catch(() => undefined)
        continue
      }
      await delay(LOCK_RETRY_MS)
    }
  }
  throw new AgentCenterError({
    code: ERROR_CODES.conflict,
    message: 'Timed out waiting for the feature state lock.',
    details: { lockFile: props.lockFile },
  })
}

export async function mutateFeatureState<TResult>(props: {
  activityRoot?: string
  activitySession?: DevelopmentSession
  activityMessages?: { agentId: string; messages: FeatureAgentMessage[] }
  featureId: string
  stateFile: string
  expectedRevision?: number
  mutate: (
    state: FeatureState,
  ) =>
    | Promise<{ state: FeatureState; result: TResult }>
    | { state: FeatureState; result: TResult }
}): Promise<{ state: FeatureState; result: TResult }> {
  const paths = featureLocalStatePaths(props)
  const release = await acquireLock({ lockFile: paths.lockFile })
  try {
    const current = await readFeatureState({
      featureId: props.featureId,
      stateFile: props.stateFile,
    })
    if (
      props.expectedRevision !== undefined &&
      current.state.revision !== props.expectedRevision
    ) {
      throw new AgentCenterError({
        code: ERROR_CODES.staleVersion,
        message: `Feature state changed: expected revision ${props.expectedRevision}, found ${current.state.revision}.`,
        details: {
          expectedRevision: props.expectedRevision,
          actualRevision: current.state.revision,
        },
      })
    }

    const mutated = await props.mutate(current.state)
    const next = featureStateSchema.parse({
      ...mutated.state,
      revision: current.state.revision + 1,
      updatedAt: nowIso(),
    })
    // Recorded activity keeps the key of the file feature state was first kept in.
    const sourceKey = props.activityRoot
      ? relative(props.activityRoot, paths.legacyFile).split(sep).join('/')
      : undefined
    if (props.activityRoot && sourceKey) {
      const before = projectFeatureActivity({
        state: current.state,
        previous: next,
        sourceKey,
      })
      const remaining = new Set(
        next.featureAgents?.map((agent) => agent.id) ?? ['agent-1'],
      )
      const messages = before.messages?.filter((message) =>
        remaining.has(message.conversationId),
      )
      if (messages?.length)
        await queueActivity({
          root: props.activityRoot,
          projectBatch: () => ({
            origin: 'historical',
            messages,
            events: before.events.filter(
              (event) =>
                (event.type === 'agent_response' || event.type === 'user_message') &&
                Boolean(event.conversationId && remaining.has(event.conversationId)),
            ),
          }),
        }).captured
    }
    await writeStateFile({ stateFile: props.stateFile, state: next })
    if (props.activityRoot)
      await queueActivity({
        root: props.activityRoot,
        projectBatch: () => {
          const projection = validateProjectedActivity(
            projectFeatureActivity({
              state: next,
              previous: current.state,
              extraMessages: props.activityMessages,
              sourceKey,
            }),
          )
          const gitEvidence = sourceKey
            ? projectGitFeatureEvidence({ state: next, sourceKey }).evidence
            : []
          const existing = new Set(
            sourceKey
              ? projectGitFeatureEvidence({
                  state: current.state,
                  sourceKey,
                }).evidence.map((entry) => JSON.stringify(entry))
              : [],
          )
          return {
            ...associateActivitySession({
              ...projection,
              session: props.activitySession,
            }),
            gitEvidence: gitEvidence.filter(
              (entry) => !existing.has(JSON.stringify(entry)),
            ),
          }
        },
      }).captured
    return { state: next, result: mutated.result }
  } finally {
    await release()
  }
}

/**
 * Moves every feature's legacy `.agent-center/state.json` to the committed
 * `state.json` beside its feature file (agent fields to the local file) and its
 * chat attachments to the project's app data folder.
 */
export async function migrateLegacyFeatureStates(props: {
  root: string
}): Promise<{ migrated: string[] }> {
  const { featuresRoot } = await resolveFeaturesRoot({ root: props.root })
  const entries = await readdir(featuresRoot, { withFileTypes: true }).catch(() => [])
  const migrated: string[] = []
  for (const entry of entries.filter((item) => item.isDirectory())) {
    const legacy = join(featuresRoot, entry.name, '.agent-center')
    const info = await stat(legacy).catch(() => null)
    if (!info?.isDirectory()) continue
    const stateFile = join(featuresRoot, entry.name, 'state.json')
    const { lockFile } = featureLocalStatePaths({ stateFile, featureId: entry.name })
    const release = await acquireLock({ lockFile })
    try {
      const { state, exists } = await readFeatureState({
        featureId: entry.name,
        stateFile,
      })
      if (exists) await writeStateFile({ stateFile, state })
    } finally {
      await release()
    }
    const attachments = featureAttachmentsDirectory({
      root: props.root,
      featureId: entry.name,
    })
    await mkdir(dirname(attachments), { recursive: true, mode: 0o700 })
    await mergeMove({ source: join(legacy, 'attachments'), target: attachments })
    await rm(join(legacy, 'state.lock'), { force: true })
    await rmdir(legacy).catch(() => undefined)
    migrated.push(entry.name)
  }
  return { migrated }
}
