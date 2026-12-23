import type { DatabaseSync } from 'node:sqlite'
import type { ActivityProject } from '../../../../../../core/activity/projectActivity/projectActivity'
import { storeOpportunity } from '../opportunityStore/opportunityStore'
import { redactActivityText } from '../../../../../../core/activity/conversationContext/conversationContext'
import { shortTitle } from '../opportunitySignals/opportunitySignals'

export function discoverGitTheme(props: {
  database: DatabaseSync
  project: ActivityProject
  contextKey: string
}) {
  const month = props.contextKey.slice(4)
  if (!/^\d{4}-\d{2}$/.test(month)) return { changed: 0 }
  const commits = props.database
    .prepare(`
    SELECT DISTINCT git.oid, git.subject, git.paths_json FROM activity_git_commits git
    WHERE git.project_id = ? AND git.committed_at >= ? AND git.committed_at < ?
      AND git.classification IN ('implementation', 'mixed') AND git.complete = 1
      AND NOT EXISTS (SELECT 1 FROM activity_git_feature_evidence evidence
        WHERE evidence.project_id = git.project_id AND evidence.oid = git.oid AND evidence.kind IN ('task-verified', 'merged'))
    ORDER BY git.committed_at DESC, git.oid LIMIT 100
  `)
    .all(props.project.projectId, month + '-01', month + '-32')
  const standout = commits
    .filter((commit) => {
      const subject = String(commit.subject)
      const paths = JSON.parse(String(commit.paths_json)) as string[]
      return (
        /\b(?:benchmarks?|latency|profiling|migrations?|deadlock|race condition|regression|retries|throughput)\b/i.test(
          subject,
        ) &&
        paths.some((path) =>
          /(?:^|\/)(?:tests?|e2e|benchmarks?)(?:\/|$)|\.(?:spec|test)\./i.test(path),
        ) &&
        paths.some(
          (path) =>
            /\.(?:ts|tsx|js|jsx|go|py|rs|swift|kt|java|sql|rb)$/i.test(path) &&
            !/(?:^|\/)(?:tests?|e2e|benchmarks?)(?:\/|$)|\.(?:spec|test)\./i.test(path),
        )
      )
    })
    .slice(0, 6)
  return storeOpportunity({
    project: props.project,
    database: props.database,
    contextKey: props.contextKey,
    details: standout.length
      ? {
          title: redactActivityText({ text: String(standout[0]?.subject) }).text.slice(
            0,
            160,
          ),
          angle:
            'Explain a change whose revision touches implementation and test or benchmark files.',
          reasons: [
            'Git records a potentially useful technical change with accompanying verification files.',
          ],
          limitations: [
            'Git subjects are development records. Test files alone provide no measured outcome or proof that tests ran.',
          ],
          formats: ['development-update', 'article', 'technical-discovery'],
          recordIds: [],
          milestones: [],
          revisions: standout.map((commit) => String(commit.oid)),
          brief: {
            title: shortTitle({ text: String(standout[0]?.subject) }),
            summary:
              'The revision changes implementation and includes test or benchmark files.',
            angle: 'Explain the technical change and what the accompanying checks cover.',
            source: 'Git revision',
            evidenceId: 'git:' + String(standout[0]?.oid),
            verification: 'unconfirmed',
            merge: 'unconfirmed',
            topicOnly: false,
          },
        }
      : undefined,
    priority: 2,
  })
}
