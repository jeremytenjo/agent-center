import useSWR from 'swr'

import type { ProjectConfigView } from '../../schemas/projectConfig.schema'
import {
  deriveProjectSetupIssues,
  type ProjectSetupIssue,
} from '../../lib/projectSetup/projectSetup'
import {
  scopedProjectPath,
  useActiveWorkspaceId,
} from '../../lib/workspaceScope/workspaceScope'
import { apiGet } from '../../utils/api'

type SourceControlStatus = { isRepo: boolean }

/** The Git and configuration checks that determine whether setup is needed. */
export function useProjectSetup(): {
  issues: ProjectSetupIssue[]
  needsSetup: boolean
  loading: boolean
  refresh: () => void
} {
  const workspaceId = useActiveWorkspaceId()
  const config = useSWR<ProjectConfigView>(
    scopedProjectPath('/api/project/config', workspaceId),
    (path: string) => apiGet<ProjectConfigView>({ path }),
    { shouldRetryOnError: false },
  )
  const source = useSWR<SourceControlStatus>(
    scopedProjectPath('/api/project/git-checkout', workspaceId),
    (path: string) => apiGet<SourceControlStatus>({ path }),
    { shouldRetryOnError: false },
  )
  const issues = deriveProjectSetupIssues({
    config: config.data,
    isRepo: source.data?.isRepo,
  })
  return {
    issues,
    needsSetup: issues.length > 0,
    loading: !config.data || !source.data,
    refresh: () => {
      void config.mutate()
      void source.mutate()
    },
  }
}
