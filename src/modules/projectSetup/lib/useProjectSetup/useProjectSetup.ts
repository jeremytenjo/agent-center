import useSWR from 'swr'

import type { ProjectConfigView } from '@agent-center/schemas/projectConfig.schema'
import {
  deriveProjectSetupIssues,
  type ProjectSetupIssue,
} from '../projectSetup/projectSetup'
import {
  scopedProjectPath,
  useActiveWorkspaceId,
} from '@agent-center/modules/workspace/lib/workspaceScope/workspaceScope'
import { apiGet } from '@agent-center/utils/api/api/api'
import { useHostCapability } from '@agent-center/utils/host/host/hostCapabilities'

type SourceControlStatus = { isRepo: boolean }

/** The Git and configuration checks that determine whether setup is needed. */
export function useProjectSetup(): {
  issues: ProjectSetupIssue[]
  needsSetup: boolean
  loading: boolean
  refresh: () => void
} {
  const workspaceId = useActiveWorkspaceId()
  // Setup is done on the Mac; a host without config and Git access never asks for it.
  const configAccess = useHostCapability('projectConfig.read')
  const gitAccess = useHostCapability('sourceControl.read')
  const checks = configAccess && gitAccess
  const config = useSWR<ProjectConfigView>(
    checks ? scopedProjectPath('/api/project/config', workspaceId) : null,
    (path: string) => apiGet<ProjectConfigView>({ path }),
    { shouldRetryOnError: false },
  )
  const source = useSWR<SourceControlStatus>(
    checks ? scopedProjectPath('/api/project/git-checkout', workspaceId) : null,
    (path: string) => apiGet<SourceControlStatus>({ path }),
    { shouldRetryOnError: false },
  )
  const issues = checks
    ? deriveProjectSetupIssues({ config: config.data, isRepo: source.data?.isRepo })
    : []
  return {
    issues,
    needsSetup: issues.length > 0,
    loading: checks && (!config.data || !source.data),
    refresh: () => {
      void config.mutate()
      void source.mutate()
    },
  }
}
