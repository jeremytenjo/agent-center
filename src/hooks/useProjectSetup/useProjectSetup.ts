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
type NpmScripts = {
  hasPackageJson?: boolean
  scripts: { name: string; command: string }[]
}

/**
 * The checks that keep an Agent Center project from planning, previewing, or
 * opening a setup chat. Any issue makes the setup agent available.
 */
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
  const scripts = useSWR<NpmScripts>(
    scopedProjectPath('/api/project/npm-scripts', workspaceId),
    (path: string) => apiGet<NpmScripts>({ path }),
    { shouldRetryOnError: false },
  )
  const issues = deriveProjectSetupIssues({
    config: config.data,
    isRepo: source.data?.isRepo,
    scripts: scripts.data?.scripts,
    hasPackageJson: scripts.data?.hasPackageJson,
  })
  return {
    issues,
    needsSetup: issues.length > 0,
    loading: !config.data || !source.data || !scripts.data,
    refresh: () => {
      void config.mutate()
      void source.mutate()
      void scripts.mutate()
    },
  }
}
