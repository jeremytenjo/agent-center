import { redactActivityText } from '../../../../../core/activity/conversationContext/conversationContext'
import type { DatabaseSync, SQLOutputValue } from 'node:sqlite'
import {
  activityKey,
  type ActivityProject,
} from '../../../../../core/activity/projectActivity/projectActivity'
import { getDatabase } from '../../../../../core/database/databaseConnection/databaseConnection'
import { runTransaction } from '../../../../../core/database/runTransaction/runTransaction'
import { readKnowledge } from '../../../../../core/knowledge/readKnowledge/readKnowledge'
import type { KnowledgeRecord } from '../../../../../schemas/knowledge.schema'
import type { opportunityStatus } from '../../../../../schemas/contentGeneration.schema'
import { readBoundFeature } from '../../../../../core/runtime/boundFeature/boundFeature'

type OpportunityBrief = {
  title: string
  summary: string
  angle?: string
  source: 'Development record' | 'Feature milestone' | 'Git revision' | 'Conversation'
  evidenceId?: string
  verification: 'recorded' | 'unconfirmed'
  merge: 'approved' | 'unconfirmed'
  topicOnly: boolean
}

type OpportunityDetails = {
  title: string
  angle: string
  reasons: string[]
  limitations: string[]
  formats: string[]
  recordIds: string[]
  milestones: string[]
  revisions?: string[]
  conversation?: { id: string; featureId?: string; source: string }
  brief?: OpportunityBrief
}
export type Opportunity = OpportunityDetails & {
  id: string
  projectId: string
  contextKey: string
  featureId?: string
  fingerprint: string
  status: typeof opportunityStatus._output
  createdAt: string
  updatedAt: string
}
const meaningful = new Set([
  'decision',
  'discovery',
  'experiment',
  'solution',
  'implementation-outcome',
  'lesson',
  'milestone',
])

export function opportunityFromRow(props: {
  row: Record<string, SQLOutputValue>
}): Opportunity {
  return {
    ...(JSON.parse(String(props.row.data)) as OpportunityDetails),
    id: String(props.row.id),
    projectId: String(props.row.project_id),
    contextKey: String(props.row.context_key),
    featureId: props.row.feature_id ? String(props.row.feature_id) : undefined,
    fingerprint: String(props.row.fingerprint),
    status: props.row.status as Opportunity['status'],
    createdAt: String(props.row.created_at),
    updatedAt: String(props.row.updated_at),
  }
}

function weight(props: { record: KnowledgeRecord }) {
  return {
    weight:
      (props.record.provenance === 'verified' || props.record.provenance === 'approved'
        ? 4
        : 0) +
      (props.record.type === 'discovery' || props.record.type === 'lesson' ? 2 : 0) +
      (props.record.confidence === 'high' ? 2 : 0),
  }
}

function storeOpportunity(props: {
  database: DatabaseSync
  project: ActivityProject
  contextKey: string
  featureId?: string
  details?: OpportunityDetails
  priority?: number
  sourceVersions?: string[]
}) {
  const previous = props.database
    .prepare(
      "SELECT id, fingerprint, json_type(data, '$.brief') AS brief FROM content_opportunities WHERE project_id = ? AND context_key = ?",
    )
    .get(props.project.projectId, props.contextKey)
  if (!props.details) {
    if (previous?.fingerprint)
      props.database
        .prepare(
          "UPDATE content_opportunities SET fingerprint = '', data = '{}' WHERE project_id = ? AND id = ?",
        )
        .run(props.project.projectId, previous.id)
    return { changed: previous?.fingerprint ? 1 : 0 }
  }
  const fingerprint = activityKey({
    parts: [JSON.stringify(props.details), ...(props.sourceVersions ?? [])],
  })
  if (previous?.fingerprint === fingerprint) return { changed: 0 }
  const now = new Date().toISOString()
  props.database
    .prepare(`
    INSERT INTO content_opportunities (project_id, id, context_key, feature_id, fingerprint, priority, created_at, updated_at, data)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(project_id, id) DO UPDATE SET fingerprint = excluded.fingerprint,
      feature_id = excluded.feature_id, priority = excluded.priority,
      updated_at = CASE WHEN ? THEN content_opportunities.updated_at ELSE excluded.updated_at END,
      data = excluded.data
  `)
    .run(
      props.project.projectId,
      previous?.id ?? activityKey({ parts: [props.project.projectId, props.contextKey] }),
      props.contextKey,
      props.featureId ?? null,
      fingerprint,
      props.priority ?? 1,
      now,
      now,
      JSON.stringify(props.details),
      Number(Boolean(previous?.fingerprint && !previous.brief)),
    )
  return { changed: 1 }
}

