import type { Dispatch, SetStateAction } from 'react'

import { Button } from '../../../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardFooterActions,
  CardHeader,
} from '../../../../../components/ui/card'
import { Field, FieldGroup, FieldLabel } from '../../../../../components/ui/field'
import { Input } from '../../../../../components/ui/input'
import { Textarea } from '../../../../../components/ui/textarea'
import type { DecisionDraftFormValues } from '../useDecisionReview/useDecisionReview'

export type DecisionDraftFormProps = {
  values: DecisionDraftFormValues
  setValues: Dispatch<SetStateAction<DecisionDraftFormValues>>
  reviewer: string
  saving: boolean
  onSave: () => void
}

/** A human-authored decision draft: one selected approach and the alternatives it rejects. */
export function DecisionDraftForm(props: DecisionDraftFormProps) {
  const field = (name: keyof DecisionDraftFormValues) => ({
    value: props.values[name],
    onChange: (value: string) =>
      props.setValues((current) => ({ ...current, [name]: value })),
  })
  const incomplete =
    !props.reviewer.trim() ||
    !props.values.title.trim() ||
    !props.values.context.trim() ||
    !props.values.decision.trim() ||
    !props.values.rationale.trim()

  return (
    <Card className='mb-4 gap-3'>
      <CardHeader>
        <CardDescription>
          A human-authored draft. Keep the decision to one selected approach, and name the
          alternatives you rejected.
        </CardDescription>
      </CardHeader>
      <CardContent className='flex flex-col gap-3'>
        <FieldGroup className='grid gap-3 md:grid-cols-2'>
          <DraftField
            id='draft-title'
            label='Title'
            placeholder='Short imperative title'
            {...field('title')}
          />
          <DraftField
            id='draft-supersedes'
            label='Supersedes (optional)'
            placeholder='D-02'
            {...field('supersedes')}
          />
        </FieldGroup>
        <DraftField
          id='draft-context'
          label='Context'
          placeholder='Why a choice is needed now.'
          multiline
          {...field('context')}
        />
        <DraftField
          id='draft-decision'
          label='Selected approach'
          placeholder='The approach this feature will follow.'
          multiline
          {...field('decision')}
        />
        <DraftField
          id='draft-rationale'
          label='Rationale'
          placeholder='Why this approach wins.'
          multiline
          {...field('rationale')}
        />
        <DraftField
          id='draft-tradeoffs'
          label='Trade-offs (one per line)'
          placeholder={'What it costs.\nWhat it defers.'}
          multiline
          {...field('tradeoffs')}
        />
        <FieldGroup className='grid gap-3 md:grid-cols-2'>
          <DraftField
            id='draft-requirements'
            label='Affected requirements'
            placeholder='REQ-01, REQ-02'
            {...field('affectedRequirementIds')}
          />
          <DraftField
            id='draft-tasks'
            label='Affected tasks'
            placeholder='T-01'
            {...field('affectedTaskIds')}
          />
        </FieldGroup>
      </CardContent>
      <CardFooter>
        <CardFooterActions>
          <Button size='sm' disabled={props.saving || incomplete} onClick={props.onSave}>
            {props.saving ? 'Saving…' : 'Save draft'}
          </Button>
        </CardFooterActions>
      </CardFooter>
    </Card>
  )
}

function DraftField(props: {
  id: string
  label: string
  placeholder: string
  value: string
  onChange: (value: string) => void
  multiline?: boolean
}) {
  return (
    <Field>
      <FieldLabel htmlFor={props.id}>{props.label}</FieldLabel>
      {props.multiline ? (
        <Textarea
          id={props.id}
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          placeholder={props.placeholder}
        />
      ) : (
        <Input
          id={props.id}
          value={props.value}
          onChange={(event) => props.onChange(event.target.value)}
          placeholder={props.placeholder}
        />
      )}
    </Field>
  )
}
