import { access, mkdir, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

import {
  featureDefinitionSchema,
  type FeatureDefinition,
} from '../../../schemas/feature.schema'
import { FeatureManagerError, ERROR_CODES } from '../../errors/FeatureManagerError'
import { oneLineDescription, provisionalTitle } from '../../../lib/featureNaming'
import { computePlanVersion } from '../../version/computePlanVersion/computePlanVersion'
import { ensureFeatureWorktree } from '../featureWorktrees/featureWorktrees'
import { readWorkspaceSettings } from '../../repositories/workspaceSettings/workspaceSettings'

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
      throw new FeatureManagerError({
        code: ERROR_CODES.invalidArguments,
        message: 'Feature ids must be lowercase kebab-case.',
        details: { featureId: requested },
      })
    }
    if (await pathExists(join(props.featuresRoot, requested))) {
      throw new FeatureManagerError({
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
  throw new FeatureManagerError({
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
    throw new FeatureManagerError({
      code: ERROR_CODES.invalidArguments,
      message: 'Keep the feature title under 160 characters.',
    })
  }
  const featuresRoot = join(resolve(props.root), 'features')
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
      throw new FeatureManagerError({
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
    `import { defineFeature } from '@feature-manager/schemas/define'\n\nexport default defineFeature(${JSON.stringify(feature, null, 2)})\n`,
    'utf8',
  )
  // A feature owns a branch and checkout from the start. Draft creation still
  // succeeds outside git or when the branch cannot be cut, so the plan is never
  // blocked on repository state.
  const settings = await readWorkspaceSettings({ root: props.root })
  if (settings.featureBranches)
    await ensureFeatureWorktree({ root: props.root, featureId }).catch(() => undefined)

  return {
    featureId,
    featureDirectory,
    path,
    planVersion: computePlanVersion({ feature }).planVersion,
    feature,
  }
}
