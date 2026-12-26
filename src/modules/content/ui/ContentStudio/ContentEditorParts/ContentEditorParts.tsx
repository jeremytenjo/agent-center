import { useState } from 'react'
import type { useContentDraft } from '../useContentDraft/useContentDraft'
import type { contentEditorActions } from '../utils/contentEditorActions/contentEditorActions'
import { Button } from '../../../../../components/ui/button'
import { Textarea } from '../../../../../components/ui/textarea'
import { Tabs, TabsContent } from '../../../../../components/ui/tabs'
import {
  PanelTabList,
  PanelTabTrigger,
} from '../../../../../components/ui/PanelTab/PanelTab'
import {
  editorialStatusSchema,
  SHORT_VERSION_MAX_LENGTH,
} from '../../../../../schemas/content.schema'
import { type ContentReference, type StudioEntry } from '../studioApi'
import { StudioError, StudioSection, StudioSelect, StudioText } from '../StudioControls'
import { RecoveredEditsNotice } from '../RecoveredEditsNotice/RecoveredEditsNotice'
import { ContentConflictNotice } from '../ContentConflictNotice/ContentConflictNotice'
import { ContentMediaSection } from '../ContentMediaSection/ContentMediaSection'
import { PostPublishing } from '../Publishing/PostPublishing'
import { GeneratedContentInspector } from '../GeneratedContentInspector'
import { listFields } from '../utils/contentListFields/contentListFields'
import { MarkdownEditor } from '../../../../../components/markdown/MarkdownEditor/MarkdownEditor'
import { CONTENT_ACCEPTED_MEDIA_TYPES } from '../../../../../components/markdown/MarkdownEditor/utils/markdownMediaKind/markdownMediaKind'
import { type EditFields } from '../utils/retainedContentDrafts/retainedContentDrafts'

