import { Section } from '../../../../../components/ui/Ui'
import { Alert, AlertDescription, AlertTitle } from '../../../../../components/ui/alert'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '../../../../../components/ui/field'
import { Input } from '../../../../../components/ui/input'

export type DecisionApprovalSectionProps = {
  reviewer: string
  onReviewerChange: (reviewer: string) => void
  note: string
  onNoteChange: (note: string) => void
  error: string | null
}

/** The human reviewer and note recorded with every decision approval. */
export function DecisionApprovalSection(props: DecisionApprovalSectionProps) {
  return (
    <Section title='Human decision approval'>
      <FieldGroup className='grid gap-3 md:grid-cols-2'>
        <Field>
          <FieldLabel htmlFor='decision-reviewer'>Human reviewer</FieldLabel>
          <Input
            id='decision-reviewer'
            value={props.reviewer}
            onChange={(event) => props.onReviewerChange(event.target.value)}
            placeholder='Your name'
          />
          <FieldDescription>Required to approve a proposed decision.</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor='decision-note'>Approval note (optional)</FieldLabel>
          <Input
            id='decision-note'
            value={props.note}
            onChange={(event) => props.onNoteChange(event.target.value)}
            placeholder='What did you review?'
          />
        </Field>
      </FieldGroup>
      <p className='mt-3 text-xs text-muted-foreground'>
        Agents may propose decisions, but approved decisions cannot be silently
        overridden. Changing an approved decision changes the plan version and requires
        human re-approval.
      </p>
      {props.error ? (
        <Alert variant='destructive' className='mt-3'>
          <AlertTitle>Decision approval failed</AlertTitle>
          <AlertDescription>{props.error}</AlertDescription>
        </Alert>
      ) : null}
    </Section>
  )
}
