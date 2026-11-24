import useSWR from 'swr'

import type { ProjectConfigView } from '../../schemas/projectConfig.schema'
import {
  deriveProjectSetupIssues,
  type ProjectSetupIssue,
} from '../../lib/projectSetup/projectSetup'
import { apiGet } from '../../utils/api'

type SourceControlStatus = { isRepo: boolean }
type NpmScripts = { scripts: { name: string; command: string }[] }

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
  const config = useSWR<ProjectConfigView>(
    '/api/project/config',
    (path: string) => apiGet<ProjectConfigView>({ path }),
    { shouldRetryOnError: false },
  )
  const source = useSWR<SourceControlStatus>(
    '/api/source-control/status',
    (path: string) => apiGet<SourceControlStatus>({ path }),
    { shouldRetryOnError: false },
  )
  const scripts = useSWR<NpmScripts>(
    '/api/project/npm-scripts',
    (path: string) => apiGet<NpmScripts>({ path }),
    { shouldRetryOnError: false },
  )
  const issues = deriveProjectSetupIssues({
    config: config.data,
    isRepo: source.data?.isRepo,
    scripts: scripts.data?.scripts,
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
