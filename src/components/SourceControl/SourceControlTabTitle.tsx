import { useCallback, useEffect, useRef, useState } from 'react'
import useSWRSubscription from 'swr/subscription'
import { CodeIcon } from 'lucide-react'

import { Badge } from '../ui/Ui'
import { useTabAccessibleName } from '../DockableWorkspace/tabAccessibleName/tabAccessibleName'
import { apiGet } from '../../utils/api'
import {
  scopedProjectPath,
  useActiveWorkspaceId,
} from '../../lib/workspaceScope/workspaceScope'
import {
  SOURCE_CONTROL_CHANGES_KEY,
  subscribeSourceControlChanges,
} from '../../lib/sourceControl/sourceControlEvents'
import {
  PROJECT_FILE_CHANGES_KEY,
  subscribeProjectFileChanges,
} from '../../lib/workspaceProjectFile/workspaceProjectFile'

type StatusSummary = { isRepo: boolean; changedFiles: number }

/** Source Code tab label with the active workspace's uncommitted file count. */
export function SourceControlTabTitle() {
  const workspaceId = useActiveWorkspaceId()
  const [changed, setChanged] = useState(0)
  const requestId = useRef(0)
  const { data: fileChanges } = useSWRSubscription(
    PROJECT_FILE_CHANGES_KEY,
    subscribeProjectFileChanges,
  )
  const { data: sourceControlRevision } = useSWRSubscription(
    SOURCE_CONTROL_CHANGES_KEY,
    subscribeSourceControlChanges,
  )

  const load = useCallback(async (): Promise<void> => {
    const id = ++requestId.current
    try {
      const status = await apiGet<StatusSummary>({
        path: scopedProjectPath('/api/source-control/status', workspaceId),
      })
      if (id === requestId.current) setChanged(status.isRepo ? status.changedFiles : 0)
    } catch {
      /* Keep the previous count if the status request fails. */
    }
  }, [workspaceId])

  useEffect(() => {
    void load()
  }, [load, fileChanges, sourceControlRevision])

  useEffect(() => {
    const refresh = (): void => void load()
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [load])

  const changedText = `${changed} uncommitted file${changed === 1 ? '' : 's'}`
  useTabAccessibleName({ name: changed > 0 ? `Source Code ${changedText}` : null })

  return (
    <span className='inline-flex items-center gap-2'>
      <CodeIcon aria-hidden='true' className='size-3.5' />
      Source Code
      {changed > 0 ? (
        <Badge
          tone='warn'
          className='h-4 min-w-4 px-1 text-[10px] tabular-nums'
          title={changedText}
        >
          {` ${changed}`}
        </Badge>
      ) : null}
    </span>
  )
}
