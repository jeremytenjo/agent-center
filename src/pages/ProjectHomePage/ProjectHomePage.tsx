import { useState } from 'react'

import { NewFeatureDialog } from '../../components/NewFeatureDialog/NewFeatureDialog'
import { ProjectHeader } from '../../components/ProjectHeader/ProjectHeader'
import { ProjectSetupBanner } from '../../components/ProjectSetup/ProjectSetupBanner'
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
    <div className='min-h-screen bg-background text-foreground'>
      <ProjectHeader
        current='workspace'
        onProjects={props.onProjects}
        onHome={props.onWorkspace}
        onNewFeature={() => setCreateOpen(true)}
        onSettings={props.onSettings}
      />
      <main className='flex w-full flex-col gap-7 px-6 py-10'>
        <ProjectSetupBanner />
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
    </div>
  )
}
