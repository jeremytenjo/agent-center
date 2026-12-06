import { Button } from '../../../../components/ui/button'
import type { ContentMetadata } from '../../../../schemas/content.schema'
import { StudioSelect, StudioText } from './StudioControls'

export function PublicationFields(props: {
  records: ContentMetadata['publications']
  disabled: boolean
  onChange: (records: ContentMetadata['publications']) => void
}) {
  const statuses = ['draft', 'scheduled', 'published', 'withdrawn'] as const
  const timestampFields = [
    ['scheduledAt', 'Scheduled timestamp'],
    ['publishedAt', 'Published timestamp'],
  ] as const
  return (
    <>
      {props.records.map((record, index) => {
        const change = (patch: Partial<ContentMetadata['publications'][number]>) =>
          props.onChange(
            props.records.map((item, position) =>
              position === index ? { ...item, ...patch } : item,
            ),
          )
        return (
          <fieldset key={index} className='flex flex-col gap-2 rounded-md border p-2'>
            <legend className='px-1 text-xs font-medium'>
              {record.destination || 'New publication record'}
            </legend>
            <StudioText
              label='Destination'
              value={record.destination}
              onChange={(destination) => change({ destination })}
              disabled={props.disabled}
            />
            <StudioSelect
              label='Publication status'
              value={record.status}
              options={statuses.map((value) => ({ value, label: value }))}
              onChange={(status) =>
                change({ status: statuses.find((value) => value === status) })
              }
              disabled={props.disabled}
            />
            {timestampFields.map(([key, label]) => (
              <StudioText
                key={key}
                label={label}
                value={record[key] ?? ''}
                onChange={(value) => change({ [key]: value || undefined })}
                placeholder='2026-12-03T12:00:00-05:00'
                disabled={props.disabled}
              />
            ))}
            <StudioText
              label='Publication URL'
              value={record.url ?? ''}
              onChange={(url) => change({ url: url || undefined })}
              disabled={props.disabled}
            />
            <StudioText
              label='External publication ID'
              value={record.externalId ?? ''}
              onChange={(externalId) => change({ externalId: externalId || undefined })}
              disabled={props.disabled}
            />
            <Button
              size='xs'
              variant='outline'
              className='self-start'
              disabled={props.disabled}
              onClick={() =>
                props.onChange(props.records.filter((_, position) => position !== index))
              }
            >
              Remove record
            </Button>
          </fieldset>
        )
      })}
      <Button
        size='sm'
        variant='outline'
        disabled={props.disabled}
        onClick={() =>
          props.onChange([...props.records, { destination: '', status: 'draft' }])
        }
      >
        Add publication record
      </Button>
    </>
  )
}

export function ConversationFields(props: {
  records: ContentMetadata['conversations']
  disabled: boolean
  onChange: (records: ContentMetadata['conversations']) => void
}) {
  return (
    <>
      {props.records.map((record, index) => {
        const change = (patch: Partial<ContentMetadata['conversations'][number]>) =>
          props.onChange(
            props.records.map((item, position) =>
              position === index ? { ...item, ...patch } : item,
            ),
          )
        return (
          <fieldset key={index} className='flex flex-col gap-2 rounded-md border p-2'>
            <legend className='px-1 text-xs font-medium'>Conversation</legend>
            <StudioText
              label='Conversation ID'
              value={record.id}
              onChange={(id) => change({ id })}
              disabled={props.disabled}
            />
            <StudioText
              label='Conversation feature ID'
              value={record.featureId ?? ''}
              onChange={(featureId) => change({ featureId: featureId || undefined })}
              disabled={props.disabled}
            />
            <Button
              size='xs'
              variant='outline'
              className='self-start'
              disabled={props.disabled}
              onClick={() =>
                props.onChange(props.records.filter((_, position) => position !== index))
              }
            >
              Unlink conversation
            </Button>
          </fieldset>
        )
      })}
      <Button
        size='sm'
        variant='outline'
        disabled={props.disabled}
        onClick={() => props.onChange([...props.records, { id: '' }])}
      >
        Link conversation
      </Button>
    </>
  )
}
