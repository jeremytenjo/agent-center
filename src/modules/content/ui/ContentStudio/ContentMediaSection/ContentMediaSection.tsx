import { useState } from 'react'
import { Button } from '../../../../../components/ui/button'
import type { ContentMutation } from '../../../core/content/contentRepository/contentRepository'
import { getProjectMedia } from '../../../../../utils/project/projectMedia/projectMedia'
import type { StudioEntry } from '../studioApi'
import { StudioSection, StudioText, type StudioConfirmation } from '../StudioControls'
import { ContentMediaItem } from '../ContentMediaPreview/ContentMediaPreview'

/** A post's attachments: attach, describe, insert, rename and remove colocated media. */
export function ContentMediaSection(props: {
  /** The post id the mutations name. */
  id: string
  entry: StudioEntry
  alts: StudioEntry['metadata']['media']
  active: boolean
  busy: boolean
  disabled: boolean
  dirty: boolean
  mediaSrc: (name: string) => string
  onUpload: (file?: File) => void
  onAltsChange: (media: StudioEntry['metadata']['media']) => void
  /** Appends a Markdown link or image for an attachment to the body. */
  onInsert: (markdown: string) => void
  onConfirm: (confirmation: StudioConfirmation) => void
  onMutate: (mutation: ContentMutation) => void
  onError: (error: unknown) => void
}) {
  const [mediaRename, setMediaRename] = useState<{ name: string; to: string }>()
  return (
    <StudioSection title='Media' lazy>
      <label className='flex flex-col gap-1 text-xs'>
        Attach local file
        <input
          type='file'
          disabled={props.disabled}
          onChange={(event) => {
            props.onUpload(event.target.files?.[0])
            event.target.value = ''
          }}
          className='max-w-full text-sm file:mr-2'
        />
      </label>
      <p className='text-xs text-muted-foreground'>
        {props.dirty
          ? 'Save edits before changing attachments.'
          : 'Drop a file into the editor or select one above.'}
      </p>
      {props.entry.media.map((asset) => (
        <ContentMediaItem
          key={asset.name}
          asset={asset}
          path={`${props.entry.path}/${asset.name}`}
          src={props.mediaSrc(asset.name)}
          active={props.active}
          alt={props.alts.find((item) => item.path === asset.name)?.alt ?? ''}
          busy={props.busy}
          disabled={props.disabled}
          onAltChange={(alt) =>
            props.onAltsChange([
              ...props.alts.filter((item) => item.path !== asset.name),
              { path: asset.name, alt: alt || undefined },
            ])
          }
          onInsert={() =>
            props.onInsert(
              `${getProjectMedia({ path: asset.name }).media ? '!' : ''}[${asset.name}](./${encodeURIComponent(asset.name)})`,
            )
          }
          onRename={() => setMediaRename({ name: asset.name, to: asset.name })}
          onRemove={() =>
            props.onConfirm({
              title: 'Remove attachment?',
              message: asset.name + ' will be removed from the repository directory.',
              action: 'Remove attachment',
              confirm: () =>
                props.onMutate({
                  action: 'remove-media',
                  id: props.id,
                  expected: props.entry.token,
                  name: asset.name,
                  confirm: true,
                }),
            })
          }
          onError={props.onError}
        />
      ))}
      {mediaRename && (
        <form
          className='flex flex-col gap-2'
          onSubmit={(event) => {
            event.preventDefault()
            props.onMutate({
              action: 'rename-media',
              id: props.id,
              expected: props.entry.token,
              name: mediaRename.name,
              to: mediaRename.to,
            })
            setMediaRename(undefined)
          }}
        >
          <StudioText
            label='New attachment name'
            value={mediaRename.to}
            onChange={(to) => setMediaRename({ name: mediaRename.name, to })}
          />
          <Button type='submit' size='sm' disabled={props.disabled}>
            Rename attachment
          </Button>
        </form>
      )}
    </StudioSection>
  )
}