function discoverGitTheme(props: {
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

const conversationWindowDays = 30
const conversationSources: Record<string, string> = {
  'standalone-conversation': 'Agent Center chat',
  'feature-state': 'Feature agent chat',
  'external:claude-code': 'Claude Code session',
  'external:codex': 'Codex session',
  'external:deepseek-harness': 'DeepSeek session',
  'external:antigravity': 'Antigravity session',
}
const placeholderTitle =
  /^(?:untitled(?: conversation)?|new conversation|project setup(?: \(previous\))?|continue|go on|go|ok(?:ay)?|yes|no|thanks?(?: you)?|hi|hello)[.!?]*$/i
const cosmeticChange =
  /\b(?:colou?rs?|font(?:[- ]?(?:sizes?|weights?|family|families))?s?|padding|margins?|spacing|gaps?|borders?|radius|rounded|shadows?|opacity|icons?|logos?|align(?:ed|ment)?|cent(?:er|re)(?:ed)?|bold|italic|underlined?|css|style|styles|styling|sizes?|sizing|width|height|bigger|smaller|larger|wider|narrower|taller|shorter|pixels?|\d+px|typos?|spelling|wording|labels?|tooltips?|placeholders?|whitespace|indent(?:ation)?|lint(?:ing)?|prettier|formatting|version bump|bump)\b/i
const substantiveChange =
  /\b(?:implement\w*|build\w*|architecture|refactor\w*|migrat\w*|performance|latency|throughput|benchmark\w*|cach(?:e|ing)|security|auth\w*|crash\w*|deadlock\w*|race condition|leak\w*|regression\w*|database|schema|sync\w*|pipeline\w*|algorithm\w*|redesign\w*|workflow\w*|integrat\w*|api|endpoint\w*|feature\w*|support for|from scratch)\b/i

/**
 * True when a conversation title describes an obvious small change, such as
 * a colour, font size, spacing or copy tweak, that is not worth a story.
 */
export function isSmallChangeTitle(props: { title: string }): boolean {
  const title = props.title.trim()
  if (placeholderTitle.test(title)) return true
  if (title.split(/\s+/).filter(Boolean).length < 3) return true
  return cosmeticChange.test(title) && !substantiveChange.test(title)
}

/** The first line of a user message that reads like a request, or undefined. */
function titleFromMessage(props: { text: string }): string | undefined {
  const text = props.text
    .replace(/<([a-z][\w-]*)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .trim()
  if (!text || /^(?:caveat:|\[request interrupted|\/[a-z])/i.test(text)) return undefined
  return text.split('\n').find((line) => line.trim())
}

function shortTitle(props: { text: string }): string {
  const text = redactActivityText({ text: props.text }).text.replace(/\s+/g, ' ').trim()
  if (!text) return 'Development activity'
  if (text.length <= 120) return text[0]!.toUpperCase() + text.slice(1)
  const cut = text.slice(0, 119)
  const word = cut.lastIndexOf(' ')
  const short = (word > 60 ? cut.slice(0, word) : cut).replace(/[\s,;:.-]+$/, '')
  return short[0]!.toUpperCase() + short.slice(1) + '…'
}

export type ConversationOutcome =
  | 'opportunity'
  | 'small-change'
  | 'stale'
  | 'no-reply'
  | 'untitled'

export type TrackedConversation = {
  conversationId: string
  featureId?: string
  source: string
  sourceLabel: string
  title?: string
  messages: number
  lastActivityAt: string
  outcome: ConversationOutcome
  opportunity?: { id: string; status: Opportunity['status'] }
}

export function evaluateConversation(props: {
  database: DatabaseSync
  projectId: string
  featureScope: string
  conversationId: string
}): Omit<TrackedConversation, 'opportunity'> | undefined {
  const scope = [props.projectId, props.featureScope, props.conversationId] as const
  const summary = props.database
    .prepare(`
    SELECT count(*) AS total, sum(role = 'user') AS users, sum(role = 'agent') AS agents,
      max(sort_at) AS last, min(source) AS source
    FROM activity_messages WHERE project_id = ? AND feature_scope = ? AND conversation_id = ?
  `)
    .get(...scope)
  if (!summary || !Number(summary.total)) return undefined
  const stored = props.database
    .prepare(
      'SELECT title FROM activity_coverage WHERE project_id = ? AND feature_scope = ? AND conversation_id = ?',
    )
    .get(...scope)?.title
  const raw = stored
    ? String(stored)
    : props.database
        .prepare(`
    SELECT text FROM activity_messages
    WHERE project_id = ? AND feature_scope = ? AND conversation_id = ? AND role = 'user'
    ORDER BY sort_at, COALESCE(ordinal, -1), source_id LIMIT 5
  `)
        .all(...scope)
        .map((row) => titleFromMessage({ text: String(row.text) }))
        .find(Boolean)
  const title = raw ? shortTitle({ text: raw }) : undefined
  const source = String(summary.source)
  const lastActivityAt = String(summary.last ?? '')
  const since = new Date(Date.now() - conversationWindowDays * 86_400_000).toISOString()
  return {
    conversationId: props.conversationId,
    ...(props.featureScope ? { featureId: props.featureScope } : {}),
    source,
    sourceLabel: conversationSources[source] ?? 'Agent conversation',
    ...(title ? { title } : {}),
    messages: Number(summary.total),
    lastActivityAt,
    outcome: !title
      ? 'untitled'
      : !Number(summary.users) || !Number(summary.agents)
        ? 'no-reply'
        : lastActivityAt < since
          ? 'stale'
          : isSmallChangeTitle({ title })
            ? 'small-change'
            : 'opportunity',
  }
}

function discoverConversation(props: {
  database: DatabaseSync
  project: ActivityProject
  contextKey: string
}) {
  const scoped = props.contextKey.slice('conversation:'.length)
  const separator = scoped.indexOf(':')
  const featureScope = separator < 0 ? '' : scoped.slice(0, separator)
  const conversationId = separator < 0 ? scoped : scoped.slice(separator + 1)
  const conversation = conversationId
    ? evaluateConversation({
        database: props.database,
        projectId: props.project.projectId,
        featureScope,
        conversationId,
      })
    : undefined
  if (conversation?.outcome !== 'opportunity' || !conversation.title)
    return storeOpportunity({
      project: props.project,
      database: props.database,
      contextKey: props.contextKey,
    })
  const total = conversation.messages
  const reply = props.database
    .prepare(`
      SELECT text FROM activity_messages
      WHERE project_id = ? AND feature_scope = ? AND conversation_id = ? AND role = 'agent'
      ORDER BY sort_at DESC, COALESCE(ordinal, -1) DESC, source_id DESC LIMIT 1
    `)
    .get(props.project.projectId, featureScope, conversationId)?.text
  const response = reply && titleFromMessage({ text: String(reply) })
  return storeOpportunity({
    project: props.project,
    database: props.database,
    contextKey: props.contextKey,
    featureId: featureScope || undefined,
    details: {
      title: conversation.title,
      angle: 'Explain what this conversation set out to change and what came of it.',
      reasons: [
        `${conversation.sourceLabel} with ${total} ${total === 1 ? 'message' : 'messages'}`,
      ],
      limitations: [
        'Based on a conversation title and its messages. No verified outcome is linked.',
      ],
      formats: ['development-update', 'x-post', 'article'],
      recordIds: [],
      milestones: [],
      conversation: {
        id: conversationId,
        ...(featureScope ? { featureId: featureScope } : {}),
        source: conversation.source,
      },
      brief: {
        title: conversation.title,
        summary: response
          ? 'Agent response: ' + shortTitle({ text: response })
          : 'This conversation identifies a topic. Its outcome needs confirmation.',
        angle:
          'Confirm what came out of the conversation before turning it into a story.',
        source: 'Conversation',
        verification: 'unconfirmed',
        merge: 'unconfirmed',
        topicOnly: true,
      },
    },
    priority: 0,
    sourceVersions: [String(total)],
  })
}

/**
 * Every conversation the project tracks, newest first, with how discovery
 * treats it. Pages hold 30 conversations.
 */
export function listTrackedConversations(props: {
  project: ActivityProject
  offset?: number
}): { conversations: TrackedConversation[]; nextOffset?: number } {
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  const offset = props.offset ?? 0
  const rows = database
    .prepare(`
    SELECT feature_scope, conversation_id FROM activity_messages WHERE project_id = ?
    GROUP BY feature_scope, conversation_id
    ORDER BY max(sort_at) DESC, conversation_id LIMIT 31 OFFSET ?
  `)
    .all(props.project.projectId, offset)
  const opportunity = database.prepare(`
    SELECT id, status FROM content_opportunities
    WHERE project_id = ? AND context_key = ? AND fingerprint <> ''
  `)
  const conversations = rows.slice(0, 30).flatMap((row) => {
    const featureScope = String(row.feature_scope)
    const conversationId = String(row.conversation_id)
    const conversation = evaluateConversation({
      database,
      projectId: props.project.projectId,
      featureScope,
      conversationId,
    })
    if (!conversation) return []
    const found = opportunity.get(
      props.project.projectId,
      'conversation:' + featureScope + ':' + conversationId,
    )
    return [
      {
        ...conversation,
        ...(found
          ? {
              opportunity: {
                id: String(found.id),
                status: found.status as Opportunity['status'],
              },
            }
          : {}),
      },
    ]
  })
  return { conversations, nextOffset: rows.length > 30 ? offset + 30 : undefined }
}

function projectOpportunity(props: {
  project: ActivityProject
  database: DatabaseSync
  contextKey: string
}) {
  if (props.contextKey.startsWith('git:')) return discoverGitTheme(props)
  if (props.contextKey.startsWith('conversation:')) return discoverConversation(props)
  const context = props.database
    .prepare(
      'SELECT title, feature_id FROM knowledge_contexts WHERE project_id = ? AND id = ?',
    )
    .get(props.project.projectId, props.contextKey)
  const feature = context?.feature_id
    ? String(context.feature_id)
    : props.contextKey.startsWith('feature:')
      ? props.contextKey.slice(8)
      : undefined
  const milestones = feature
    ? props.database
        .prepare(`
        SELECT event.id, event.kind, event.oid, json_extract(event.evidence_json, '$.taskId') AS task_id,
          (SELECT git.subject FROM activity_git_commits git
           WHERE git.project_id = event.project_id AND git.oid = event.oid
           AND git.classification IN ('implementation', 'mixed')
           ORDER BY git.complete DESC, git.committed_at DESC, git.subject LIMIT 1) AS subject
        FROM activity_git_feature_evidence event
        WHERE event.project_id = ? AND event.feature_id = ?
        AND (event.kind = 'task-verified' OR (event.kind = 'merged' AND json_extract(event.evidence_json,'$.approvalRef') IS NOT NULL))
        ORDER BY (event.kind = 'merged') DESC, event.occurred_at DESC, event.id LIMIT 12
      `)
        .all(props.project.projectId, feature)
    : []
  const { records, truncated } = readKnowledge({
    project: props.project,
    query: { contextId: props.contextKey, limit: 30 },
  })
  const ranked = records
    .filter(
      (record) =>
        record.status === 'active' &&
        meaningful.has(record.type) &&
        record.confidence !== 'low' &&
        !(
          record.type === 'milestone' &&
          record.sources.every((source) => source.kind === 'git')
        ) &&
        record.provenance !== 'explicit-request' &&
        record.sources.some(
          (source) => (source.currentCompleteness ?? source.completeness) !== 'missing',
        ),
    )
    .sort(
      (left, right) => weight({ record: right }).weight - weight({ record: left }).weight,
    )
  const evidence = ranked.slice(0, 8)
  const recorded = evidence.some((record) =>
    ['verified', 'approved', 'recorded'].includes(record.provenance),
  )
  const hasFinding = evidence.some((record) =>
    ['discovery', 'lesson', 'experiment'].includes(record.type),
  )
  if (!recorded && !hasFinding && evidence.length < 2 && milestones.length === 0)
    return storeOpportunity({
      project: props.project,
      database: props.database,
      contextKey: props.contextKey,
    })
  const lead = evidence[0]
  const approvedMerge = milestones.some((item) => item.kind === 'merged')
  const verified =
    milestones.some((item) => item.kind === 'task-verified') ||
    evidence.some((record) => record.provenance === 'verified')
  const revision = milestones.find((item) => item.subject)
  const milestone = revision ?? milestones[0]
  const subject = revision ? shortTitle({ text: String(revision.subject) }) : undefined
  const topicOnly = !recorded && !milestone
  const name = String(context?.title ?? feature ?? 'Development milestone')
  const title = lead?.title ?? (name === feature ? name.replace(/[-_]+/g, ' ') : name)
  const changelog =
    approvedMerge &&
    props.database
      .prepare(
        "SELECT json_extract(config, '$.mode') AS mode FROM content_generation_policies WHERE project_id = ?",
      )
      .get(props.project.projectId)?.mode !== 'manual'
  const reasons = [
    ...(approvedMerge ? ['Recorded merge linked to an explicit approval'] : []),
    ...(milestones.some((item) => item.kind === 'task-verified')
      ? ['Recorded implementation verification']
      : []),
    ...(lead
      ? ['Development knowledge includes a ' + lead.type.replaceAll('-', ' ')]
      : []),
  ]
  const limitations = [
    ...(!approvedMerge ? ['No approved merge is linked to this opportunity.'] : []),
    ...(evidence.some((record) => ['proposed', 'inferred'].includes(record.provenance))
      ? ['Some records describe proposals or interpretations.']
      : []),
    ...(truncated ||
    evidence.some((record) =>
      record.sources.some(
        (source) =>
          !['recorded', 'complete_observed_window'].includes(
            source.currentCompleteness ?? source.completeness,
          ),
      ),
    )
      ? ['Source coverage is partial.']
      : []),
  ]
  const details: OpportunityDetails = {
    title: lead?.title ?? String(context?.title ?? feature ?? 'Development milestone'),
    angle:
      lead?.description ??
      'Explain the implementation and what the verification established.',
    reasons,
    limitations,
    formats: [
      'development-update',
      'article',
      'x-post',
      ...(lead?.type === 'discovery' ? ['technical-discovery'] : []),
      ...(changelog ? ['release-note'] : []),
    ],
    recordIds: evidence.map((record) => record.id),
    milestones: milestones.map((item) => String(item.id)),
    brief: {
      title: shortTitle({ text: title }),
      summary: lead
        ? redactActivityText({ text: lead.description }).text
        : subject
          ? (revision?.kind === 'merged' ? 'Merged change: ' : 'Verified revision: ') +
            subject
          : milestone?.task_id
            ? 'Verification was recorded for task ' +
              String(milestone.task_id) +
              '. The change summary is missing.'
            : 'A feature milestone is recorded. The change summary is missing.',
      angle:
        lead?.type === 'discovery' || lead?.type === 'experiment'
          ? 'Share the finding and where it applies.'
          : subject
            ? 'Explain what the change improves and how it was checked.'
            : undefined,
      source: lead ? 'Development record' : 'Feature milestone',
      evidenceId: lead
        ? 'knowledge:' + lead.id
        : revision
          ? 'git:' + String(revision.oid)
          : milestone
            ? 'milestone:' + String(milestone.id)
            : undefined,
      verification: verified ? 'recorded' : 'unconfirmed',
      merge: approvedMerge ? 'approved' : 'unconfirmed',
      topicOnly,
    },
  }
  return storeOpportunity({
    project: props.project,
    database: props.database,
    contextKey: props.contextKey,
    featureId: feature,
    details,
    priority: topicOnly ? 0 : 3 + Number(approvedMerge) + Number(verified),
    sourceVersions: evidence.map((record) => record.updatedAt),
  })
}

export function discoverContentOpportunities(props: {
  project: ActivityProject
  limit?: number
}) {
  if (readBoundFeature().featureId) return { checked: 0, changed: 0 }
  const { database } = getDatabase({ repositoryRoot: props.project.repositoryRoot })
  return runTransaction({
    database,
    run: () => {
      const limit = props.limit ?? 24
      const queued = database
        .prepare(
          'SELECT context_key FROM content_opportunity_queue WHERE project_id = ? ORDER BY rowid LIMIT ?',
        )
        .all(props.project.projectId, limit)
      const older =
        queued.length < limit
          ? database
              .prepare(`
          SELECT context_key FROM content_opportunities
          WHERE project_id = ? AND fingerprint <> '' AND json_type(data, '$.brief') IS NULL
          AND NOT EXISTS (SELECT 1 FROM content_opportunity_queue queue
            WHERE queue.project_id = content_opportunities.project_id
              AND queue.context_key = content_opportunities.context_key)
          ORDER BY priority DESC, id LIMIT ?
        `)
              .all(props.project.projectId, limit - queued.length)
          : []
      const remove = database.prepare(
        'DELETE FROM content_opportunity_queue WHERE project_id = ? AND context_key = ?',
      )
      let changed = 0
      const work = [...queued, ...older]
      work.forEach((row) => {
        const contextKey = String(row.context_key)
        changed += projectOpportunity({
          project: props.project,
          database,
          contextKey,
        }).changed
        remove.run(props.project.projectId, contextKey)
      })
      return { checked: work.length, changed }
    },
  }).result
}
