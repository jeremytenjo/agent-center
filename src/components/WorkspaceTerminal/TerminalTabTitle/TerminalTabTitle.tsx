import { useSyncExternalStore } from 'react'
import { TerminalIcon } from 'lucide-react'

import { Badge } from '../../ui/Ui'
import { useTabAccessibleName } from '../../DockableWorkspace/tabAccessibleName/tabAccessibleName'
import { useActiveWorkspaceId } from '../../../lib/workspaceScope/workspaceScope'
import {
  getTerminalActivitySnapshot,
  subscribeTerminalActivity,
} from '../../../lib/terminalActivity'

export function TerminalTabTitle() {
  const workspaceId = useActiveWorkspaceId()
  const activities = useSyncExternalStore(
    subscribeTerminalActivity,
    getTerminalActivitySnapshot,
    getTerminalActivitySnapshot,
  )
  const running = activities.filter(
    (activity) => activity.workspaceId === workspaceId && activity.longRunning,
  ).length
  const runningText = `${running} terminal${running === 1 ? '' : 's'} running a long process`
  useTabAccessibleName({ name: running > 0 ? `Terminal ${runningText}` : null })
  return (
    <span className='inline-flex items-center gap-2'>
      <TerminalIcon aria-hidden='true' className='size-3.5' />
      Terminal
      {running > 0 ? (
        <Badge
          tone='good'
          className='h-4 min-w-4 px-1 text-[10px] tabular-nums'
          title={runningText}
        >
          {` ${running}`}
        </Badge>
      ) : null}
    </span>
  )
}
