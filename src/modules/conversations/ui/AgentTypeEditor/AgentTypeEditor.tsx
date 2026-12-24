import { useEffect, useState } from 'react'
import { ShieldAlertIcon } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '../../../../components/ui/alert'
import { Button } from '../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { Field, FieldLabel } from '../../../../components/ui/field'
import { Input } from '../../../../components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../../components/ui/select'
import { Textarea } from '../../../../components/ui/textarea'
import type { AgentModelSummary } from '../../../../schemas/agentModel.schema'
import type { AgentType } from '../../../../schemas/agentType.schema'
import { apiPost, apiUrl } from '../../../../utils/api/api/api'

export type AgentTypeEditorProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  type: AgentType | null
  models: AgentModelSummary[]
  onSaved: () => void
}

type AgentTypeForm = {
  name: string
  description: string
  systemPrompt: string
  defaultModelId: string
  defaultEffort: string
}

const defaultEfforts = ['low', 'medium', 'high']

const effortsFor = (model: AgentModelSummary | undefined): string[] =>
  model?.efforts?.length ? model.efforts : defaultEfforts

const preferredEffort = (model: AgentModelSummary | undefined): string => {
  const efforts = effortsFor(model)
  if (model?.defaultEffort && efforts.includes(model.defaultEffort))
    return model.defaultEffort
  return efforts.includes('medium') ? 'medium' : efforts[0]
}

const effortLabel = (value: string): string =>
  `${value.charAt(0).toUpperCase()}${value.slice(1)}`

const emptyForm = (models: AgentModelSummary[]): AgentTypeForm => ({
  name: '',
  description: '',
  systemPrompt: '',
  defaultModelId: models[0]?.id ?? '',
  defaultEffort: preferredEffort(models[0]),
})

const formFor = (type: AgentType): AgentTypeForm => ({
  name: type.name,
  description: type.description,
  systemPrompt: type.systemPrompt,
  defaultModelId: type.defaultModelId,
  defaultEffort: type.defaultEffort,
})

const errorMessage = async (response: Response): Promise<string> => {
  const text = await response.text().catch(() => '')
  try {
    const parsed = JSON.parse(text) as { error?: { message?: string } }
    return parsed.error?.message ?? `${response.status} ${response.statusText}`
  } catch {
    return text || `${response.status} ${response.statusText}`
  }
}

async function patchAgentType(props: { id: string; body: unknown }): Promise<void> {
  const response = await fetch(
    apiUrl(`/api/agent-types/${encodeURIComponent(props.id)}`),
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(props.body),
    },
  )
  if (!response.ok) throw new Error(await errorMessage(response))
}