export function ContentBodyEditor(props: {
  body?: string
  entryBody: string
  shortVersion: string
  busy: boolean
  setBody: (body: string | undefined) => void
  setShortVersion: (shortVersion: string | null) => void
  resolveImageUrl: (source: string) => string | undefined
  uploadImage: (props: { file: File }) => Promise<{ src: string }>
  onUploadError: (error: unknown) => void
}) {
  const { body, busy, setBody, shortVersion, setShortVersion } = props
  const [bodyView, setBodyView] = useState('write')
  const entry = { body: props.entryBody }
  const overLimit = shortVersion.length > SHORT_VERSION_MAX_LENGTH
  return (
    <div className='flex min-h-96 min-w-0 flex-col gap-3 p-3 @3xl:min-h-0'>
      <Tabs value={bodyView} onValueChange={setBodyView} className='min-h-0 flex-1'>
        <PanelTabList animated aria-label='Body editor'>
          <PanelTabTrigger value='write'>Write</PanelTabTrigger>
          <PanelTabTrigger value='markdown'>Markdown</PanelTabTrigger>
          <PanelTabTrigger value='short'>Short version</PanelTabTrigger>
        </PanelTabList>
        <TabsContent value='write' className='flex min-h-0 flex-col'>
          <MarkdownEditor
            ariaLabel='Post body'
            placeholder='Write the post…'
            className='min-h-64 flex-1'
            value={body ?? entry.body}
            onChange={(markdown) =>
              // Opening a post must not mark it as edited when the editor
              // only normalizes its Markdown.
              setBody(
                body === undefined && markdown.trimEnd() === entry.body.trimEnd()
                  ? undefined
                  : markdown,
              )
            }
            disabled={busy}
            resolveImageUrl={props.resolveImageUrl}
            uploadImage={props.uploadImage}
            acceptedMediaTypes={CONTENT_ACCEPTED_MEDIA_TYPES}
            onUploadError={props.onUploadError}
          />
        </TabsContent>
        <TabsContent value='markdown' className='min-h-0'>
          <Textarea
            aria-label='Markdown body'
            className='h-full min-h-64 resize-none font-mono text-sm'
            value={body ?? entry.body}
            onChange={(event) => setBody(event.target.value)}
            disabled={busy}
          />
        </TabsContent>
        <TabsContent value='short' className='flex min-h-0 flex-col gap-2'>
          <Textarea
            aria-label='Short version'
            placeholder={`Write a short version of the post (${SHORT_VERSION_MAX_LENGTH} characters max)…`}
            className='min-h-40 flex-1 resize-none text-sm'
            maxLength={SHORT_VERSION_MAX_LENGTH}
            value={shortVersion}
            onChange={(event) => {
              const next = event.target.value.slice(0, SHORT_VERSION_MAX_LENGTH)
              setShortVersion(next || null)
            }}
            disabled={busy}
          />
          <div className='flex items-center justify-between text-xs'>
            <span className='text-muted-foreground'>
              Max {SHORT_VERSION_MAX_LENGTH} characters
            </span>
            <span
              className={
                overLimit
                  ? 'tabular-nums text-destructive'
                  : 'tabular-nums text-muted-foreground'
              }
            >
              {shortVersion.length} / {SHORT_VERSION_MAX_LENGTH}
            </span>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}

export function ContentInspector(props: {
  draft: ReturnType<typeof useContentDraft>
  entry: StudioEntry
  actions: ReturnType<typeof contentEditorActions>
  reference: ContentReference
  active: boolean
  onOpenFile?: (path: string) => void
  onOpenSettings?: () => void
}) {
  const { entry } = props
  const metadata = { ...entry.metadata, ...props.draft.fields }
  const { projectId, id, busy, listDrafts, setListDrafts, body, setBody, dirty, mutate } =
    props.draft
  const { disabled, useMedia, upload, runMutation } = props.actions
  const { setConfirmation, setFeedback } = props.draft
  const changeField = <Key extends keyof EditFields>(key: Key, value: EditFields[Key]) =>
    props.draft.setFields((previous) => ({ ...previous, [key]: value }))
  return (
    <aside
      aria-label='Content inspector'
      className='min-w-0 border-t @3xl:w-80 @3xl:overflow-auto @3xl:border-t-0 @3xl:border-l'
    >
      <StudioSection title='Metadata' open>
        <StudioText
          label='Title'
          value={metadata.title}
          onChange={(value) => changeField('title', value)}
          disabled={busy}
        />
        <StudioSelect
          label='Editorial status'
          value={metadata.status}
          options={editorialStatusSchema.options.map((value) => ({
            value,
            label: value,
          }))}
          onChange={(value) => changeField('status', editorialStatusSchema.parse(value))}
          disabled={busy}
        />
        <StudioText
          label='Description'
          value={metadata.description ?? ''}
          onChange={(value) => changeField('description', value || null)}
          multiline
          disabled={busy}
        />
        {listFields.slice(0, 1).map(([key, label]) => (
          <StudioText
            key={key}
            label={label}
            value={listDrafts[key] ?? entry.metadata[key].join(', ')}
            onChange={(value) =>
              setListDrafts((previous) => ({ ...previous, [key]: value }))
            }
            placeholder='Comma-separated'
            disabled={busy}
          />
        ))}
      </StudioSection>
      <StudioSection title='Publishing' lazy>
        <PostPublishing
          entry={entry}
          reference={props.reference}
          disabled={disabled}
          onRecorded={() => void mutate()}
          onOpenSettings={props.onOpenSettings}
        />
      </StudioSection>
      {entry.metadata.generation && (
        <StudioSection title='Generation and editorial feedback' lazy>
          <GeneratedContentInspector
            projectId={projectId}
            entry={entry}
            active={props.active}
          />
        </StudioSection>
      )}
      <ContentMediaSection
        id={id}
        entry={entry}
        alts={metadata.media}
        active={props.active}
        busy={busy}
        disabled={disabled}
        dirty={dirty}
        mediaSrc={useMedia}
        onUpload={upload}
        onAltsChange={(media) => changeField('media', media)}
        onInsert={(markdown) => setBody(`${body ?? entry.body}\n\n${markdown}`)}
        onConfirm={setConfirmation}
        onMutate={runMutation}
        onError={setFeedback}
      />
      {entry.diagnostics.length > 0 && (
        <StudioSection title='Diagnostics'>
          {entry.diagnostics.map((item) => (
            <p
              key={item.path + item.message}
              className='break-words text-xs text-muted-foreground'
            >
              {item.message}
            </p>
          ))}
          {props.onOpenFile && (
            <Button
              size='sm'
              variant='outline'
              onClick={() => props.onOpenFile?.(entry.path + '/index.md')}
            >
              Open repository Markdown
            </Button>
          )}
        </StudioSection>
      )}
    </aside>
  )
}

/** Recovered edits to restore, and save errors or a newer version on disk. */
export function ContentEditorNotices(props: {
  draft: ReturnType<typeof useContentDraft>
  entry: StudioEntry
  discard: (confirm: () => void) => void
}) {
  const { entry, discard } = props
  const {
    recovery,
    busy,
    feedback,
    error,
    conflict,
    latest,
    setBase,
    setBody,
    setFields,
    setListDrafts,
    setFeedback,
    setConfirmation,
    reset,
    mutate,
  } = props.draft
  return (
    <>
      {recovery.recovered && (
        <RecoveredEditsNotice
          recovered={recovery.recovered}
          currentBody={entry.body}
          busy={busy}
          onRestore={() => {
            const recovered = recovery.recovered
            if (!recovered) return
            setBase(entry)
            setBody(recovered.draft.body)
            setFields(recovered.draft.fields as EditFields)
            setListDrafts(recovered.draft.listDrafts)
            recovery.hideRecovery()
          }}
          onDiscard={() => void recovery.clear()}
          onConfirm={setConfirmation}
        />
      )}
      {recovery.error != null && (
        <div className='p-3'>
          <StudioError error={recovery.error} />
        </div>
      )}
      {(feedback || error || conflict) && (
        <ContentConflictNotice
          error={feedback ?? error}
          busy={busy}
          conflict={conflict}
          latest={latest}
          onReload={() =>
            discard(() => {
              reset()
              setFeedback(undefined)
              void mutate()
            })
          }
          onKeepEdits={() => {
            if (!latest) return
            setBase(latest)
            setFeedback(undefined)
          }}
          onConfirm={setConfirmation}
        />
      )}
    </>
  )
}
