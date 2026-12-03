import { queueActivity } from '../../activity/activityQueue/activityQueue'
import { projectGitMergeEvidence } from '../../activity/gitActivity/gitEvidence/gitEvidence'
import { createHash, randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { z } from 'zod'

import type { FeatureDefinition } from '../../../schemas/feature.schema'
import { archiveFeature } from '../../features/archiveFeature/archiveFeature'
import type { FeatureState } from '../../../schemas/state.schema'
import { featureIdSchema } from '../../../schemas/ids'
import { AgentCenterError, ERROR_CODES } from '../../errors/AgentCenterError'
import { discoverFeatures } from '../../features/discoverFeatures/discoverFeatures'
import { loadFeatureBundle } from '../../features/loadFeatureBundle/loadFeatureBundle'
import { inspectMergeGate } from '../../features/mergeGate/mergeGate'
import {
  appendFeatureAgentMessages,
  createFeatureAgent,
  readFeatureAgents,
  setActiveFeatureAgent,
} from '../featureAgents/featureAgents'
import {
  notificationIdForKey,
  setNotificationsArchived,
  upsertNotifications,
  withLocalStoreLock,
} from '../notifications/notifications'

/**
 * A merge review is the durable bridge between a verified revision set and an
 * explicitly approved local merge. The record survives restarts, keeps the
 * approval bound to the exact plan and revisions the user saw, and is the only
 * source the merge action trusts.
 */
const storeSchemaVersion = 1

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

const targetBranch = 'main'
const reviewStoreName = 'merge-reviews'
const reviewLockName = 'merge-reviews'

const localDirectory = (props: { root: string }): string =>
  join(props.root, '.agent-center')
const reviewStoreFile = (props: { root: string }): string =>
  join(localDirectory(props), 'merge-reviews.json')

const nowIso = (): string => new Date().toISOString()

const emptyStore = (): MergeReviewStore => ({
  schemaVersion: storeSchemaVersion,
  reviews: [],
})

const byNewest = (left: MergeReview, right: MergeReview): number =>
  right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id)

type GitResult = { ok: boolean; stdout: string; stderr: string; status: number | null }

function git(props: { root: string; args: string[] }): GitResult {
  const result = spawnSync('git', ['-C', props.root, ...props.args], {
    encoding: 'utf8',
    maxBuffer: 1024 * 1024,
    env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' },
  })
  return {
    ok: !result.error && result.status === 0,
    stdout: (result.stdout ?? '').trim(),
    stderr: (result.stderr ?? '').trim(),
    status: result.status,
  }
}

const revisionKeyFor = (props: {
  revisions: { taskId: string; revision: string }[]
}): string => {
  const value = props.revisions
    .map((revision) => `${revision.taskId}:${revision.revision}`)
    .sort()
    .join('\n')
  return createHash('sha1').update(value).digest('hex').slice(0, 16)
}

export const mergeReviewMarker = (props: {
  planVersion: string
  revisionKey: string
}): string => `[merge-review:${props.planVersion}:${props.revisionKey}]`

const reviewIdFor = (props: {
  featureId: string
  planVersion: string
  revisionKey: string
}): string =>
  `review-${createHash('sha1').update(`${props.featureId}:${props.planVersion}:${props.revisionKey}`).digest('hex').slice(0, 16)}`

const notificationKeyFor = (props: {
  featureId: string
  planVersion: string
  revisionKey: string
}): string => `merge-review:${props.featureId}:${props.planVersion}:${props.revisionKey}`

const verifiedRevisionsFor = (props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
}):
  | { revisions: { taskId: string; revision: string }[]; revisionKey: string }
  | undefined => {
  if (props.feature.tasks.length === 0) return undefined
  const revisions = props.feature.tasks.map((task) => {
    const current = props.state.tasks[task.id]
    if (
      !current ||
      current.status !== 'verified' ||
      current.planVersion !== props.planVersion
    )
      return undefined
    if (!current.verifiedRevision || !/^[0-9a-f]{40,64}$/.test(current.verifiedRevision))
      return undefined
    return { taskId: task.id, revision: current.verifiedRevision }
  })
  if (revisions.some((revision) => revision === undefined)) return undefined
  const complete = revisions as { taskId: string; revision: string }[]
  return { revisions: complete, revisionKey: revisionKeyFor({ revisions: complete }) }
}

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

