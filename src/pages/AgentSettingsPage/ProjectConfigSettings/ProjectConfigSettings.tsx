import { Alert, AlertDescription, AlertTitle } from '../../../components/ui/alert'
import { ProjectLogoSettings } from '../ProjectLogoSettings/ProjectLogoSettings'
import { ProjectConfigSkeleton } from './ProjectConfigSkeleton/ProjectConfigSkeleton'
import { configSaveErrorSection } from './projectConfigForm/projectConfigForm'
import { AutonomyConfigCard } from './AutonomyConfigCard/AutonomyConfigCard'
import { useProjectConfigForm } from './useProjectConfigForm/useProjectConfigForm'
import {
  ConfigNotices,
  ConfigSaveBar,
  FeaturesConfigCard,
  PreviewConfigCard,
  WorkspacesConfigCard,
} from './ProjectConfigCards/ProjectConfigCards'

export function ProjectConfigSettings() {
  const config = useProjectConfigForm()
  const { data, error, isLoading, form, setField, saving, actionError } = config
  if (isLoading && !data) return <ProjectConfigSkeleton />

  const saveErrorSection = actionError ? configSaveErrorSection(actionError) : null
  const showSaveErrorInPreview =
    actionError && (saveErrorSection === 'preview' || saveErrorSection === 'general')

  return (
    <div className='flex flex-col gap-4 pb-28'>
      {error ? (
        <Alert variant='destructive'>
          <AlertTitle>Could not load project configuration</AlertTitle>
          <AlertDescription>{String(error)}</AlertDescription>
        </Alert>
      ) : null}
      <ProjectLogoSettings
        logoPath={form.logoPath}
        onLogoPathChange={(value) => setField('logoPath', value)}
        disabled={Boolean(data?.diagnostics.length) || saving}
        saveError={saveErrorSection === 'project' ? actionError : undefined}
      />
      <PreviewConfigCard
        form={form}
        setField={setField}
        file={data?.file}
        defaultPort={config.defaultPort}
        npmScripts={config.npmScripts?.scripts}
        saveError={showSaveErrorInPreview ? actionError : undefined}
      />

      <FeaturesConfigCard
        form={form}
        setField={setField}
        saveError={saveErrorSection === 'features' ? actionError : undefined}
      />

      <AutonomyConfigCard
        autonomy={data?.config.features.autonomy}
        disabled={Boolean(data?.diagnostics.length)}
        onSaved={config.refresh}
      />

      <WorkspacesConfigCard
        form={form}
        setField={setField}
        saveError={saveErrorSection === 'workspaces' ? actionError : undefined}
      />

      <ConfigSaveBar
        actionError={actionError}
        dirty={config.dirty}
        saving={saving}
        save={config.save}
      />

      <ConfigNotices data={data} />
    </div>
  )
}
