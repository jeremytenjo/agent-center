import { z } from 'zod'
import { featureIdSchema } from '../../../../schemas/ids'
import { dirname, join } from 'node:path'
import { mkdir, readFile, readdir, rm, writeFile, rename } from 'node:fs/promises'
import { AgentCenterError, ERROR_CODES } from '../../../errors/AgentCenterError'
import { randomUUID } from 'node:crypto'

import { resolveFeaturesRoot } from '../../../repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { notificationIdForKey } from '../../notifications/notificationId/notificationId'
import { projectStorageMoved } from '../../../storage/projectDataDirectory/projectDataDirectory'

/**
 * A merge review is the durable bridge between a verified revision set and an
 * explicitly approved local merge. The record survives restarts, keeps the
 * approval bound to the exact plan and revisions the user saw, and is the only
 * source the merge action trusts.
 */
export const storeSchemaVersion = 1

const reviewRevisionSchema = z
  .object({
    taskId: z.string().min(1).max(40),
    revision: z.string().regex(/^[0-9a-f]{40,64}$/),
  })
  .strict()

const reviewApprovalSchema = z
  .object({
    approvedBy: z.string().trim().min(1).max(120),
    approvedAt: z.string(),
    planVersion: z.string().min(1),
    revisionKey: z.string().min(1),
  })
  .strict()

export const mergeReviewStatusSchema = z.enum([
  'awaiting-approval',
  'approved',
  'merged',
  'blocked',
  'superseded',
])

export const mergeReviewSchema = z
  .object({
    id: z.string().min(1).max(80),
    featureId: featureIdSchema,
    featureTitle: z.string().min(1).max(200),
    targetBranch: z.string().min(1).max(200),
    planVersion: z.string().min(1).max(120),
    revisionKey: z.string().min(1).max(120),
    revisions: z.array(reviewRevisionSchema),
    agentId: z.string().min(1).max(64),
    notificationId: z.string().min(1).max(80),
    status: mergeReviewStatusSchema,
    summary: z.string().min(1).max(8000),
    createdAt: z.string(),
    updatedAt: z.string(),
    approval: reviewApprovalSchema.optional(),
    mergedAt: z.string().optional(),
    mergedRevision: z
      .string()
      .regex(/^[0-9a-f]{40,64}$/)
      .optional(),
    mergeOperation: z
      .object({
        previousTargetRevision: z.string().regex(/^[0-9a-f]{40,64}$/),
        strategy: z.literal('fast-forward'),
      })
      .strict()
      .optional(),
    blockedReason: z.string().max(2000).optional(),
  })
  .strict()

const mergeReviewStoreSchema = z
  .object({
    schemaVersion: z.literal(storeSchemaVersion),
    reviews: z.array(mergeReviewSchema),
  })
  .strict()

export type MergeReviewStatus = z.infer<typeof mergeReviewStatusSchema>

export type MergeReview = z.infer<typeof mergeReviewSchema>

export type MergeReviewStore = z.infer<typeof mergeReviewStoreSchema>

export type MergeReviewSyncResult = {
  created: MergeReview[]
  reviews: MergeReview[]
}

export type MergeReviewActionResult = {
  status: 'approved' | 'merged' | 'blocked'
  review: MergeReview
  reason?: string
}

export const targetBranch = 'main'

const legacyStoreFile = (props: { root: string }): string =>
  join(props.root, '.agent-center', 'merge-reviews.json')

/** One feature's committed reviews. The notification id is derived, so it is not stored. */
const featureFileSchema = z
  .object({
    schemaVersion: z.literal(storeSchemaVersion),
    reviews: z.array(mergeReviewSchema.extend({ notificationId: z.string().optional() })),
  })
  .strict()

const emptyStore = (): MergeReviewStore => ({
  schemaVersion: storeSchemaVersion,
  reviews: [],
})

const byNewest = (left: MergeReview, right: MergeReview): number =>
  right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id)

/** The merge review notification's id, the same on every machine. */
export const mergeReviewNotificationId = (props: {
  featureId: string
  planVersion: string
  revisionKey: string
}): string =>
  notificationIdForKey({
    dedupeKey: `merge-review:${props.featureId}:${props.planVersion}:${props.revisionKey}`,
  })