/** The model a new conversation of this type starts with, and its effort. */
function ModelAndEffortFields(props: {
  models: AgentModelSummary[]
  modelId: string
  effort: string
  efforts: string[]
  onModelChange: (modelId: string) => void
  onEffortChange: (effort: string) => void
}) {
  return (
    <div className='grid gap-4 sm:grid-cols-2'>
      <Field>
        <FieldLabel htmlFor='agent-type-model'>Default model</FieldLabel>
        <Select value={props.modelId} onValueChange={props.onModelChange}>
          <SelectTrigger id='agent-type-model' className='w-full'>
            <SelectValue placeholder='Choose a model' />
          </SelectTrigger>
          <SelectContent>
            {props.models.map((model) => (
              <SelectItem key={model.id} value={model.id}>
                <span>{model.label}</span>
                {model.enabled ? null : (
                  <span className='ml-auto text-xs text-muted-foreground'>Hidden</span>
                )}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>

      <Field>
        <FieldLabel htmlFor='agent-type-effort'>Default effort</FieldLabel>
        <Select value={props.effort} onValueChange={props.onEffortChange}>
          <SelectTrigger id='agent-type-effort' className='w-full'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {props.efforts.map((effort) => (
              <SelectItem key={effort} value={effort}>
                {effortLabel(effort)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </div>
  )
}

function PromptBoundaryNotice() {
  return (
    <Alert variant='warning'>
      <ShieldAlertIcon aria-hidden='true' />
      <AlertTitle>The prompt is configuration, not a security boundary</AlertTitle>
      <AlertDescription>
        Conversations from this type run at the repository root with the normal shell and
        file tools. The prompt cannot restrict which files the agent can read or write.
      </AlertDescription>
    </Alert>
  )
}

/**
 * Typed editor for one custom agent type. The prompt is configuration, not a
 * security boundary, and the dialog says so before it is saved.
 */
export function AgentTypeEditor(props: AgentTypeEditorProps) {
  const [form, setForm] = useState<AgentTypeForm>(() => emptyForm(props.models))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!props.open) return
    setForm(props.type ? formFor(props.type) : emptyForm(props.models))
    setError(null)
    setSaving(false)
  }, [props.open, props.type, props.models])

  const selectedModel = props.models.find((model) => model.id === form.defaultModelId)
  const efforts = effortsFor(selectedModel)
  const canSave =
    Boolean(form.name.trim()) &&
    Boolean(form.systemPrompt.trim()) &&
    Boolean(form.defaultModelId) &&
    efforts.includes(form.defaultEffort) &&
    !saving

  const updateModel = (modelId: string): void => {
    const model = props.models.find((candidate) => candidate.id === modelId)
    const nextEfforts = effortsFor(model)
    const effort = nextEfforts.includes(form.defaultEffort)
      ? form.defaultEffort
      : preferredEffort(model)
    setForm({ ...form, defaultModelId: modelId, defaultEffort: effort })
  }

  const save = async (): Promise<void> => {
    if (!canSave) return
    setSaving(true)
    setError(null)
    const body = {
      name: form.name.trim(),
      description: form.description.trim(),
      systemPrompt: form.systemPrompt.trim(),
      defaultModelId: form.defaultModelId,
      defaultEffort: form.defaultEffort,
    }
    try {
      if (props.type) await patchAgentType({ id: props.type.id, body })
      else await apiPost({ path: '/api/agent-types', body })
      props.onSaved()
      props.onOpenChange(false)
    } catch (saveError) {
      setError(
        saveError instanceof Error ? saveError.message : 'Could not save the agent type.',
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className='max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-lg'>
        <DialogHeader>
          <DialogTitle>{props.type ? 'Edit agent type' : 'New agent type'}</DialogTitle>
          <DialogDescription>
            Save a reusable prompt with a default model and effort. New conversations use
            these values; existing conversations keep the values they started with.
          </DialogDescription>
        </DialogHeader>

        <div className='flex flex-col gap-4'>
          <Field>
            <FieldLabel htmlFor='agent-type-name'>Name</FieldLabel>
            <Input
              id='agent-type-name'
              className='border-input bg-background'
              value={form.name}
              placeholder='Release notes'
              maxLength={80}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
            />
          </Field>

          <Field>
            <FieldLabel htmlFor='agent-type-description'>Description</FieldLabel>
            <Input
              id='agent-type-description'
              className='border-input bg-background'
              value={form.description}
              placeholder='What this agent is for'
              maxLength={400}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </Field>

          <Field>
            <FieldLabel htmlFor='agent-type-prompt'>System prompt</FieldLabel>
            <Textarea
              id='agent-type-prompt'
              className='min-h-40 border-input bg-background font-mono text-xs'
              value={form.systemPrompt}
              placeholder='You are a release notes agent. Read recent commits and write concise, grouped release notes.'
              maxLength={40_000}
              onChange={(event) => setForm({ ...form, systemPrompt: event.target.value })}
            />
            <span className='text-xs text-muted-foreground'>
              The prompt is sent with every message in conversations started from this
              type.
            </span>
          </Field>

          <ModelAndEffortFields
            models={props.models}
            modelId={form.defaultModelId}
            effort={form.defaultEffort}
            efforts={efforts}
            onModelChange={updateModel}
            onEffortChange={(effort) => setForm({ ...form, defaultEffort: effort })}
          />

          {props.models.length === 0 ? (
            <p role='alert' className='text-sm text-destructive'>
              Configure an enabled model in Agent Center settings before creating an agent
              type.
            </p>
          ) : null}

          <PromptBoundaryNotice />

          {error ? (
            <p role='alert' className='text-sm text-destructive'>
              {error}
            </p>
          ) : null}
        </div>

        <DialogFooter>
          <Button
            variant='outline'
            onClick={() => props.onOpenChange(false)}
            disabled={saving}
          >
            Cancel
          </Button>
          <Button onClick={() => void save()} disabled={!canSave}>
            {saving ? 'Saving…' : props.type ? 'Save changes' : 'Create type'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
