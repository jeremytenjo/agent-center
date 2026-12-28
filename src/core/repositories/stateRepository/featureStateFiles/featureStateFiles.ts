import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'

import {
  featureAttachmentsDirectory,
  projectDataDirectory,
  projectStorageMoved,
} from '../../../storage/projectDataDirectory/projectDataDirectory'
import { resolveFeaturesRoot } from '../../featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'

/**
 * Feature state fields that belong to one machine: the feature's agents, their
 * provider sessions and chat history, and agent run processes. They live in
 * the project's app data folder; everything else (approvals, tasks,
 * evaluations) is committed in `<features>/<id>/state.json`.
 */
export const LOCAL_FEATURE_STATE_KEYS = [
  'featureAgents',
  'activeFeatureAgentId',
  'featureAgentThreadId',
  'featureAgentModel',
  'featureAgentDshSessionId',
  'featureAgentMessages',
  'agentRuns',
] as const

/**
 * The project that holds a feature folder: the nearest folder with `.git`, or
 * without Git the nearest with `agent-center.config.ts`, else the folder above
 * the features folder (`<project>/<features>/<id>/state.json`).
 */
function checkoutRoot(props: { stateFile: string }): string {
  const start = dirname(props.stateFile)
  const nearest = (marker: string): string | null => {
    for (let current = start; ; current = dirname(current)) {
      if (existsSync(join(current, marker))) return current
      if (dirname(current) === current) return null
    }
  }
  return nearest('.git') ?? nearest('agent-center.config.ts') ?? dirname(dirname(start))
}

/**
 * Where a feature's state lives. With the project's storage moved
 * (`projectStorageMoved`), state is split: committed in `state.json`, agent
 * records local, locked in app data. Before that, every build reads and writes
 * the whole state in the legacy `.agent-center/state.json` beside the feature
 * file under its old lock, so builds that do not know the split agree.
 */
export function featureLocalStatePaths(props: { stateFile: string; featureId: string }): {
  split: boolean
  localFile: string
  lockFile: string
  legacyFile: string
} {
  const root = checkoutRoot(props)
  const legacyDirectory = join(dirname(props.stateFile), '.agent-center')
  const directory = join(projectDataDirectory({ root }), 'features', props.featureId)
  const split = projectStorageMoved({ root })
  return {
    split,
    localFile: join(directory, 'agents.json'),
    lockFile: split ? join(directory, 'state.lock') : join(legacyDirectory, 'state.lock'),
    legacyFile: join(legacyDirectory, 'state.json'),
  }
}

/** A feature agent's chat attachments: in app data, or beside the feature until its project's storage moved. */
export async function featureAttachmentsLocation(props: {
  root: string
  featureId: string
}): Promise<string> {
  if (projectStorageMoved(props)) return featureAttachmentsDirectory(props)
  const { featuresRoot } = await resolveFeaturesRoot({ root: props.root })
  return join(featuresRoot, props.featureId, '.agent-center', 'attachments')
}

/** Splits a state object into its committed part and its machine-local part. */
export function splitFeatureState<T extends Record<string, unknown>>(
  state: T,
): { committed: Record<string, unknown>; local: Record<string, unknown> } {
  const committed: Record<string, unknown> = { ...state }
  const local: Record<string, unknown> = {}
  for (const key of LOCAL_FEATURE_STATE_KEYS) {
    if (committed[key] !== undefined) local[key] = committed[key]
    delete committed[key]
  }
  return { committed, local }
}

/** A feature's committed records Agent Center writes itself, which no task owns. */
export function isFeatureRecordPath(props: {
  path: string
  featuresPath?: string | null
}): boolean {
  if (props.featuresPath === undefined || props.featuresPath === null) return false
  const prefix = props.featuresPath ? `${props.featuresPath.replace(/\/+$/, '')}/` : ''
  if (!props.path.startsWith(prefix)) return false
  return /^[^/]+\/(state|merge-reviews)\.json$/.test(props.path.slice(prefix.length))
}
