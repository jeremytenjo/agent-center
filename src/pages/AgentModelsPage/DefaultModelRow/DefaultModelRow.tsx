import { useId } from 'react'
import { Field, FieldLabel } from '../../../components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/ui/select'
import type { AgentModelSummary } from '../../../schemas/agentModel.schema'
import { effortDisplay } from '../agentModelsForm'

export function DefaultModelRow(props: {
  title: string
  badges?: React.ReactNode
  description: string
  modelId: string
  models: Pick<AgentModelSummary, 'id' | 'label' | 'providerName'>[]
  onModelChange: (modelId: string) => void
  modelDisabled?: boolean
  modelAriaLabel: string
  effort: string
  efforts: string[]
  onEffortChange: (effort: string) => void
  effortDisabled?: boolean
  effortAriaLabel: string
  footer?: React.ReactNode
}) {
  const id = useId()
  return (
    <div className='@container'>
      <div className='flex flex-col gap-4 rounded-xl border border-border/60 bg-card px-4 py-3 @[640px]:flex-row @[640px]:items-center @[640px]:gap-5'>
        <div className='flex min-w-0 flex-1 flex-col gap-1'>
          <div className='flex items-center gap-2'>
            <span className='text-sm font-semibold text-foreground'>{props.title}</span>
            {props.badges}
          </div>
          <p className='text-xs text-pretty text-foreground/70'>{props.description}</p>
          {props.footer ? <div className='mt-2'>{props.footer}</div> : null}
        </div>
        <span
          className='hidden h-10 w-px shrink-0 bg-border @[640px]:block'
          aria-hidden='true'
        />
        <div className='flex shrink-0 flex-wrap items-end gap-4'>
          <Field className='w-full gap-1.5 @[480px]:w-56'>
            <FieldLabel
              htmlFor={`${id}-model`}
              className='text-xs font-normal text-foreground/70'
            >
              Model
            </FieldLabel>
            <Select
              value={props.modelId}
              onValueChange={props.onModelChange}
              disabled={props.modelDisabled}
            >
              <SelectTrigger
                id={`${id}-model`}
                size='sm'
                className='w-full bg-background/60'
                aria-label={props.modelAriaLabel}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {props.models.map((candidate) => (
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
              value={props.effort}
              onValueChange={props.onEffortChange}
              disabled={props.effortDisabled}
            >
              <SelectTrigger
                id={`${id}-effort`}
                size='sm'
                className='w-full bg-background/60'
                aria-label={props.effortAriaLabel}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {props.efforts.map((candidate) => (
                  <SelectItem key={candidate} value={candidate}>
                    {effortDisplay(candidate)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
      </div>
    </div>
  )
}
