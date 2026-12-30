import { Badge } from '../../../../components/ui/Ui'
import type { ScheduledAgentView } from '../../../../schemas/scheduledAgent.schema'

const LABELS = { on: 'On', paused: 'Paused', invalid: 'Invalid', waiting: 'Not set up' }
const TONES = {
  on: 'good',
  paused: 'neutral',
  invalid: 'bad',
  waiting: 'neutral',
} as const

/** Whether a Scheduled agent runs: on, paused, or a schedule.json that doesn't parse. */
export function ScheduledAgentStateBadge(props: { state: ScheduledAgentView['state'] }) {
  return <Badge tone={TONES[props.state]}>{LABELS[props.state]}</Badge>
}
