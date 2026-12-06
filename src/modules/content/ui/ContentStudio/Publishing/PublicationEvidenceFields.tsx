import { useState } from 'react'
import { FieldGroup } from '../../../../../components/ui/field'
import { Button } from '../../../../../components/ui/button'
import { StudioText } from '../StudioControls'

export function PublicationEvidenceFields(props: {
  disabled: boolean
  label: string
  onConfirm: (evidence: {
    url?: string
    externalId?: string
    publishedAt: string
  }) => void
}) {
  const [url, setUrl] = useState('')
  const [id, setId] = useState('')
  const [at, setAt] = useState('')
  const valid = !at || (Number.isFinite(Date.parse(at)) && /(Z|[+-]\d\d:\d\d)$/.test(at))
  return (
    <FieldGroup className='gap-2'>
      <StudioText
        label='Published URL'
        value={url}
        onChange={setUrl}
        placeholder='https://…'
      />
      <StudioText
        label='External identifier (optional with a URL)'
        value={id}
        onChange={setId}
      />
      <StudioText
        label='Published time (ISO 8601, optional)'
        value={at}
        onChange={setAt}
        placeholder='Defaults to the time you confirm'
      />
      <Button
        size='sm'
        variant='outline'
        className='self-start'
        disabled={props.disabled || !valid || !(url.trim() || id.trim())}
        onClick={() =>
          props.onConfirm({
            url: url.trim() || undefined,
            externalId: id.trim() || undefined,
            publishedAt: at ? new Date(at).toISOString() : new Date().toISOString(),
          })
        }
      >
        {props.label}
      </Button>
    </FieldGroup>
  )
}
