import type { ReactElement } from 'react'
import { FieldLabel } from '../../../../components/ui/field'
import { Alert, AlertTitle, AlertDescription } from '../../../../components/ui/alert'

export function OptionalFieldLabel(props: {
  htmlFor?: string
  label: string
}): ReactElement {
  return (
    <FieldLabel htmlFor={props.htmlFor}>
      {props.label} <span className='font-normal text-muted-foreground'>(optional)</span>
    </FieldLabel>
  )
}

export function ConfigSaveErrorAlert(props: { message: string }): ReactElement {
  return (
    <Alert variant='destructive'>
      <AlertTitle>Could not save</AlertTitle>
      <AlertDescription className='text-pretty'>{props.message}</AlertDescription>
    </Alert>
  )
}
