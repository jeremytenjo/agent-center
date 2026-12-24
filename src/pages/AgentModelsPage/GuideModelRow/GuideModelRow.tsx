import { DefaultModelRow } from '../DefaultModelRow/DefaultModelRow'
import type { AgentModelsView } from '../deriveAgentModelsView/deriveAgentModelsView'

/**
 * The model that answers project agents' questions about Agent Center. It runs
 * Claude Code over the Agent Center source, so it offers only Claude models.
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
  const claudeModels = settings.models.filter(
    (candidate) => candidate.enabled && candidate.runtime === 'claude',
  )
  const unavailable = claudeModels.length === 0
  return (
    <DefaultModelRow
      title='Ask Agent Center model'
      badges={overrideBadge(['guideModelId', 'guideEffort'])}
      description={
        unavailable
          ? 'Answers questions agents in your projects ask about Agent Center by reading its code. Connect Claude to use it.'
          : 'Answers questions agents in your projects ask about Agent Center by reading its code. Runs on Claude Code.'
      }
      modelId={settings.guideModelId}
      models={claudeModels}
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
