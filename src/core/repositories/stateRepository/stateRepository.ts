import { projectGitFeatureEvidence } from '../../activity/gitActivity/gitEvidence/gitEvidence'
import type { DevelopmentSession } from '../../../schemas/activity.schema'
import { queueActivity } from '../../activity/activityQueue/activityQueue'
import {
  associateActivitySession,
  projectFeatureActivity,
  validateProjectedActivity,
} from '../../activity/activityProjection/activityProjection'
import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { dirname, relative, sep } from 'node:path'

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

export async function readFeatureState(props: {
  featureId: string
  stateFile: string
}): Promise<{ state: FeatureState; exists: boolean }> {
  const raw = await readFile(props.stateFile, 'utf8').catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  })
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

async function writeStateFile(props: {
  stateFile: string
  state: FeatureState
}): Promise<void> {
  const directory = dirname(props.stateFile)
  await mkdir(directory, { recursive: true })
  const tempFile = `${props.stateFile}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(tempFile, `${JSON.stringify(props.state, null, 2)}\n`, 'utf8')
  await rename(tempFile, props.stateFile)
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
  const lockFile = `${dirname(props.stateFile)}/state.lock`
  const release = await acquireLock({ lockFile })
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
    const sourceKey = props.activityRoot
      ? relative(props.activityRoot, props.stateFile).split(sep).join('/')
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
