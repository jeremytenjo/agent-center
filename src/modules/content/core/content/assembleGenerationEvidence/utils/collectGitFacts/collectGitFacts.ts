import {
  readGit,
  readGitCommits,
  readShallowBoundaries,
} from '../../../../../../../core/activity/gitActivity/readGitRepository/readGitRepository'
import { redactActivityText } from '../../../../../../../core/activity/conversationContext/conversationContext'
import { relative, sep } from 'node:path'
import { resolveFeaturesRoot } from '../../../../../../../core/repositories/featureRepository/resolveFeaturesRoot/resolveFeaturesRoot'
import { contentError } from '../../../contentRepository/utils/contentFiles'
import type { EvidenceContext } from '../evidenceContext/evidenceContext'

/**
 * Adds a fact for each implementation revision, from the activity index or
 * read from Git for explicitly selected revisions it does not hold yet.
 */
export async function addGitFacts(props: {
  context: EvidenceContext
  rangeIds: string[]
}) {
  const { context, rangeIds } = props
  const {
    project,
    sources,
    includeFactSources,
    database,
    projectId,
    revisions,
    facts,
    factSources,
    limitations,
    implementationRevisions,
  } = context
  const git = database
    .prepare(`
    SELECT oid, subject, classification, complete, committed_at,
      CASE WHEN ? THEN substr(message, 1, 4000) END AS message
    FROM activity_git_commits
    WHERE project_id = ? AND oid IN (SELECT value FROM json_each(?))
    ORDER BY committed_at DESC, oid LIMIT 40
  `)
    .all(Number(Boolean(includeFactSources)), projectId, JSON.stringify([...revisions]))
  const indexed = new Set(git.map((row) => String(row.oid)))
  const explicit = [
    ...new Set(
      [...rangeIds, ...sources.revisions].filter((id) => !indexed.has(id)).slice(0, 30),
    ),
  ]
  if (explicit.length) {
    const root = project.repositoryRoot
    const { featuresRoot } = await resolveFeaturesRoot({ root })
    const { stdout: common } = await readGit({
      root,
      args: ['rev-parse', '--path-format=absolute', '--git-common-dir'],
    })
    const { stdout: shallow } = await readGit({
      root,
      args: ['rev-parse', '--is-shallow-repository'],
    })
    const { boundaries } = await readShallowBoundaries({
      common: common.trim(),
      shallow: shallow.trim() === 'true',
    })
    const { commits } = await readGitCommits({
      root,
      revisions: explicit,
      featuresPath: relative(root, featuresRoot).split(sep).join('/'),
      shallowBoundaries: new Set(boundaries),
    }).catch(() =>
      contentError({
        message: 'A selected Git revision could not be loaded from this project.',
      }),
    )
    commits.forEach((commit) =>
      git.push({
        oid: commit.oid,
        subject: commit.subject,
        classification: commit.classification,
        complete: Number(commit.complete),
        committed_at: commit.committedAt,
        message: commit.message.slice(0, 4000),
      }),
    )
  }
  const retainedRevisions = new Set<string>()
  git.forEach((row) => {
    const oid = String(row.oid)
    if (retainedRevisions.has(oid)) return
    retainedRevisions.add(oid)
    if (!['implementation', 'mixed'].includes(String(row.classification))) return
    implementationRevisions.add(oid)
    facts.push({
      id: 'git:' + oid,
      text:
        'Git revision ' +
        oid +
        '\n' +
        redactActivityText({ text: String(row.subject) }).text.slice(0, 500),
      kind: 'revision',
      provenance: 'recorded',
      completeness: row.complete ? 'recorded' : 'partial',
    })
    if (includeFactSources)
      factSources.push({
        id: 'git:' + oid,
        references: [],
        record: {
          title: 'Git revision',
          occurredAt: String(row.committed_at ?? ''),
          body: redactActivityText({
            text: oid + '\n\n' + String(row.message || row.subject),
          }).text,
        },
      })
  })
  if (sources.revisions.some((id) => !retainedRevisions.has(id)))
    contentError({
      message: 'A selected revision is unavailable in this project’s Git activity index.',
    })
  if ([...revisions].some((id) => !retainedRevisions.has(id)))
    limitations.add('Some Git revisions are unavailable in the activity index.')
}
