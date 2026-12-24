import type { HandoffArtifactTest } from '../../../../../schemas/handoffView.schema'
import { getHandoffView } from '../../../core/handoffViews/handoffViews'
import type { readHandoffRunSnapshot as SnapshotReader } from '../../../core/handoffRunSnapshots/handoffRunSnapshots'

type View = Awaited<ReturnType<typeof getHandoffView>>
type Report = View['reports'][number] | null
type Activities = NonNullable<ReturnType<typeof SnapshotReader>['snapshot']>['activities']

const normalizeCommand = (cmd: string): string => cmd.trim().replace(/\s+/g, ' ')

/** The report's tests, each matched to the command the runtime saw run, if any. */
export function correlateRunTests(props: { report: Report; activities: Activities }) {
  const { report, activities } = props
  const commandActivities = activities.filter((item) => item.type === 'commandExecution')
  const testItems: HandoffArtifactTest[] = (report?.tests ?? []).map((entry) => {
    const needle = normalizeCommand(entry.command)
    const match = commandActivities.find((activity) => {
      const cmd =
        typeof activity.command === 'string' ? normalizeCommand(activity.command) : ''
      return cmd && (cmd === needle || cmd.includes(needle) || needle.includes(cmd))
    })
    const output =
      match && typeof match.aggregatedOutput === 'string' ? match.aggregatedOutput : null
    return {
      command: entry.command,
      reportedStatus: entry.result,
      details: entry.details ?? null,
      provenance: 'agent_reported',
      runtimeEvidence: match
        ? {
            command: String(match.command ?? entry.command),
            exitCode: typeof match.exitCode === 'number' ? match.exitCode : null,
            status: typeof match.status === 'string' ? match.status : 'completed',
            outputPreview: output ? output.slice(0, 2_000) : null,
            truncated: Boolean(output && output.length > 2_000),
            timestamp: typeof match.createdAt === 'string' ? match.createdAt : null,
          }
        : null,
    }
  })
  return { testItems }
}
