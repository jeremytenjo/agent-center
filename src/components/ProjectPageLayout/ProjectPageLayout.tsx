import type { ReactNode } from 'react'

import { ProjectHeader } from '../ProjectHeader/ProjectHeader'
import { ProjectSetupSidebar } from '../ProjectSetup/ProjectSetupSidebar'

/** Full-height shell shared by the project home and its sub pages. */
export function ProjectPageLayout(props: {
  current: 'workspace' | 'settings'
  onProjects: () => void
  onHome: () => void
  onNewFeature: () => void
  onSettings: () => void
  children: ReactNode
}) {
  return (
    <div className='flex h-screen min-h-0 overflow-hidden bg-background text-foreground'>
      <ProjectSetupSidebar />
      <div className='flex min-h-0 min-w-0 flex-1 flex-col'>
        <div className='shrink-0'>
          <ProjectHeader
            current={props.current}
            onProjects={props.onProjects}
            onHome={props.onHome}
            onNewFeature={props.onNewFeature}
            onSettings={props.onSettings}
          />
        </div>
        <div
          data-project-scroll
          className='min-h-0 flex-1 overflow-y-auto overscroll-contain'
        >
          {props.children}
        </div>
      </div>
    </div>
  )
}
