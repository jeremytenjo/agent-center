import { Button } from '../../../../../components/ui/button'
import { StudioError } from '../StudioControls'
import { type ContentReference, type StudioEntry } from '../studioApi'
import { PublishEverywhere } from './PublishEverywhere'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../../../../../components/ui/tabs'
import { usePublishingInspector } from './usePublishingInspector/usePublishingInspector'
import {
  OneDestinationFields,
  PublicationPreviewCard,
  PublicationRecords,
} from './PublishingInspectorParts/PublishingInspectorParts'

export function PublishingInspector(props: {
  entry: StudioEntry
  reference: ContentReference
  disabled: boolean
  onRecorded: () => void
}) {
  const inspector = usePublishingInspector(props)
  const { catalog, error, adapter, working, prepare, failure, feedback, preview } =
    inspector
  return (
    <Tabs defaultValue='everywhere' className='gap-3'>
      <TabsList variant='line' aria-label='Publishing mode'>
        <TabsTrigger value='everywhere'>Everywhere</TabsTrigger>
        <TabsTrigger value='one'>One Destination</TabsTrigger>
      </TabsList>
      {props.disabled && (
        <p className='text-xs text-muted-foreground'>
          Save the current edits before preparing publication.
        </p>
      )}
      <TabsContent value='everywhere'>
        {catalog ? (
          <PublishEverywhere
            entry={props.entry}
            reference={props.reference}
            catalog={catalog}
            disabled={props.disabled}
            onPublished={props.onRecorded}
          />
        ) : (
          <StudioError error={error} />
        )}
      </TabsContent>
      <TabsContent value='one' className='flex flex-col gap-3'>
        <OneDestinationFields
          inspector={inspector}
          disabled={props.disabled}
          entry={props.entry}
        />
        <Button
          size='sm'
          variant='outline'
          className='self-start'
          disabled={!adapter || working || props.disabled}
          onClick={prepare}
        >
          Prepare preview
        </Button>
        <StudioError error={failure ?? error} />
        {feedback && (
          <p role='status' className='text-sm text-muted-foreground'>
            {feedback}
          </p>
        )}
        {preview && (
          <PublicationPreviewCard inspector={inspector} disabled={props.disabled} />
        )}
        <PublicationRecords entry={props.entry} />
      </TabsContent>
    </Tabs>
  )
}
