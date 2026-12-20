import { readJournal } from '../../agents/runtimeRecovery/runtimeJournal/runtimeJournal'
import {
  alive,
  groupAlive,
} from '../../agents/runtimeRecovery/utils/processAlive/processAlive'

/** An on-disk working marker may outlive a crashed runtime. The journal lets
 * Debug surface that condition without starting a new runtime or changing state. */
export async function readAgentRunStatus(props: {
  root: string
  featureId: string
  agentId: string
  workingSince?: string
}): Promise<{ status: string; ownerPid?: number; tone: 'good' | 'bad' | 'warning' }> {
  if (!props.workingSince) return { status: 'Error', tone: 'bad' }
  const journal = await readJournal({
    root: props.root,
    featureId: props.featureId,
    agentId: props.agentId,
  }).catch(() => null)
  if (!journal) return { status: 'Working', tone: 'good' }
  if (
    journal.status === 'failed' ||
    journal.status === 'interrupted' ||
    (['starting', 'running'].includes(journal.status) &&
      !alive(journal.ownerPid) &&
      !groupAlive(journal.ownerPid))
  )
    return { status: 'Interrupted', ownerPid: journal.ownerPid, tone: 'bad' }
  if (journal.status === 'completed')
    return {
      status: 'Awaiting reconciliation',
      ownerPid: journal.ownerPid,
      tone: 'warning',
    }
  return { status: 'Working', ownerPid: journal.ownerPid, tone: 'good' }
}
