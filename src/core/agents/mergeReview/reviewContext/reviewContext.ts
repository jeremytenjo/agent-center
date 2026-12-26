import { isTaskCurrent } from '../../../tasks/taskScopeVersion/taskScopeVersion'
import { createHash } from 'node:crypto'
import type { FeatureDefinition } from '../../../../schemas/feature.schema'
import type { FeatureState } from '../../../../schemas/state.schema'
import { loadFeatureBundle } from '../../../features/loadFeatureBundle/loadFeatureBundle'
import { inspectMergeGate } from '../../../features/mergeGate/mergeGate'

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

export const reviewIdFor = (props: {
  featureId: string
  planVersion: string
  revisionKey: string
}): string =>
  `review-${createHash('sha1').update(`${props.featureId}:${props.planVersion}:${props.revisionKey}`).digest('hex').slice(0, 16)}`

export const notificationKeyFor = (props: {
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
      !isTaskCurrent({
        feature: props.feature,
        taskId: task.id,
        taskState: current,
        planVersion: props.planVersion,
      })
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

export const summaryFor = (props: {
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

type FeatureReviewContext = {
  bundle: Awaited<ReturnType<typeof loadFeatureBundle>>
  revisions: { taskId: string; revision: string }[]
  revisionKey: string
  gate: Awaited<ReturnType<typeof inspectMergeGate>>
}

export const reviewContext = async (props: {
  root: string
  featureId: string
}): Promise<
  | FeatureReviewContext
  | {
      bundle: FeatureReviewContext['bundle']
      gate: Awaited<ReturnType<typeof inspectMergeGate>>
      revisions?: undefined
      revisionKey?: undefined
    }
> => {
  const bundle = await loadFeatureBundle({ root: props.root, featureId: props.featureId })
  const gate = await inspectMergeGate({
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
