import type { RouteContext } from '../../../api/routeContext/routeContext'
import type { DebugRow } from '../../../../schemas/debug.schema'
import { listFeatureEntries } from '../../../../core/features/listFeatures/listFeatures'
import { readFeatureAgents } from '../../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { readAgentRunStatus } from '../../readAgentRunStatus/readAgentRunStatus'
import {
  field,
  duration,
  timestamp,
  cleanLog,
  globalRoot,
} from '../debugViewFormat/debugViewFormat'
import { listJobSummaries } from '../../../../modules/jobs/core/jobViews/jobViews'
import { readJobState } from '../../../../modules/jobs/core/jobState/jobState'
import { listEmailAccounts } from '../../../../modules/email/core/emailAccounts/emailAccounts'
import { listEmailNotifications } from '../../../../modules/email/core/emailNotifications/emailNotifications'
import { readEmailSyncStatus } from '../../../../modules/email/core/emailSyncStatus/emailSyncStatus'

export async function agents(context: RouteContext): Promise<DebugRow[]> {
  const [{ summaries }, { entries }] = await Promise.all([
    context.conversationSummaries.list(),
    listFeatureEntries({ root: context.options.root }),
  ])
  const featureRows = await Promise.all(
    entries.flatMap(({ bundle, summary }) =>
      readFeatureAgents({ state: bundle.state })
        .agents.filter((agent) => agent.workingSince || agent.lastError)
        .map(async (agent): Promise<DebugRow> => {
          const run = await readAgentRunStatus({
            root: context.options.root,
            featureId: summary.id,
            agentId: agent.id,
            workingSince: agent.workingSince,
          })
          return {
            id: `${summary.id}/${agent.id}`,
            title: `${summary.title} · ${agent.name}`,
            status: run.status,
            tone: run.tone,
            fields: [
              field('Agent type', 'Feature Agent'),
              field('Model', agent.modelId),
              field('Runtime PID', run.ownerPid ?? '—'),
              field(
                'Running for',
                agent.workingSince
                  ? duration((Date.now() - Date.parse(agent.workingSince)) / 1000)
                  : '—',
              ),
              field('Last activity', timestamp(agent.lastActivityAt)),
            ],
            ...(agent.lastError ? { detail: cleanLog(agent.lastError) } : {}),
            actions: agent.workingSince ? ['stop-feature-agent'] : [],
          }
        }),
    ),
  )
  const rows = await Promise.all(
    summaries
      .filter((agent) => agent.workingSince || agent.lastError)
      .slice(0, 150)
      .map(async (agent): Promise<DebugRow> => {
        const run = await readAgentRunStatus({
          root: context.options.root,
          featureId: '@conversation',
          agentId: agent.id,
          workingSince: agent.workingSince,
        })
        return {
          id: agent.id,
          title: agent.title || agent.typeName,
          status: run.status,
          tone: run.tone,
          fields: [
            field('Agent type', agent.typeName),
            field('Model', agent.modelId),
            field('Runtime PID', run.ownerPid ?? '—'),
            field(
              'Running for',
              agent.workingSince
                ? duration((Date.now() - Date.parse(agent.workingSince)) / 1000)
                : '—',
            ),
            field('Last activity', timestamp(agent.lastActivityAt)),
          ],
          ...(agent.lastError ? { detail: cleanLog(agent.lastError) } : {}),
          actions: agent.workingSince ? ['stop-agent'] : [],
        }
      }),
  )
  return [
    {
      id: 'runtime',
      title: 'Agent runtime supervisor',
      fields: [
        field(
          'Working',
          summaries.filter((agent) => agent.workingSince).length +
            featureRows.filter((row) => row.status === 'Working').length,
        ),
        field('Recent errors', summaries.filter((agent) => agent.lastError).length),
      ],
      actions: ['restart-runtime'],
    },
    ...rows,
    ...featureRows,
  ]
}

export async function jobs(context: RouteContext): Promise<DebugRow[]> {
  const root = context.options.root
  if (root !== globalRoot(context))
    return [
      {
        id: 'jobs-global',
        title: 'Personal Assistant jobs',
        fields: [field('Scope', 'Global workspace')],
        detail:
          'Select the Agent Center global workspace to inspect scheduled jobs and email activity.',
      },
    ]
  const { summaries } = await context.conversationSummaries.list()
  const [{ jobs }, { state }, { accounts }, { notifications }, { status: sync }] =
    await Promise.all([
      listJobSummaries({ root, conversations: summaries }),
      readJobState({ root }),
      listEmailAccounts({ root }),
      listEmailNotifications({ root, includeArchived: true }),
      readEmailSyncStatus({ root }),
    ])
  const jobRows = jobs
    .filter((job) => job.state !== 'add')
    .map((job): DebugRow => {
      const latest = state.runs.filter((run) => run.jobId === job.id).at(-1)
      const conversation = summaries.find(
        (candidate) => candidate.id === latest?.conversationId,
      )
      const jobError = job.problem || latest?.error || conversation?.lastError
      const working = Boolean(conversation?.workingSince)
      const due =
        job.state === 'on' && job.nextRunAt && Date.parse(job.nextRunAt) <= Date.now()
      return {
        id: job.id,
        title: job.name,
        status: working ? 'Running' : jobError ? 'Failed' : due ? 'Due' : job.state,
        tone: jobError
          ? 'bad'
          : due
            ? 'warning'
            : job.state === 'on'
              ? 'good'
              : 'neutral',
        fields: [
          field('Kind', job.kind),
          field('Next run', timestamp(job.nextRunAt)),
          field('Last run', timestamp(latest?.at)),
          field('Last outcome', latest?.outcome ?? '—'),
          field('Runs in 30 days', job.runsIn30Days),
        ],
        ...(jobError ? { detail: cleanLog(jobError) } : {}),
        actions:
          job.kind === 'scheduled' && job.state === 'on' && !working ? ['run-job'] : [],
      }
    })
  return [
    ...jobRows,
    ...accounts.map((account): DebugRow => {
      const result = sync?.accounts.find((entry) => entry.id === account.id)
      return {
        id: `email:${account.id}`,
        title: 'Email · ' + account.label,
        status: result?.error ? 'Sync failed' : result ? 'Synced' : 'Connected',
        tone: result?.error ? 'bad' : 'good',
        fields: [
          field('Connection', account.mode),
          field('Connected since', account.connectedAt),
          field('Last sync', result ? timestamp(sync?.checkedAt) : '—'),
          field(
            'Last notification',
            timestamp(
              notifications.find((item) => item.emailAccountId === account.id)?.createdAt,
            ),
          ),
        ],
        ...(result?.error ? { detail: cleanLog(result.error) } : {}),
        actions: ['sync-email'],
      }
    }),
  ]
}
