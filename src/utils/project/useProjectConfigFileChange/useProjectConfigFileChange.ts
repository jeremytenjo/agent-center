import { useEffect, useRef } from 'react'
import useSWRSubscription from 'swr/subscription'

import {
  PROJECT_FILE_CHANGES_KEY,
  sameProjectRelativePath,
  subscribeProjectFileChanges,
} from '@agent-center/modules/workspace/lib/workspaceProjectFile/workspaceProjectFile'

/** Revalidates project settings when the on-disk config file changes elsewhere. */
export function useProjectConfigFileChange(
  configFile: string | null | undefined,
  onChanged: () => void,
): void {
  const { data: changedFiles } = useSWRSubscription(
    PROJECT_FILE_CHANGES_KEY,
    subscribeProjectFileChanges,
  )
  const onChangedRef = useRef(onChanged)
  onChangedRef.current = onChanged
  const file = configFile ?? 'agent-center.config.ts'
  useEffect(() => {
    if (!changedFiles?.paths.some((path) => sameProjectRelativePath(path, file))) return
    onChangedRef.current()
  }, [changedFiles, file])
}
