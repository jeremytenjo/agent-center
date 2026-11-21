import { listFeatures } from '../../core/features/listFeatures/listFeatures'
import { buildTeamStatus } from '../../core/presentation/buildTeamStatus/buildTeamStatus'
import type { TeamStatus } from '../../core/presentation/buildTeamStatus/buildTeamStatus'
import { bulletList } from '../output/output'

import type { CommandContext, CommandResult } from './types'

function formatReason(props: { message: string; entityIds: string[] }): string {
  const entities = props.entityIds.length > 0 ? ` [${props.entityIds.join(', ')}]` : ''
  return `${props.message}${entities}`
}

function formatTeamStatus(props: { status: TeamStatus }): string {
  const totals = props.status.totals
  const header = `${totals.features} feature(s), ${totals.needsAttention} needing attention, ${totals.verifiedTasks}/${totals.totalTasks} task(s) verified`

  const attention = props.status.needsAttention.map((feature) =>
    [
      `${feature.title} (${feature.featureId}) — ${feature.status}`,
      feature.reasons
        .map(
          (reason) =>
            `  - ${formatReason({ message: reason.message, entityIds: reason.entityIds })}`,
        )
        .join('\n'),
    ].join('\n'),
  )

  const clear = props.status.clear.map(
    (feature) =>
      `${feature.title} (${feature.featureId}) — ${feature.verifiedTasks}/${feature.totalTasks} verified`,
  )

  const invalid = props.status.invalid.map(
    (feature) => `${feature.featureId}: ${feature.messages.join('; ')}`,
  )

  return [
    'Feature Manager status',
    '',
    header,
    '',
    'Needs attention',
    attention.length > 0 ? attention.join('\n\n') : '(none)',
    '',
    'No attention needed',
    clear.length > 0 ? bulletList({ items: clear }) : '(none)',
    ...(invalid.length > 0
      ? ['', 'Invalid definitions', bulletList({ items: invalid })]
      : []),
  ].join('\n')
}

export async function runStatusCommand(props: CommandContext): Promise<CommandResult> {
  const result = await listFeatures({ root: props.root })
  const teamStatus = buildTeamStatus({
    features: result.features,
    invalid: result.invalid,
  })

  return {
    data: { status: teamStatus.status },
    human: formatTeamStatus({ status: teamStatus.status }),
  }
}
