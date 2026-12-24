import { useState, type MouseEvent } from 'react'

import { Alert, AlertDescription, AlertTitle } from '../../ui/alert'
import { Button } from '../../ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../ui/dialog'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '../../ui/field'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../ui/select'
import { Textarea } from '../../ui/textarea'
import { oneLineDescription } from '../../../utils/features/featureNaming/featureNaming'
import { agentCenterSettingsLink } from '../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { apiPost } from '../../../utils/api/api/api'
import { usePlanningModel } from './usePlanningModel/usePlanningModel'

type CreateFeatureResponse = {
  featureId: string
  planVersion: string
  feature: { id: string; title: string; status: string }
  planning: { started: boolean; error?: string; model?: string; effort?: string }
}

const effortLabel = (value: string): string =>
  value === 'xhigh' ? 'XHigh' : value.charAt(0).toUpperCase() + value.slice(1)

export function NewFeatureDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (featureId: string) => void
}) {
  const planning = usePlanningModel({ open: props.open })
  const { modelId, selectedModel, effectiveEffort } = planning
  const [brief, setBrief] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [created, setCreated] = useState<CreateFeatureResponse | null>(null)

  const reset = (): void => {
    setBrief('')
    setError(null)
    setCreated(null)
    setBusy(false)
  }

  const close = (open: boolean): void => {
    if (!open && busy) return
    if (!open) reset()
    props.onOpenChange(open)
  }

  const openCreated = (featureId: string): void => {
    reset()
    props.onOpenChange(false)
    props.onCreated(featureId)
  }

  const openSettings = (event: MouseEvent<HTMLAnchorElement>): void => {
    if (busy) {
      event.preventDefault()
      return
    }
    close(false)
  }

  const submit = async (): Promise<void> => {
    if (!brief.trim()) {
      setError('Describe what the agent should plan.')
      return
    }
    setBusy(true)
    setError(null)
    setCreated(null)
    try {
      const result = await apiPost<CreateFeatureResponse>({
        path: '/api/features',
        body: {
          brief: brief.trim(),
          ...(modelId ? { model: modelId } : {}),
          ...(selectedModel ? { effort: effectiveEffort } : {}),
          startPlanning: true,
        },
      })
      setCreated(result)
      if (!result.planning.started) return
      openCreated(result.featureId)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={close}>
      <DialogContent className='sm:max-w-xl'>
        <DialogHeader>
          <DialogTitle>Create a feature</DialogTitle>
          <DialogDescription>
            Give the planning agent a brief. It will inspect the repository, name the
            feature from the plan, and write the discovery, requirements, tasks, rubric,
            and evaluations as a draft.
          </DialogDescription>
        </DialogHeader>

        <form
          className='flex flex-col gap-4'
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <FieldGroup className='gap-4'>
            <BriefField brief={brief} setBrief={setBrief} busy={busy} />
          </FieldGroup>
          <PlanningModelFields planning={planning} busy={busy} />
          <PlanningSettingsHint
            needsSetup={Boolean(selectedModel && !selectedModel.ready)}
            onOpenSettings={openSettings}
          />

          {error ? (
            <Alert variant='destructive'>
              <AlertTitle>Could not create the feature</AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          ) : null}

          {created && !created.planning.started ? (
            <PlanningNotStarted
              created={created}
              onOpen={() => openCreated(created.featureId)}
            />
          ) : null}

          <DialogFooter>
            <Button
              type='button'
              variant='ghost'
              onClick={() => close(false)}
              disabled={busy}
            >
              Cancel
            </Button>
            <Button type='submit' disabled={busy || !brief.trim()}>
              {busy ? 'Creating…' : 'Create and start planning'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function BriefField(props: {
  brief: string
  setBrief: (brief: string) => void
  busy: boolean
}) {
  const { brief, setBrief, busy } = props
  return (
    <Field>
      <FieldLabel htmlFor='new-feature-brief'>What should the agent plan?</FieldLabel>
      <Textarea
        id='new-feature-brief'
        value={brief}
        onChange={(event) => setBrief(event.target.value)}
        placeholder='Describe the problem, who it is for, what success looks like, and any constraints or services to use.'
        className='min-h-40'
        maxLength={8000}
        autoFocus
        disabled={busy}
      />
      {brief.trim() ? (
        <FieldDescription>
          Listed as:{' '}
          <span className='text-foreground'>
            {oneLineDescription({ title: '', brief })}
          </span>
        </FieldDescription>
      ) : null}
      <p className='text-xs text-muted-foreground'>
        The agent names the feature from the finished plan; you can rename it later from
        the feature page. It proposes decisions as drafts and never approves the plan.
      </p>
    </Field>
  )
}

function PlanningModelFields(props: {
  planning: ReturnType<typeof usePlanningModel>
  busy: boolean
}) {
  const { busy } = props
  const {
    modelSettings,
    modelId,
    changeModel,
    setEffort,
    enabledModels,
    selectedModel,
    efforts,
    effectiveEffort,
  } = props.planning
  return (
    <FieldGroup className='grid gap-3 sm:grid-cols-[minmax(0,1fr)_120px]'>
      <Field>
        <FieldLabel htmlFor='new-feature-model'>Plan with</FieldLabel>
        <Select
          value={modelId}
          onValueChange={changeModel}
          disabled={busy || !modelSettings}
        >
          <SelectTrigger id='new-feature-model' aria-label='Planning model'>
            <SelectValue placeholder='Default model' />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {enabledModels.map((model) => (
                <SelectItem key={model.id} value={model.id}>
                  {model.label} · {model.providerName}
                  {model.ready ? '' : ' (needs setup)'}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
      <Field>
        <FieldLabel htmlFor='new-feature-effort'>Effort</FieldLabel>
        <Select
          value={effectiveEffort}
          onValueChange={setEffort}
          disabled={busy || !selectedModel}
        >
          <SelectTrigger id='new-feature-effort' aria-label='Planning effort'>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {efforts.map((value) => (
                <SelectItem key={value} value={value}>
                  {effortLabel(value)}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </Field>
    </FieldGroup>
  )
}

function PlanningSettingsHint(props: {
  needsSetup: boolean
  onOpenSettings: (event: MouseEvent<HTMLAnchorElement>) => void
}) {
  const settingsLink = agentCenterSettingsLink()
  const openSettings = props.onOpenSettings
  return props.needsSetup ? (
    <p className='text-xs text-warning'>
      This model needs setup before it can run. Change the model here or finish its
      configuration in{' '}
      <a
        className='underline underline-offset-2'
        href={settingsLink.href}
        target={settingsLink.target}
        rel={settingsLink.target ? 'noreferrer' : undefined}
        onClick={openSettings}
      >
        Agent Center settings
      </a>
      .
    </p>
  ) : (
    <p className='text-xs text-muted-foreground'>
      Defaults come from{' '}
      <a
        className='underline underline-offset-2'
        href={settingsLink.href}
        target={settingsLink.target}
        rel={settingsLink.target ? 'noreferrer' : undefined}
        onClick={openSettings}
      >
        Agent Center settings
      </a>
      . Change them there for every new feature.
    </p>
  )
}

function PlanningNotStarted(props: {
  created: CreateFeatureResponse
  onOpen: () => void
}) {
  const { created } = props
  return (
    <Alert variant='warning'>
      <Alert variant='warning'>
        <AlertTitle>Feature created, but planning did not start</AlertTitle>
        <AlertDescription>
          <div className='flex flex-col gap-2'>
            <span>
              {created.planning.error ?? 'The planning agent is not available.'}
            </span>
            <span>
              Open the feature and use the Agent Center composer to start the plan, or fix
              the agent model in settings and try again.
            </span>
            <Button
              type='button'
              size='sm'
              variant='outline'
              className='w-fit'
              onClick={props.onOpen}
            >
              Open {created.feature.title}
            </Button>
          </div>
        </AlertDescription>
      </Alert>
    </Alert>
  )
}
