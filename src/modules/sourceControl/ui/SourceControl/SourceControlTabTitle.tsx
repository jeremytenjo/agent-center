import { useCallback, useEffect, useRef, useState } from 'react'
import useSWRSubscription from 'swr/subscription'
import { CodeIcon } from 'lucide-react'
import { PanelTitle } from '@agent-center/components/ui/PanelTitle/PanelTitle'

import { Badge } from '@agent-center/components/ui/Ui'
import { useTabAccessibleName } from '@agent-center/utils/lib/tabAccessibleName/tabAccessibleName'
import { apiGet } from '@agent-center/utils/api/api/api'
import {
  scopedProjectPath,
  useActiveWorkspaceId,
} from '@agent-center/modules/workspace/lib/workspaceScope/workspaceScope'
import {
  PROJECT_FILE_CHANGES_KEY,
  subscribeProjectFileChanges,
} from '@agent-center/modules/workspace/lib/workspaceProjectFile/workspaceProjectFile'
import {
  SOURCE_CONTROL_CHANGES_KEY,
  subscribeSourceControlChanges,
} from '../../lib/sourceControl/sourceControlEvents'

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
    <PanelTitle icon={CodeIcon} label='Source Code'>
      {changed > 0 ? (
        <Badge
          tone='warn'
          className='h-4 min-w-4 px-1 text-[10px] tabular-nums'
          title={changedText}
        >
          {` ${changed}`}
        </Badge>
      ) : null}
    </PanelTitle>
  )
}
