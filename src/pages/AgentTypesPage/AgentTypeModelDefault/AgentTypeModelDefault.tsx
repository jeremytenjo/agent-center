import { useId, useState } from 'react'
import { Field, FieldLabel } from '../../../components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/ui/select'
import { agentTypeStartModel } from '../../../modules/providers/core/agentTypeStartModel/agentTypeStartModel'
import { capitalizeName } from '../../../utils/lib/formatName/formatName'
import type { AgentModelSettingsView } from '../../../schemas/agentModel.schema'
import type { AgentType } from '../../../schemas/agentType.schema'
import { apiPost } from '../../../utils/api/api/api'
import { effortDisplay } from '../../AgentModelsPage/agentModelsForm'
import {
  ModelFallbackList,
  type ModelFallback,
} from '../../../modules/providers/ui/ModelFallbackList/ModelFallbackList'

/**
 * The model and effort a new conversation of this type starts with. A change
 * saves a settings default for the type without editing the type itself.
 */
export function AgentTypeModelDefault(props: {
  type: AgentType
  settings: AgentModelSettingsView
  onSaved: () => void
  onError: (message: string) => void
}) {
  const id = useId()
  const [saving, setSaving] = useState(false)
  const name = capitalizeName(props.type.name)
  // Resolved by the same rule the server uses to start a conversation.
  const { modelId, effort } = agentTypeStartModel({
    settings: props.settings,
    type: props.type,
  }).start
  const models = props.settings.models.filter((model) => model.enabled)
  const model = props.settings.models.find((candidate) => candidate.id === modelId)
  const efforts = model?.efforts?.length ? model.efforts : ['low', 'medium', 'high']

  const post = async (path: string, body: object): Promise<void> => {
    setSaving(true)
    try {
      await apiPost<AgentModelSettingsView>({
        path,
        body: { typeId: props.type.id, ...body },
      })
      window.dispatchEvent(new Event('agent-models-changed'))
      props.onSaved()
    } catch (failure) {
      props.onError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSaving(false)
    }
  }
  const save = (patch: { modelId?: string; effort?: string }) =>
    post('/api/agent-models/type-default', patch)
  const saveFallbacks = (fallbacks: ModelFallback[]) =>
    post('/api/agent-models/type-fallbacks', { fallbacks })
  const fallbacks = props.settings.typeFallbacks?.[props.type.id] ?? []

  return (
    <div className='flex flex-col gap-3'>
      <div className='@container flex flex-wrap items-end gap-4'>
        <Field className='w-full gap-1.5 @[480px]:w-56'>
          <FieldLabel
            htmlFor={`${id}-model`}
            className='text-xs font-normal text-foreground/70'
          >
            Model
          </FieldLabel>
          <Select
            value={modelId}
            onValueChange={(next) => void save({ modelId: next })}
            disabled={saving}
          >
            <SelectTrigger
              id={`${id}-model`}
              size='sm'
              className='w-full bg-background/60'
              aria-label={`${name} default model`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {models.map((candidate) => (
                <SelectItem key={candidate.id} value={candidate.id}>
                  {candidate.label}
                  <span className='ml-auto text-xs text-foreground/65'>
                    {candidate.providerName}
                  </span>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field className='w-32 gap-1.5'>
          <FieldLabel
            htmlFor={`${id}-effort`}
            className='text-xs font-normal text-foreground/70'
          >
            Effort
          </FieldLabel>
          <Select
            value={effort}
            onValueChange={(next) => void save({ effort: next })}
            disabled={saving}
          >
            <SelectTrigger
              id={`${id}-effort`}
              size='sm'
              className='w-full bg-background/60'
              aria-label={`${name} default effort`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {efforts.map((candidate) => (
                <SelectItem key={candidate} value={candidate}>
                  {effortDisplay(candidate)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
      </div>
      <ModelFallbackList
        label='Fallback models'
        description={`When ${name} runs out of credits or hits a usage limit, the conversation moves to the first of these that can run and stays on it.`}
        models={models}
        primaryModelId={modelId}
        value={fallbacks}
        disabled={saving}
        onChange={(next) => void saveFallbacks(next)}
      />
    </div>
  )
}
