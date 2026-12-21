import { z } from 'zod'
import { featureIdSchema } from '../../../../schemas/ids'
import { join } from 'node:path'
import { readFile, mkdir, writeFile, rename } from 'node:fs/promises'
import { AgentCenterError, ERROR_CODES } from '../../../errors/AgentCenterError'
import { randomUUID } from 'node:crypto'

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

const localDirectory = (props: { root: string }): string =>
  join(props.root, '.agent-center')

const reviewStoreFile = (props: { root: string }): string =>
  join(localDirectory(props), 'merge-reviews.json')

const emptyStore = (): MergeReviewStore => ({
  schemaVersion: storeSchemaVersion,
  reviews: [],
})

const byNewest = (left: MergeReview, right: MergeReview): number =>
  right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id)

export async function readMergeReviewStore(props: {
  root: string
}): Promise<MergeReviewStore> {
  const file = reviewStoreFile({ root: props.root })
  const raw = await readFile(file, 'utf8').catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  })
  if (raw === null) return emptyStore()
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch (error) {
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: `Merge reviews at ${file} are not valid JSON. Fix or remove .agent-center/merge-reviews.json before retrying.`,
      details: { file, cause: (error as Error).message },
    })
  }
  const result = mergeReviewStoreSchema.safeParse(parsed)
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
  return result.data
}

export async function writeReviewStore(props: {
  root: string
  store: MergeReviewStore
}): Promise<void> {
  const directory = localDirectory({ root: props.root })
  await mkdir(directory, { recursive: true, mode: 0o700 })
  const target = reviewStoreFile({ root: props.root })
  const temporary = `${target}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(
    temporary,
    `${JSON.stringify(mergeReviewStoreSchema.parse(props.store), null, 2)}\n`,
    { mode: 0o600 },
  )
  await rename(temporary, target)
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