async function writeReviewStore(props: {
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

async function captureReviewGitEvidence(props: { root: string; review: MergeReview }) {
  await queueActivity({
    root: props.root,
    projectBatch: () => ({
      events: [],
      gitEvidence: projectGitMergeEvidence({ reviews: [props.review] }).evidence,
    }),
  }).captured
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

const summaryFor = (props: {
  feature: FeatureDefinition
  state: FeatureState
  planVersion: string
  revisions: { taskId: string; revision: string }[]
  gateReason: string
}): string => {
  const lines = props.revisions.map((revision) => {
    const task = props.feature.tasks.find((candidate) => candidate.id === revision.taskId)
    const taskState = props.state.tasks[revision.taskId]
    const note = taskState?.completionNote?.replace(/\s+/g, ' ').trim()
    const verifiedBy = taskState?.verifiedBy?.trim()
    const detail = [
      `- ${revision.taskId} ${task?.title ?? ''}`.trim(),
      `  revision ${revision.revision}`,
      verifiedBy ? `  verified by ${verifiedBy}` : '',
      note ? `  note: ${note.slice(0, 400)}` : '',
    ].filter(Boolean)
    return detail.join('\n')
  })
  return [
    `Verified work in ${props.feature.title} is ready to merge into local main.`,
    '',
    `Plan: ${props.planVersion}`,
    `Verified revisions:\n${lines.join('\n')}`,
    '',
    props.gateReason,
    '',
    'No merge has happened yet. Approve this merge to update local main. The approval is bound to these exact revisions, and the merge rechecks the plan, revisions, and repository state immediately before it changes anything.',
  ].join('\n')
}

const supersedeOthers = (props: {
  reviews: MergeReview[]
  featureId: string
  keepId: string
  now: string
}): { reviews: MergeReview[]; superseded: MergeReview[] } => {
  const superseded: MergeReview[] = []
  const reviews = props.reviews.map((review) => {
    if (review.featureId !== props.featureId || review.id === props.keepId) return review
    if (!['awaiting-approval', 'approved', 'blocked'].includes(review.status))
      return review
    const next: MergeReview = { ...review, status: 'superseded', updatedAt: props.now }
    superseded.push(next)
    return next
  })
  return { reviews, superseded }
}

const archiveReviewNotifications = async (props: {
  root: string
  reviews: MergeReview[]
}): Promise<void> => {
  await Promise.all(
    props.reviews.map((review) =>
      setNotificationsArchived({
        root: props.root,
        scope: { kind: 'feature', featureId: review.featureId },
        ids: [review.notificationId],
        archived: true,
      }),
    ),
  )
}

const ensureReviewAgent = async (props: {
  root: string
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
  marker: string
  summary: string
}): Promise<string> => {
  const existingAgents = readFeatureAgents({ state: props.bundle.state })
  const existing = existingAgents.agents.find(
    (agent) => !agent.archivedAt && agent.goal?.includes(props.marker),
  )
  if (existing) return existing.id
  const name = `Merge review · ${props.bundle.feature.title}`.slice(0, 80)
  const goal = `${props.marker} Review the verified revisions of ${props.bundle.feature.title} and report the merge outcome.`
  const created = await createFeatureAgent({
    root: props.root,
    featureId: props.bundle.feature.id,
    input: { name, goal },
  })
  const agent =
    created.agents.find((candidate) => candidate.goal?.includes(props.marker)) ??
    created.agents.at(-1)
  if (!agent)
    throw new AgentCenterError({
      code: ERROR_CODES.internal,
      message: 'The merge review agent could not be created.',
    })
  // Creating a review agent must not steal the conversation the user was in.
  if (existingAgents.activeAgentId && existingAgents.activeAgentId !== agent.id) {
    await setActiveFeatureAgent({
      root: props.root,
      featureId: props.bundle.feature.id,
      agentId: existingAgents.activeAgentId,
    }).catch(() => undefined)
  }
  await appendFeatureAgentMessages({
    root: props.root,
    featureId: props.bundle.feature.id,
    agentId: agent.id,
    messages: [{ role: 'agent', text: props.summary }],
  }).catch(() => undefined)
  return agent.id
}

type FeatureReviewContext = {
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
  revisions: { taskId: string; revision: string }[]
  revisionKey: string
  gate: ReturnType<typeof inspectMergeGate>
}

const reviewContext = async (props: {
  root: string
  featureId: string
}): Promise<
  | FeatureReviewContext
  | {
      bundle: FeatureReviewContext['bundle']
      gate: ReturnType<typeof inspectMergeGate>
      revisions?: undefined
      revisionKey?: undefined
    }
> => {
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  const gate = inspectMergeGate({
    root: props.root,
    feature: bundle.feature,
    state: bundle.state,
    planVersion: bundle.planVersion,
  })
  const current = verifiedRevisionsFor({
    feature: bundle.feature,
    state: bundle.state,
    planVersion: bundle.planVersion,
  })
  return current ? { bundle, gate, ...current } : { bundle, gate }
}

/**
 * Detect a fully verified, current-plan feature whose revisions are not on
 * local main yet. Repeated calls (refreshes, concurrent clients, restarts)
 * converge on one review record, one review agent, and one notification per
 * verified plan and revision set; a newer verified state supersedes the old
 * review instead of silently reusing it.
 */
export async function syncMergeReviews(props: {
  root: string
}): Promise<MergeReviewSyncResult> {
  const discovered = await discoverFeatures({ root: props.root })
  const boundFeatureId = process.env.AC_FEATURE_ID?.trim()
  const features = boundFeatureId
    ? discovered.features.filter((feature) => feature.id === boundFeatureId)
    : discovered.features
  const created = (
    await Promise.all(
      features.map(async (feature) => {
        try {
          return await syncFeatureReview({ root: props.root, featureId: feature.id })
        } catch {
          // An unreadable feature keeps its existing reviews but does not stop the
          // other features from syncing; the feature views surface the diagnostic.
          return []
        }
      }),
    )
  ).flat()
  return { created, reviews: await listMergeReviews({ root: props.root }) }
}

const syncFeatureReview = async (props: {
  root: string
  featureId: string
}): Promise<MergeReview[]> => {
  const context = await reviewContext({ root: props.root, featureId: props.featureId })
  return withLocalStoreLock({
    root: props.root,
    name: reviewLockName,
    run: async () => {
      const store = await readMergeReviewStore({ root: props.root })
      const now = nowIso()
      if (!context.revisionKey) {
        // The feature is no longer fully verified for the current plan. Retire
        // open reviews so the inbox never points at stale merge approval.
        if (context.gate.status !== 'merged') {
          const { reviews, superseded } = supersedeOthers({
            reviews: store.reviews,
            featureId: props.featureId,
            keepId: '',
            now,
          })
          if (superseded.length > 0) {
            await writeReviewStore({
              root: props.root,
              store: { schemaVersion: storeSchemaVersion, reviews },
            })
            await archiveReviewNotifications({ root: props.root, reviews: superseded })
          }
        }
        return []
      }
      const revisionKey = context.revisionKey
      const planVersion = context.bundle.planVersion
      const notificationKey = notificationKeyFor({
        featureId: props.featureId,
        planVersion,
        revisionKey,
      })
      const notificationId = notificationIdForKey({ dedupeKey: notificationKey })
      const existing = store.reviews.find(
        (review) =>
          review.featureId === props.featureId &&
          review.planVersion === planVersion &&
          review.revisionKey === revisionKey,
      )
      if (context.gate.status === 'merged') {
        const open = store.reviews.filter(
          (review) =>
            review.featureId === props.featureId &&
            review.status !== 'superseded' &&
            review.status !== 'merged',
        )
        if (existing && !existing.mergedAt) {
          const merged: MergeReview = {
            ...existing,
            status: 'merged',
            mergedAt: now,
            updatedAt: now,
            blockedReason: undefined,
          }
          const reviews = store.reviews.map((review) =>
            review.id === merged.id ? merged : review,
          )
          await writeReviewStore({
            root: props.root,
            store: { schemaVersion: storeSchemaVersion, reviews },
          })
          await archiveReviewNotifications({ root: props.root, reviews: [merged] })
          return [merged]
        }
        if (open.length > 0) {
          let reviews = store.reviews
          open.forEach((review) => {
            const merged: MergeReview = {
              ...review,
              status: 'merged',
              mergedAt: now,
              updatedAt: now,
              blockedReason: undefined,
            }
            reviews = reviews.map((candidate) =>
              candidate.id === merged.id ? merged : candidate,
            )
          })
          await writeReviewStore({
            root: props.root,
            store: { schemaVersion: storeSchemaVersion, reviews },
          })
          await archiveReviewNotifications({
            root: props.root,
            reviews: open.map((review) => ({ ...review, status: 'merged' as const })),
          })
        }
        return []
      }
      if (existing) {
        if (existing.status === 'superseded') return []
        if (context.gate.status === 'unknown' && existing.status !== 'blocked') {
          const blocked: MergeReview = {
            ...existing,
            status: 'blocked',
            blockedReason: context.gate.reason,
            updatedAt: now,
          }
          const reviews = store.reviews.map((review) =>
            review.id === blocked.id ? blocked : review,
          )
          await writeReviewStore({
            root: props.root,
            store: { schemaVersion: storeSchemaVersion, reviews },
          })
          return []
        }
        if (context.gate.status === 'unmerged' && existing.status === 'blocked') {
          // The condition that blocked the review (for example a dirty file) is
          // gone; restore the current approval state instead of leaving a stale
          // blocked label in the inbox and review panel.
          const healed: MergeReview = {
            ...existing,
            status: existing.approval ? 'approved' : 'awaiting-approval',
            blockedReason: undefined,
            updatedAt: now,
          }
          const reviews = store.reviews.map((review) =>
            review.id === healed.id ? healed : review,
          )
          await writeReviewStore({
            root: props.root,
            store: { schemaVersion: storeSchemaVersion, reviews },
          })
          return []
        }
        await upsertNotifications({
          root: props.root,
          notifications: [
            {
              id: existing.notificationId,
              kind: 'merge-review',
              featureId: props.featureId,
              agentId: existing.agentId,
              title: `${context.bundle.feature.title} is ready to merge`,
              body: 'Its verified work is waiting for your approval. Approve the merge to put it on main.',
              dedupeKey: notificationKey,
              reviewId: existing.id,
            },
          ],
        })
        return []
      }
      const summary = summaryFor({
        feature: context.bundle.feature,
        state: context.bundle.state,
        planVersion,
        revisions: context.revisions,
        gateReason: context.gate.reason,
      })
      const marker = mergeReviewMarker({ planVersion, revisionKey })
      const agentId = await ensureReviewAgent({
        root: props.root,
        bundle: context.bundle,
        marker,
        summary,
      })
      const review: MergeReview = {
        id: reviewIdFor({ featureId: props.featureId, planVersion, revisionKey }),
        featureId: props.featureId,
        featureTitle: context.bundle.feature.title,
        targetBranch,
        planVersion,
        revisionKey,
        revisions: context.revisions,
        agentId,
        notificationId,
        status: context.gate.status === 'unmerged' ? 'awaiting-approval' : 'blocked',
        summary,
        createdAt: now,
        updatedAt: now,
        ...(context.gate.status === 'unmerged'
          ? {}
          : { blockedReason: context.gate.reason }),
      }
      const { reviews, superseded } = supersedeOthers({
        reviews: store.reviews,
        featureId: props.featureId,
        keepId: review.id,
        now,
      })
      await writeReviewStore({
        root: props.root,
        store: { schemaVersion: storeSchemaVersion, reviews: [...reviews, review] },
      })
      await archiveReviewNotifications({ root: props.root, reviews: superseded })
      await upsertNotifications({
        root: props.root,
        notifications: [
          {
            id: notificationId,
            kind: 'merge-review',
            featureId: props.featureId,
            agentId,
            title: `${context.bundle.feature.title} is ready to merge`,
            body:
              review.status === 'awaiting-approval'
                ? 'Its verified work is waiting for your approval. Approve the merge to put it on main.'
                : `Its verified work could not be prepared for merge. ${review.blockedReason ?? context.gate.reason}`,
            dedupeKey: notificationKey,
            reviewId: review.id,
          },
        ],
      })
      return [review]
    },
  })
}

const findReview = (props: {
  reviews: MergeReview[]
  featureId: string
  reviewId: string
}): MergeReview => {
  const review = props.reviews.find(
    (candidate) =>
      candidate.id === props.reviewId && candidate.featureId === props.featureId,
  )
  if (!review) {
    throw new AgentCenterError({
      code: ERROR_CODES.selectionNotFound,
      message: 'This merge review no longer exists.',
      details: { featureId: props.featureId, reviewId: props.reviewId },
    })
  }
  return review
}

const blockedUnlocked = async (props: {
  root: string
  review: MergeReview
  reason: string
  clearApproval?: boolean
}): Promise<MergeReviewActionResult> => {
  const store = await readMergeReviewStore({ root: props.root })
  const current =
    store.reviews.find((candidate) => candidate.id === props.review.id) ?? props.review
  const { approval: _approval, ...withoutApproval } = current
  const next: MergeReview = {
    ...(props.clearApproval ? withoutApproval : current),
    status: 'blocked',
    blockedReason: props.reason,
    updatedAt: nowIso(),
  }
  const reviews = store.reviews.map((review) => (review.id === next.id ? next : review))
  await writeReviewStore({
    root: props.root,
    store: { schemaVersion: storeSchemaVersion, reviews },
  })
  return { status: 'blocked', review: next, reason: props.reason }
}

const markedMergedUnlocked = async (props: {
  root: string
  review: MergeReview
  revision: string
  operation?: MergeReview['mergeOperation']
}): Promise<MergeReviewActionResult> => {
  const store = await readMergeReviewStore({ root: props.root })
  const current =
    store.reviews.find((candidate) => candidate.id === props.review.id) ?? props.review
  const now = nowIso()
  const next: MergeReview = {
    ...current,
    status: 'merged',
    mergedAt: now,
    mergedRevision: props.revision,
    mergeOperation: props.operation,
    blockedReason: undefined,
    updatedAt: now,
  }
  const reviews = store.reviews.map((review) => (review.id === next.id ? next : review))
  await writeReviewStore({
    root: props.root,
    store: { schemaVersion: storeSchemaVersion, reviews },
  })
  await captureReviewGitEvidence({ root: props.root, review: next })
  await archiveReviewNotifications({ root: props.root, reviews: [next] })
  await appendFeatureAgentMessages({
    root: props.root,
    featureId: next.featureId,
    agentId: next.agentId,
    messages: [
      {
        role: 'agent',
        text: `Merged the approved verified revisions into local main at ${props.revision}.`,
      },
    ],
  }).catch(() => undefined)
  return { status: 'merged', review: next }
}

const latestRevision = (props: { review: MergeReview }): string =>
  props.review.revisions
    .map((revision) => revision.revision)
    .sort()
    .at(-1) ?? props.review.revisionKey

/**
 * Record explicit approval for the exact plan and revisions the user is
 * looking at. Nothing is merged here; every precondition is rechecked first so
 * a stale UI cannot approve a revision set that has since changed.
 */
export async function approveMergeReview(props: {
  root: string
  featureId: string
  reviewId: string
  approvedBy: string
  expectedPlanVersion?: string
  expectedRevisionKey?: string
}): Promise<MergeReviewActionResult> {
  const approvedBy = props.approvedBy.trim()
  if (!approvedBy)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Identify who is approving the merge.',
    })
  return withLocalStoreLock({
    root: props.root,
    name: reviewLockName,
    run: async () => {
      const store = await readMergeReviewStore({ root: props.root })
      const review = findReview({
        reviews: store.reviews,
        featureId: props.featureId,
        reviewId: props.reviewId,
      })
      if (review.status === 'merged') return { status: 'merged', review }
      if (review.status === 'superseded')
        return blockedUnlocked({
          root: props.root,
          review,
          reason: 'This review was superseded by a newer verified state.',
        })
      const context = await reviewContext({
        root: props.root,
        featureId: props.featureId,
      })
      if (
        props.expectedPlanVersion &&
        props.expectedPlanVersion !== context.bundle.planVersion
      ) {
        return blockedUnlocked({
          root: props.root,
          review,
          reason:
            'The plan changed since this review was opened. Open the current review before approving.',
        })
      }
      if (props.expectedRevisionKey && props.expectedRevisionKey !== review.revisionKey) {
        return blockedUnlocked({
          root: props.root,
          review,
          reason: 'The verified revisions changed since this review was opened.',
        })
      }
      if (!context.revisionKey)
        return blockedUnlocked({
          root: props.root,
          review,
          reason: 'The feature is no longer fully verified for the current plan.',
        })
      if (
        context.revisionKey !== review.revisionKey ||
        context.bundle.planVersion !== review.planVersion
      ) {
        return blockedUnlocked({
          root: props.root,
          review,
          reason:
            'The verified revisions changed since this review was opened. Approve the current review instead.',
          clearApproval: true,
        })
      }
      if (context.gate.status === 'merged')
        return markedMergedUnlocked({
          root: props.root,
          review,
          revision: latestRevision({ review }),
        })
      if (context.gate.status !== 'unmerged')
        return blockedUnlocked({ root: props.root, review, reason: context.gate.reason })
      const now = nowIso()
      const approved: MergeReview = {
        ...review,
        status: 'approved',
        blockedReason: undefined,
        approval: {
          approvedBy,
          approvedAt: now,
          planVersion: review.planVersion,
          revisionKey: review.revisionKey,
        },
        updatedAt: now,
      }
      const reviews = store.reviews.map((candidate) =>
        candidate.id === approved.id ? approved : candidate,
      )
      await writeReviewStore({
        root: props.root,
        store: { schemaVersion: storeSchemaVersion, reviews },
      })
      await captureReviewGitEvidence({ root: props.root, review: approved })
      await appendFeatureAgentMessages({
        root: props.root,
        featureId: review.featureId,
        agentId: review.agentId,
        messages: [
          {
            role: 'agent',
            text: `Merge approved by ${approvedBy} for plan ${review.planVersion}. The verified revisions are still current; perform the local merge from the review panel to update local main.`,
          },
        ],
      }).catch(() => undefined)
      return { status: 'approved', review: approved }
    },
  })
}

const mergeTipFor = (props: {
  root: string
  revisions: string[]
}): string | undefined => {
  const revisions = [...new Set(props.revisions)]
  if (revisions.length === 0) return undefined
  if (revisions.length === 1) return revisions[0]
  const tips = revisions.filter((candidate) =>
    revisions.every(
      (other) =>
        other === candidate ||
        git({ root: props.root, args: ['merge-base', '--is-ancestor', other, candidate] })
          .ok,
    ),
  )
  return tips.length === 1 ? tips[0] : undefined
}

/**
 * Perform the approved local merge. This never fetches, pushes, rebases, or
 * auto-resolves a conflict: it fast-forwards local main only when the exact
 * approved revisions are still current and clean, and reports anything else as
 * blocked with the repository untouched.
 */
export async function mergeApprovedReview(props: {
  root: string
  featureId: string
  reviewId: string
  approvedBy: string
  expectedPlanVersion?: string
  expectedRevisionKey?: string
}): Promise<MergeReviewActionResult> {
  const approvedBy = props.approvedBy.trim()
  if (!approvedBy)
    throw new AgentCenterError({
      code: ERROR_CODES.invalidArguments,
      message: 'Identify who is approving the merge.',
    })
  return withLocalStoreLock({
    root: props.root,
    name: reviewLockName,
    run: async () => {
      const store = await readMergeReviewStore({ root: props.root })
      const review = findReview({
        reviews: store.reviews,
        featureId: props.featureId,
        reviewId: props.reviewId,
      })
      if (review.status === 'merged') return { status: 'merged', review }
      if (review.status === 'superseded')
        return blockedUnlocked({
          root: props.root,
          review,
          reason: 'This review was superseded by a newer verified state.',
        })
      if (!review.approval)
        return blockedUnlocked({
          root: props.root,
          review,
          reason:
            'This merge has not been explicitly approved. Approve the identified revisions first.',
        })
      if (review.approval.approvedBy !== approvedBy)
        return blockedUnlocked({
          root: props.root,
          review,
          reason: `This merge was approved by ${review.approval.approvedBy}, not ${approvedBy}. The approval must come from the same person.`,
        })
      const context = await reviewContext({
        root: props.root,
        featureId: props.featureId,
      })
      if (
        props.expectedPlanVersion &&
        props.expectedPlanVersion !== context.bundle.planVersion
      ) {
        return blockedUnlocked({
          root: props.root,
          review,
          reason: 'The plan changed since this merge was approved.',
          clearApproval: true,
        })
      }
      if (props.expectedRevisionKey && props.expectedRevisionKey !== review.revisionKey) {
        return blockedUnlocked({
          root: props.root,
          review,
          reason: 'The verified revisions changed since this merge was approved.',
          clearApproval: true,
        })
      }
      if (
        !context.revisionKey ||
        context.revisionKey !== review.revisionKey ||
        context.bundle.planVersion !== review.planVersion ||
        review.approval.planVersion !== review.planVersion ||
        review.approval.revisionKey !== review.revisionKey
      ) {
        return blockedUnlocked({
          root: props.root,
          review,
          reason:
            'The approval no longer matches the current verified revisions. Review and approve the current revisions again.',
          clearApproval: true,
        })
      }
      if (context.gate.status !== 'unmerged') {
        if (context.gate.status === 'merged')
          return markedMergedUnlocked({
            root: props.root,
            review,
            revision: latestRevision({ review }),
          })
        return blockedUnlocked({ root: props.root, review, reason: context.gate.reason })
      }
      const revisions = review.revisions.map((revision) => revision.revision)
      const tip = mergeTipFor({ root: props.root, revisions })
      if (!tip)
        return blockedUnlocked({
          root: props.root,
          review,
          reason:
            'The verified revisions do not share a safe fast-forward target. Nothing was merged; inspect the revisions before approving again.',
        })
      const main = git({
        root: props.root,
        args: ['rev-parse', '--verify', `refs/heads/${targetBranch}^{commit}`],
      })
      if (!main.ok)
        return blockedUnlocked({
          root: props.root,
          review,
          reason: `Local ${targetBranch} is unavailable. Create or update local ${targetBranch} and retry.`,
        })
      if (
        !git({
          root: props.root,
          args: ['merge-base', '--is-ancestor', main.stdout, tip],
        }).ok
      ) {
        return blockedUnlocked({
          root: props.root,
          review,
          reason: `Local ${targetBranch} has diverged from the approved verified revisions. Nothing was merged.`,
        })
      }
      const changedPathsResult = git({
        root: props.root,
        args: ['diff', '--name-only', main.stdout, tip],
      })
      if (!changedPathsResult.ok)
        return blockedUnlocked({
          root: props.root,
          review,
          reason:
            'The merge could not inspect the files it would update. Nothing was merged.',
        })
      const changedPaths = changedPathsResult.stdout
        .split('\n')
        .map((value) => value.trim())
        .filter(Boolean)
      if (changedPaths.length > 0) {
        const dirty = git({
          root: props.root,
          args: ['status', '--porcelain', '--untracked-files=all', '--', ...changedPaths],
        })
        if (!dirty.ok)
          return blockedUnlocked({
            root: props.root,
            review,
            reason: 'The merge could not inspect the working tree. Nothing was merged.',
          })
        if (dirty.stdout)
          return blockedUnlocked({
            root: props.root,
            review,
            reason:
              'The working tree has uncommitted changes for the files this merge would update. Commit or discard them before merging.',
          })
      }
      const branch = git({
        root: props.root,
        args: ['symbolic-ref', '--short', '-q', 'HEAD'],
      })
      const merged =
        branch.stdout === targetBranch
          ? git({ root: props.root, args: ['merge', '--ff-only', tip] })
          : git({
              root: props.root,
              args: ['update-ref', `refs/heads/${targetBranch}`, tip, main.stdout],
            })
      if (!merged.ok) {
        const detail = merged.stderr || merged.stdout || 'git refused the merge'
        return blockedUnlocked({
          root: props.root,
          review,
          reason: `The local merge did not complete: ${detail}. Nothing was force-resolved; inspect local ${targetBranch} before retrying.`,
        })
      }
      const after = inspectMergeGate({
        root: props.root,
        feature: context.bundle.feature,
        state: context.bundle.state,
        planVersion: context.bundle.planVersion,
      })
      if (after.status !== 'merged') {
        return blockedUnlocked({
          root: props.root,
          review,
          reason: `The merge completed but current merge evidence could not be confirmed: ${after.reason}`,
        })
      }
      // A shipped feature becomes read-only as part of the merge that shipped it.
      await archiveFeature({
        root: props.root,
        featureId: props.featureId,
        by: approvedBy,
        reason: `Approved merge of ${review.revisionKey} into ${targetBranch}.`,
      })
      return markedMergedUnlocked({
        root: props.root,
        review,
        revision: tip,
        operation: { previousTargetRevision: main.stdout, strategy: 'fast-forward' },
      })
    },
  })
}
