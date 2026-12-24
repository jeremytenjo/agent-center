import { Button } from '../../../components/ui/button'
import { DefaultModelRow } from '../DefaultModelRow/DefaultModelRow'
import { GuideModelRow } from '../GuideModelRow/GuideModelRow'
import type { AgentModelsView } from '../deriveAgentModelsView/deriveAgentModelsView'

export function DefaultsSection({ model }: { model: AgentModelsView }) {
  const {
    scope,
    inheritsDefaults,
    overriddenDefaults,
    inheritedFrom,
    resettingDefaults,
    resetDefaults,
    overrideBadge,
    defaultUsedEverywhere,
    applyingDefault,
    applyDefaultEverywhere,
    settings,
    setGlobalDefault,
    savingGlobalDefault,
    globalEffort,
    globalEfforts,
    setGlobalEffort,
    savingGlobalEffort,
    setPlanningModel,
    savingPlanningModel,
    planningEffort,
    planningEfforts,
    setPlanningEffort,
    savingPlanningEffort,
    setCommitMessageModel,
    savingCommitModel,
    commitEffort,
    commitEfforts,
    setCommitMessageEffort,
    savingCommitEffort,
  } = model
  return (
    <>
      <div className='flex flex-col gap-1'>
        <h2 className='text-lg font-semibold tracking-tight'>Defaults</h2>
        <p className='text-sm text-foreground/75'>
          {scope === 'global'
            ? 'Defaults for projects using Agent Center accounts. Projects can override any of these.'
            : 'Defaults used by new agents, feature planning, commit messages, and Ask Agent Center.'}
        </p>
      </div>
      {inheritsDefaults ? (
        <div className='flex flex-wrap items-center justify-between gap-3 rounded-xl bg-secondary/50 px-4 py-3'>
          <p className='text-xs text-pretty text-foreground/75'>
            {overriddenDefaults.size === 0
              ? `This project uses the ${inheritedFrom} defaults. Changing one here overrides it for this project only.`
              : `This project overrides ${overriddenDefaults.size} of the ${inheritedFrom} defaults. The rest follow the ${inheritedFrom} settings.`}
          </p>
          {overriddenDefaults.size > 0 ? (
            <Button
              size='sm'
              variant='outline'
              disabled={resettingDefaults}
              onClick={() => void resetDefaults()}
            >
              {resettingDefaults
                ? 'Resetting…'
                : inheritedFrom === 'Agent Center'
                  ? 'Reset to Agent Center Defaults'
                  : 'Reset to Shared Defaults'}
            </Button>
          ) : null}
        </div>
      ) : null}
      <DefaultModelRow
        title={scope === 'global' ? 'Agent Center default' : 'Project default'}
        badges={overrideBadge(['defaultModelId', 'defaultEffort'])}
        description='Used for new agents and tasks that do not choose a provider-specific model or effort.'
        footer={
          defaultUsedEverywhere ? (
            <p className='text-xs text-foreground/70'>
              Used for every agent type, feature planning, and commit messages.
            </p>
          ) : (
            <Button
              type='button'
              size='sm'
              variant='outline'
              disabled={applyingDefault}
              onClick={() => void applyDefaultEverywhere()}
            >
              {applyingDefault ? 'Applying…' : 'Use for everything'}
            </Button>
          )
        }
        modelId={settings.defaultModelId}
        models={settings.models.filter((model) => model.enabled)}
        onModelChange={(value) => void setGlobalDefault(value)}
        modelDisabled={savingGlobalDefault}
        modelAriaLabel={`${scope === 'global' ? 'Agent Center' : 'Project'} default model`}
        effort={globalEffort}
        efforts={globalEfforts}
        onEffortChange={(value) => void setGlobalEffort(value)}
        effortDisabled={savingGlobalEffort}
        effortAriaLabel={`${scope === 'global' ? 'Agent Center' : 'Project'} default effort`}
      />
      <DefaultModelRow
        title='Create feature model'
        badges={overrideBadge(['planningModelId', 'planningEffort'])}
        description='Used by the planning agent when you create a feature. You can still choose another model in the create dialog.'
        modelId={settings.planningModelId}
        models={settings.models.filter((model) => model.enabled)}
        onModelChange={(value) => void setPlanningModel(value)}
        modelDisabled={savingPlanningModel}
        modelAriaLabel='Create feature model'
        effort={planningEffort}
        efforts={planningEfforts}
        onEffortChange={(value) => void setPlanningEffort(value)}
        effortDisabled={savingPlanningEffort}
        effortAriaLabel='Create feature effort'
      />
      <DefaultModelRow
        title='Commit message model'
        badges={overrideBadge(['commitMessageModelId', 'commitMessageEffort'])}
        description='Model and effort used for all AI-generated commit messages.'
        modelId={settings.commitMessageModelId}
        models={settings.models.filter((model) => model.enabled)}
        onModelChange={(value) => void setCommitMessageModel(value)}
        modelDisabled={savingCommitModel}
        modelAriaLabel='Commit message model'
        effort={commitEffort}
        efforts={commitEfforts}
        onEffortChange={(value) => void setCommitMessageEffort(value)}
        effortDisabled={savingCommitEffort}
        effortAriaLabel='Commit message effort'
      />
      <GuideModelRow model={model} />
    </>
  )
}
