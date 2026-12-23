import { readUpdateLog } from '../../../../desktop/hostUpdateLog/hostUpdateLog'
import { redactActivityText } from '../../../core/activity/conversationContext/conversationContext'
import { resolveUserDataDirectory } from '../../../core/storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { listFeatureEntries } from '../../../core/features/listFeatures/listFeatures'
import { readFeatureAgents } from '../../../core/agents/featureAgents/featureAgentStore/featureAgentStore'
import { readJobState } from '../../../modules/jobs/core/jobState/jobState'
import { readEmailSyncStatus } from '../../../modules/email/core/emailSyncStatus/emailSyncStatus'
import type { DebugLog } from '../../../schemas/debug.schema'
import type { RouteContext } from '../../api/routeContext/routeContext'

const clean = (message: string): string =>
  redactActivityText({ text: message }).text.slice(0, 2000)
const lines = (text: string): string[] =>
  redactActivityText({ text }).text.split('\n').filter(Boolean)
const severity = (message: string): DebugLog['level'] =>
  /\b(error|failed|fatal|exception)\b/i.test(message)
    ? 'error'
    : /\b(warn(?:ing)?|deprecated)\b/i.test(message)
      ? 'warning'
      : 'info'

/** Recent diagnostic messages only. The underlying conversation and email contents stay in their own modules. */
export async function readDebugLogs(props: {
  context: RouteContext
}): Promise<{ logs: DebugLog[] }> {
  const { context } = props
  const root = context.options.root
  const global = root === (process.env.AGENT_CENTER_GLOBAL_SETTINGS_ROOT ?? root)
  const [{ summaries, errors }, update, { entries }, jobState, emailSync] =
    await Promise.all([
      context.conversationSummaries.list(),
      readUpdateLog({
        userData: resolveUserDataDirectory({}).userDataDirectory,
        maxLines: 150,
      }),
      listFeatureEntries({ root }),
      global ? readJobState({ root }).catch(() => null) : Promise.resolve(null),
      global ? readEmailSyncStatus({ root }) : Promise.resolve(null),
    ])
  const logs: DebugLog[] = [
    ...errors.map((error): DebugLog => ({
      source: 'Agent runtime',
      level: 'error',
      message: clean(error.message),
    })),
    ...summaries
      .filter((agent) => agent.lastError)
      .slice(0, 80)
      .map((agent): DebugLog => ({
        source: agent.title || agent.typeName,
        level: 'error',
        message: clean(agent.lastError ?? ''),
        at: agent.updatedAt,
      })),
    ...entries
      .flatMap(({ bundle, summary }) =>
        readFeatureAgents({ state: bundle.state })
          .agents.filter((agent) => agent.lastError)
          .map((agent): DebugLog => ({
            source: `Feature agent · ${summary.title}`,
            level: 'error',
            message: clean(agent.lastError ?? ''),
            ...(agent.lastActivityAt ? { at: agent.lastActivityAt } : {}),
          })),
      )
      .slice(0, 80),
    ...(jobState?.state.runs ?? [])
      .filter((run) => run.outcome === 'failed' && run.error)
      .slice(-30)
      .map((run): DebugLog => ({
        source: `Job · ${run.jobId}`,
        level: 'error',
        message: clean(run.error ?? ''),
        at: run.at,
      })),
    ...(emailSync?.status?.accounts ?? [])
      .filter((account) => account.error)
      .map((account): DebugLog => ({
        source: 'Email sync',
        level: 'error',
        message: clean(account.error ?? ''),
        at: emailSync?.status?.checkedAt,
      })),
    ...context.devServers.views().flatMap((server) =>
      lines(server.log)
        .slice(-80)
        .map((message): DebugLog => ({
          source: `Dev server · ${server.workspaceId}`,
          level: severity(message),
          message: clean(message),
        })),
    ),
    ...lines((update?.lines ?? []).join('\n')).map((message): DebugLog => ({
      source: 'App update',
      level: severity(message),
      message: clean(message),
      ...(update?.startedAt ? { at: update.startedAt } : {}),
    })),
  ]
  return { logs: logs.slice(0, 500) }
}
