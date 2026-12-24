import { DefaultModelRow } from '../DefaultModelRow/DefaultModelRow'
import type { AgentModelsView } from '../deriveAgentModelsView/deriveAgentModelsView'

/**
 * The model that answers project agents' questions about Agent Center by
 * reading its source. Any enabled model can answer.
 */
export function GuideModelRow({ model }: { model: AgentModelsView }) {
  const {
    settings,
    overrideBadge,
    setGuideModel,
    savingGuideModel,
    guideEffort,
    guideEfforts,
    setGuideEffort,
    savingGuideEffort,
  } = model
  const enabledModels = settings.models.filter((candidate) => candidate.enabled)
  const unavailable = enabledModels.length === 0
  return (
    <DefaultModelRow
      title='Ask Agent Center model'
      badges={overrideBadge(['guideModelId', 'guideEffort'])}
      description={
        unavailable
          ? 'Answers questions agents in your projects ask about Agent Center by reading its code. Connect a provider to use it.'
          : 'Answers questions agents in your projects ask about Agent Center by reading its code.'
      }
      modelId={settings.guideModelId}
      models={enabledModels}
      onModelChange={(value) => void setGuideModel(value)}
      modelDisabled={savingGuideModel || unavailable}
      modelAriaLabel='Ask Agent Center model'
      effort={guideEffort}
      efforts={guideEfforts}
      onEffortChange={(value) => void setGuideEffort(value)}
      effortDisabled={savingGuideEffort || unavailable}
      effortAriaLabel='Ask Agent Center effort'
    />
  )
}
