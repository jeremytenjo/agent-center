import { useState } from 'react'
import useSWR from 'swr'
import {
  PanelTabList,
  PanelTabTrigger,
} from '@agent-center/components/ui/PanelTab/PanelTab'
import { Tabs, TabsContent } from '../../../components/ui/tabs'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/ui/select'
import {
  debugProjectListSchema,
  debugSectionSchema,
  type DebugSection,
} from '../../../schemas/debug.schema'
import { withAgentCenterParams } from '@agent-center/utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { apiGet } from '@agent-center/utils/api/api/api'
import { DebugSectionView } from './DebugSectionView/DebugSectionView'

const DEBUG_SECTIONS: { id: DebugSection; label: string }[] = [
  { id: 'overview', label: 'System overview' },
  { id: 'project-servers', label: 'Project servers' },
  { id: 'agent-processes', label: 'Agent processes' },
  { id: 'terminal-processes', label: 'Terminal processes' },
  { id: 'background-jobs', label: 'Background jobs' },
  { id: 'network', label: 'Network' },
  { id: 'database', label: 'Database' },
  { id: 'logs', label: 'Logs' },
  { id: 'worktrees', label: 'Worktrees' },
  { id: 'app-updates', label: 'App updates' },
]

/** Shared diagnostics for the host and each running project server. */
export function DebugSettings(props: {
  section: DebugSection
  onSectionChange?: (section: DebugSection) => void
}) {
  const [projectId, setProjectId] = useState('current')
  const { data } = useSWR(
    '/api/debug/projects',
    (path: string) => apiGet({ path, schema: debugProjectListSchema }),
    { refreshInterval: 10000, shouldRetryOnError: false },
  )
  const selected = data?.projects.find((project) => project.id === projectId)
  const scope = selected ? projectId : 'current'
  return (
    <Tabs
      value={props.section}
      onValueChange={(value) => {
        const section = debugSectionSchema.safeParse(value)
        if (!section.success) return
        if (props.onSectionChange) {
          props.onSectionChange(section.data)
          return
        }
        window.location.hash = withAgentCenterParams(`#/settings/debug/${section.data}`)
      }}
      className='min-w-0 gap-4'
    >
      <PanelTabList animated aria-label='Debug settings'>
        {DEBUG_SECTIONS.map((section) => (
          <PanelTabTrigger key={section.id} value={section.id} className='px-2.5'>
            {section.label}
          </PanelTabTrigger>
        ))}
      </PanelTabList>
      {data && data.projects.length > 0 && (
        <div className='flex flex-wrap items-center gap-2'>
          <span className='text-sm text-muted-foreground'>Inspect</span>
          <Select value={scope} onValueChange={setProjectId}>
            <SelectTrigger aria-label='Debug project' className='w-full sm:w-64'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value='current'>Current project</SelectItem>
              {data.projects.map((project) => (
                <SelectItem key={project.id} value={project.id}>
                  {project.name} · {project.port}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      {DEBUG_SECTIONS.map((section) => (
        <TabsContent
          key={section.id}
          value={section.id}
          className='flex min-w-0 flex-col gap-4'
        >
          <DebugSectionView
            key={`${section.id}:${scope}`}
            section={section.id}
            label={section.label}
            projectId={scope}
          />
        </TabsContent>
      ))}
    </Tabs>
  )
}
