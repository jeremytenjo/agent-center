import { gitObjectId } from '../../../../../../../core/activity/gitActivity/contract'
import { gitFeatureEvidenceSchema } from '../../../../../../../core/activity/gitActivity/gitEvidence/gitEvidence'
import { redactActivityText } from '../../../../../../../core/activity/conversationContext/conversationContext'
import type { EvidenceContext } from '../evidenceContext/evidenceContext'

/**
 * Adds a fact for each recorded milestone and the release state it proves:
 * verified and merged revisions, approved reviews and target branches.
 */
export function addMilestoneFacts(props: {
  context: EvidenceContext
  milestoneRows: Record<string, unknown>[]
}) {
  const { context, milestoneRows } = props
  const { sources, includeFactSources, featureIds, revisions, facts, factSources } =
    context
  const release = {
    verifiedRevisions: [] as string[],
    mergedRevisions: [] as string[],
    approvedMergeReviews: [] as string[],
    targetBranches: [] as string[],
    ...sources.release,
  }
  milestoneRows.forEach((row) => {
    const event = gitFeatureEvidenceSchema.parse(JSON.parse(String(row.evidence_json)))
    featureIds.add(event.featureId)
    const oid = event.oid && gitObjectId.test(event.oid) ? event.oid : undefined
    if (oid) revisions.add(oid)
    if (oid && event.kind === 'task-verified') release.verifiedRevisions.push(oid)
    if (oid && event.kind === 'merged') {
      release.mergedRevisions.push(oid)
      if (event.targetBranch) release.targetBranches.push(event.targetBranch)
      if (event.approvalRef) {
        const review = event.sourceRef.split('#')[1]
        if (review) release.approvedMergeReviews.push(review)
      }
    }
    facts.push({
      id: 'milestone:' + row.id,
      kind: 'milestone',
      provenance: 'recorded',
      text: redactActivityText({
        text: [
          'Feature ' + event.featureId,
          event.kind === 'merged' ? 'recorded local merge' : event.kind,
          oid ? 'revision ' + oid : '',
          event.targetBranch ? 'target branch ' + event.targetBranch : '',
        ]
          .filter(Boolean)
          .join(' · '),
      }).text,
    })
    if (includeFactSources)
      factSources.push({
        id: 'milestone:' + row.id,
        references: [redactActivityText({ text: event.sourceRef }).text],
        record: {
          title: 'Feature milestone',
          occurredAt: event.occurredAt,
          body: redactActivityText({
            text: [
              'Feature ' + event.featureId,
              event.kind.replaceAll('-', ' '),
              event.taskId && 'Task ' + event.taskId,
              oid && 'Commit ' + oid,
              event.targetBranch && 'Target branch ' + event.targetBranch,
              event.sourceRef,
            ]
              .filter(Boolean)
              .join('\n'),
          }).text,
        },
      })
  })
  return { release }
}
