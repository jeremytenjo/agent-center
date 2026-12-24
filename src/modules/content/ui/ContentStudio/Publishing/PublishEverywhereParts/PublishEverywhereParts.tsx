import { useId } from 'react'

import type { PublicationSelection } from '../../../../../../schemas/publishing.schema'
import { Badge } from '../../../../../../components/ui/badge'
import { Checkbox } from '../../../../../../components/ui/checkbox'
import { Field, FieldGroup, FieldLabel } from '../../../../../../components/ui/field'
import { Input } from '../../../../../../components/ui/input'
import { StudioError, StudioText } from '../../StudioControls'
import type { StudioEntry } from '../../studioApi'
import type { PublicationPreview, PublishingCatalog } from '../publishingApi'

type Account = PublishingCatalog['accounts'][number]
export type PreparedPreviewItem = {
  account: Account
  selection: PublicationSelection
  preview: PublicationPreview
}

type Destination = PublishingCatalog['destinations'][number]

export function DestinationRow(props: {
  account: Account
  destination?: Destination
  included: boolean
  options?: PublicationSelection['options']
  disabled: boolean
  onIncludedChange: (included: boolean) => void
  onOptionChange: (optionId: string, value: string | boolean) => void
}) {
  const { account, destination, included } = props
  return (
    <div className='flex flex-col gap-2 rounded-md border p-2'>
      <label className='flex items-center gap-2 text-sm'>
        <Checkbox
          checked={included}
          disabled={props.disabled}
          onCheckedChange={(checked) => props.onIncludedChange(checked === true)}
        />
        <span className='font-medium'>{destination?.label}</span>
        <span className='truncate text-muted-foreground'>{account.displayName}</span>
      </label>
      {included &&
        destination?.options?.map((option) =>
          option.type === 'boolean' ? (
            <label key={option.id} className='flex items-center gap-2 pl-6 text-sm'>
              <Checkbox
                checked={props.options?.[option.id] === true}
                disabled={props.disabled}
                onCheckedChange={(checked) =>
                  props.onOptionChange(option.id, checked === true)
                }
              />
              {option.label}
            </label>
          ) : (
            <div key={option.id} className='pl-6'>
              <StudioText
                label={option.label}
                value={String(props.options?.[option.id] ?? '')}
                disabled={props.disabled}
                onChange={(value) => props.onOptionChange(option.id, value)}
              />
            </div>
          ),
        )}
    </div>
  )
}

export function AttachmentsField(props: {
  entry: StudioEntry
  media: string[]
  setMedia: (media: string[]) => void
  disabled: boolean
}) {
  const { media, setMedia } = props
  return (
    <fieldset className='flex flex-col gap-1'>
      <legend className='mb-1 text-sm font-medium'>Attachments</legend>
      {props.entry.media.map((asset) => (
        <label key={asset.name} className='flex items-center gap-2 text-sm'>
          <Checkbox
            checked={media.includes(asset.name)}
            disabled={props.disabled || asset.lfsPointer}
            onCheckedChange={(checked) =>
              setMedia(
                checked === true
                  ? [...media, asset.name]
                  : media.filter((name) => name !== asset.name),
              )
            }
          />
          {asset.name}
        </label>
      ))}
      <p className='text-xs text-muted-foreground'>
        Destinations that cannot take attachments publish the text only.
      </p>
    </fieldset>
  )
}

export function ScheduleFields(props: {
  at: string
  setAt: (at: string) => void
  zone: string
  setZone: (zone: string) => void
  disabled: boolean
}) {
  const { at, setAt, zone, setZone } = props
  const timeId = useId()
  return (
    <FieldGroup className='gap-2'>
      <Field className='gap-1'>
        <FieldLabel htmlFor={timeId}>Schedule date and time (optional)</FieldLabel>
        <Input
          id={timeId}
          type='datetime-local'
          value={at}
          onChange={(event) => setAt(event.target.value)}
          disabled={props.disabled}
        />
      </Field>
      {at && (
        <StudioText
          label='Schedule time zone'
          value={zone}
          onChange={setZone}
          disabled={props.disabled}
        />
      )}
    </FieldGroup>
  )
}

export function PreparedPreview(props: { item: PreparedPreviewItem; label?: string }) {
  const { item } = props
  return (
    <details className='rounded-md border p-2' open={!!item.preview.errors.length}>
      <summary className='flex cursor-pointer flex-wrap items-center gap-2 text-sm'>
        <span className='font-medium'>{props.label}</span>
        {item.preview.errors.length ? (
          <Badge variant='destructive'>Skipped</Badge>
        ) : (
          <Badge variant='secondary'>
            {item.preview.payload.text.length > 1
              ? item.preview.payload.text.length + ' posts'
              : 'Ready'}
          </Badge>
        )}
      </summary>
      <div className='mt-2 flex flex-col gap-2'>
        {item.preview.payload.text.map((part, index) => (
          <pre
            key={index}
            className='max-h-40 overflow-auto rounded-md bg-muted p-2 text-xs break-words whitespace-pre-wrap'
          >
            {part}
          </pre>
        ))}
        {item.preview.warnings.map((warning) => (
          <p key={warning} className='text-xs text-muted-foreground'>
            {warning}
          </p>
        ))}
        {!!item.preview.errors.length && (
          <StudioError error={item.preview.errors.join(' ')} />
        )}
      </div>
    </details>
  )
}

type AccountOptions = Record<string, PublicationSelection['options']>

export function DestinationsField(props: {
  accounts: Account[]
  destinationOf: (account: Account) => Destination | undefined
  excluded: string[]
  setExcluded: (excluded: string[]) => void
  options: AccountOptions
  setOptions: (options: AccountOptions) => void
  disabled: boolean
}) {
  const { accounts, destinationOf, excluded, setExcluded, options, setOptions } = props
  return (
    <fieldset className='flex flex-col gap-2'>
      <legend className='mb-1 text-sm font-medium'>Destinations</legend>
      {accounts.map((account) => (
        <DestinationRow
          key={account.id}
          account={account}
          destination={destinationOf(account)}
          included={!excluded.includes(account.id)}
          options={options[account.id]}
          disabled={props.disabled}
          onIncludedChange={(included) =>
            setExcluded(
              included
                ? excluded.filter((id) => id !== account.id)
                : [...excluded, account.id],
            )
          }
          onOptionChange={(optionId, value) =>
            setOptions({
              ...options,
              [account.id]: { ...options[account.id], [optionId]: value },
            })
          }
        />
      ))}
    </fieldset>
  )
}
