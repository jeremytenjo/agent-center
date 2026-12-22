import { queueActivity } from '../../activity/activityQueue/activityQueue'
import {
  projectFeatureCreation,
  validateProjectedActivity,
} from '../../activity/activityProjection/activityProjection'
import { access, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import {
  featureDefinitionSchema,
  type FeatureDefinition,
} from '../../../schemas/feature.schema'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import {
  oneLineDescription,
  provisionalTitle,
} from '../../../utils/features/featureNaming/featureNaming'
import { computePlanVersion } from '../../version/computePlanVersion/computePlanVersion'
import { resolveFeaturesRoot } from '../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { ensureFeatureWorktree } from '../featureWorktrees/featureWorktrees'
import { formatSourceForPath } from '../../formatting/formatProjectSource'

const MAX_SLUG_LENGTH = 60

function slugify(value: string): string {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_SLUG_LENGTH)
    .replace(/-+$/g, '')
  return slug || 'feature'
}

async function pathExists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  )
}

async function allocateFeatureId(props: {
  featuresRoot: string
  title: string
  requestedId?: string
}): Promise<string> {
  const requested = props.requestedId?.trim()
  if (requested) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(requested)) {
      throw new AgentCenterError({
        code: ERROR_CODES.invalidArguments,
        message: 'Feature ids must be lowercase kebab-case.',
        details: { featureId: requested },
      })
    }
    if (await pathExists(join(props.featuresRoot, requested))) {
      throw new AgentCenterError({
        code: ERROR_CODES.conflict,
        message: `Feature "${requested}" already exists.`,
        details: { featureId: requested },
      })
    }
    return requested
  }

  const base = slugify(props.title)
  for (let attempt = 0; attempt < 100; attempt += 1) {
    const candidate = attempt === 0 ? base : `${base}-${attempt + 1}`
    if (!(await pathExists(join(props.featuresRoot, candidate)))) return candidate
  }
  throw new AgentCenterError({
    code: ERROR_CODES.conflict,
    message: `Could not allocate a free feature id for "${props.title}".`,
  })
}

/**
 * Creates a new draft feature from a short brief. The scaffold is deliberately
 * minimal and valid: it gives the planning agent a plan to edit and gives the
 * UI something to open, while validation continues to show the missing product
 * work until the agent fills it in.
 */
export async function createFeatureDraft(props: {
  root: string
  title?: string
  description?: string
  brief?: string
  id?: string
  now?: string
}): Promise<{
  featureId: string
  featureDirectory: string
  path: string
  planVersion: string
  feature: FeatureDefinition
}> {
  const title = props.title?.trim() || provisionalTitle({ brief: props.brief })
  if (title.length > 160) {
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Keep the feature title under 160 characters.',
    })
  }
  const { featuresRoot } = await resolveFeaturesRoot({ root: props.root })
  await mkdir(featuresRoot, { recursive: true })
  const featureId = await allocateFeatureId({
    featuresRoot,
    title,
    ...(props.id ? { requestedId: props.id } : {}),
  })
  const brief = props.brief?.trim()
  const description = props.description?.trim() || oneLineDescription({ title, brief })
  const now = props.now ?? new Date().toISOString()

  const feature = featureDefinitionSchema.parse({
    id: featureId,
    title,
    status: 'draft',
    description,
    discovery: {
      problem: brief || description,
      targetUsers: [],
      userNeeds: [],
      desiredOutcome: '',
      evidence: [],
      assumptions: [],
      openQuestions: [],
      constraints: [],
      nonGoals: [],
      successMetrics: [],
    },
    requirements: [],
    acceptanceCriteria: [],
    screens: [],
    flows: [],
    tasks: [],
    rubrics: [],
    evaluations: [],
    productionEvaluations: [],
    decisions: [],
    repositoryConstraints: [],
    approval: {
      requiredReviewers: [],
      notes: 'Created from the Features page. Planning is in progress.',
    },
    metadata: { owners: [], tags: [], createdAt: now, updatedAt: now },
  })

  const featureDirectory = join(featuresRoot, featureId)
  try {
    await mkdir(featureDirectory, { recursive: false })
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw new AgentCenterError({
        code: ERROR_CODES.conflict,
        message: `Feature "${featureId}" already exists.`,
        details: { featureId },
      })
    }
    throw error
  }
  const path = join(featureDirectory, 'feature.ts')
  await writeFile(
    path,
    await formatSourceForPath({
      root: props.root,
      path,
      text: `import { defineFeature } from '@agent-center/schemas/define'\n\nexport default defineFeature(${JSON.stringify(feature, null, 2)})\n`,
    }),
    'utf8',
  )
  queueActivity({
    root: props.root,
    projectBatch: () => validateProjectedActivity(projectFeatureCreation({ feature })),
  })
  // Preserve the draft if workspace creation fails and report how to recover it.
  try {
    await ensureFeatureWorktree({ root: props.root, featureId })
  } catch (error) {
    throw new AgentCenterError({
      code: ERROR_CODES.conflict,
      message: `The draft "${featureId}" was saved, but its workspace could not be created: ${error instanceof Error ? error.message : String(error)}`,
      details: { featureId },
    })
  }

  return {
    featureId,
    featureDirectory,
    path,
    planVersion: computePlanVersion({ feature }).planVersion,
    feature,
  }
}
