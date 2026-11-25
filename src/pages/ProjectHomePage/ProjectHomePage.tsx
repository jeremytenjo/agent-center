import { useState } from 'react'

import { NewFeatureDialog } from '../../components/NewFeatureDialog/NewFeatureDialog'
import { ProjectHeader } from '../../components/ProjectHeader/ProjectHeader'
import { ProjectShell } from '../../components/ProjectShell/ProjectShell'
import { FeaturesListPage } from '../FeaturesListPage/FeaturesListPage'
import type { FeatureSummaryView } from '../../core/presentation/buildFeatureViews/buildFeatureViews'

export function ProjectHomePage(props: {
  onProjects: () => void
  onWorkspace: () => void
  onSettings: () => void
  onFeature: (featureId: string) => void
  onOpenFeature: (featureId: string, status: FeatureSummaryView['status']) => void
  refreshKey?: number
}) {
  const [createOpen, setCreateOpen] = useState(false)
  return (
    <ProjectShell
      scroll
      onCreateFeature={() => setCreateOpen(true)}
      header={
        <ProjectHeader
          current='workspace'
          onProjects={props.onProjects}
          onHome={props.onWorkspace}
          onNewFeature={() => setCreateOpen(true)}
          onSettings={props.onSettings}
        />
      }
    >
      <main className='flex w-full min-w-0 flex-1 flex-col gap-7 px-6 py-10'>
        <FeaturesListPage
          embedded
          {...(props.refreshKey !== undefined ? { refreshKey: props.refreshKey } : {})}
          onCreateFeature={() => setCreateOpen(true)}
          onOpenFeature={props.onOpenFeature}
        />
      </main>
      <NewFeatureDialog
        open={createOpen}
        onOpenChange={setCreateOpen}
        onCreated={props.onFeature}
      />
    </ProjectShell>
  )
}