async function readReviewFile(file: string): Promise<MergeReview[]> {
  const raw = await readFile(file, 'utf8').catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  })
  if (raw === null) return []
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: `Merge reviews at ${file} are not valid JSON. Fix or remove it before retrying.`,
      details: { file, cause: (error as Error).message },
    })
  }
  const result = featureFileSchema.safeParse(parsed)
  if (!result.success) {
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: `Merge reviews at ${file} are invalid: ${result.error.issues
        .slice(0, 8)
        .map((issue) => `${issue.path.map(String).join('.')}: ${issue.message}`)
        .join('; ')}`,
      details: { file },
    })
  }
  // Reviews from the legacy file keep the notification id they were stored with.
  return result.data.reviews.map((review) => ({
    ...review,
    notificationId: review.notificationId ?? mergeReviewNotificationId(review),
  }))
}

const featureReviewFile = (props: { featuresRoot: string; featureId: string }): string =>
  join(props.featuresRoot, props.featureId, 'merge-reviews.json')

async function featureIds(featuresRoot: string): Promise<string[]> {
  const entries = await readdir(featuresRoot, { withFileTypes: true }).catch(() => [])
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name)
}

/**
 * Every feature's merge reviews: each feature folder keeps its own committed
 * `merge-reviews.json`. Reviews still in the legacy `.agent-center/` file are
 * included until the next write moves them.
 */
export async function readMergeReviewStore(props: {
  root: string
}): Promise<MergeReviewStore> {
  const { featuresRoot } = await resolveFeaturesRoot({ root: props.root })
  const reviews = new Map<string, MergeReview>()
  for (const review of await readReviewFile(legacyStoreFile(props)))
    reviews.set(review.id, review)
  for (const featureId of await featureIds(featuresRoot))
    for (const review of await readReviewFile(
      featureReviewFile({ featuresRoot, featureId }),
    ))
      reviews.set(review.id, review)
  return reviews.size
    ? { schemaVersion: storeSchemaVersion, reviews: [...reviews.values()] }
    : emptyStore()
}

/**
 * Writes each feature's reviews into its folder; a feature with none has no
 * file. Reviews of a feature whose folder is gone are dropped.
 */
export async function writeReviewStore(props: {
  root: string
  store: MergeReviewStore
}): Promise<void> {
  const store = mergeReviewStoreSchema.parse(props.store)
  // Until the project's storage moved, every build shares the legacy file.
  if (!projectStorageMoved({ root: props.root })) {
    const target = legacyStoreFile(props)
    const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`
    await mkdir(dirname(target), { recursive: true })
    await writeFile(temporary, `${JSON.stringify(store, null, 2)}\n`)
    await rename(temporary, target)
    return
  }
  const { featuresRoot } = await resolveFeaturesRoot({ root: props.root })
  const byFeature = new Map<string, MergeReview[]>()
  for (const review of store.reviews)
    byFeature.set(review.featureId, [...(byFeature.get(review.featureId) ?? []), review])
  for (const featureId of await featureIds(featuresRoot)) {
    const target = featureReviewFile({ featuresRoot, featureId })
    const reviews = byFeature.get(featureId) ?? []
    if (!reviews.length) {
      await rm(target, { force: true })
      continue
    }
    const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`
    const body = {
      schemaVersion: storeSchemaVersion,
      reviews: [...reviews]
        .sort(byNewest)
        .map(({ notificationId: _derived, ...review }) => review),
    }
    await writeFile(temporary, `${JSON.stringify(body, null, 2)}\n`)
    await rename(temporary, target)
  }
  await rm(legacyStoreFile(props), { force: true })
}

export async function listMergeReviews(props: {
  root: string
  featureId?: string
}): Promise<MergeReview[]> {
  const store = await readMergeReviewStore({ root: props.root })
  return store.reviews
    .filter((review) => !props.featureId || review.featureId === props.featureId)
    .sort(byNewest)
}

export function mergeReviewForAgent(props: {
  reviews: MergeReview[]
  featureId: string
  agentId: string
}): MergeReview | undefined {
  return props.reviews
    .filter(
      (review) =>
        review.featureId === props.featureId &&
        review.agentId === props.agentId &&
        review.status !== 'superseded',
    )
    .sort(byNewest)[0]
}
