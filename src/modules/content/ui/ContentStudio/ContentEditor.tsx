import { useState, type ReactNode } from 'react'
import { type ContentReference } from './studioApi'
import { StudioConfirm } from './StudioControls'
import { ContentEditorToolbar } from './ContentEditorToolbar/ContentEditorToolbar'
import { ContentEditorLoading } from './ContentEditorLoading/ContentEditorLoading'
import { useContentDraft } from './useContentDraft/useContentDraft'
import { isPostStatus } from './PostsHome/utils/postStatus/postStatus'
import { contentEditorActions } from './utils/contentEditorActions/contentEditorActions'
import {
  ContentBodyEditor,
  ContentEditorNotices,
  ContentInspector,
} from './ContentEditorParts/ContentEditorParts'

export function ContentEditor(props: {
  reference: ContentReference
  projectName: string
  active: boolean
  onBack: () => void
  onChanged: () => void
  onOpenFile?: (path: string) => void
  onOpenSettings?: () => void
  /** Extra toolbar actions, such as opening the post's agent. */
  actions?: ReactNode
}) {
  const draft = useContentDraft({
    reference: props.reference,
    active: props.active,
    refreshes: !props.onOpenFile,
    onChanged: props.onChanged,
    onBack: props.onBack,
  })
  const {
    id,
    error,
    isLoading,
    setBody,
    busy,
    setFeedback,
    confirmation,
    setConfirmation,
    dirty,
    entry,
    autosave,
    reset,
  } = draft
  const [inspector, setInspector] = useState(true)
  if (!entry)
    return (
      <ContentEditorLoading isLoading={isLoading} error={error} onBack={props.onBack} />
    )

  const metadata = { ...entry.metadata, ...draft.fields }
  const actions = contentEditorActions({
    draft,
    entry,
    reference: props.reference,
    onChanged: props.onChanged,
  })
  const { canSave, save, upload, discard, requestRemove } = actions
  autosave.current = { save: () => save(), canSave }
  return (
    <div
      className='flex h-full min-h-0 flex-col'
      onDragOver={(event) => {
        if (event.dataTransfer.types.includes('Files')) event.preventDefault()
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.files.length) return
        event.preventDefault()
        if (event.dataTransfer.files.length > 1) setFeedback('Attach one file at a time.')
        else if (dirty) setFeedback('Save your edits before attaching media.')
        else upload(event.dataTransfer.files[0])
      }}
    >
      <ContentEditorToolbar
        title={metadata.title || id}
        path={entry.path}
        active={props.active}
        busy={busy}
        dirty={dirty}
        canSave={canSave}
        inspector={inspector}
        onBack={() =>
          canSave
            ? save(props.onBack)
            : discard(() => {
                reset()
                props.onBack()
              })
        }
        onSave={() => save()}
        onToggleInspector={() => setInspector(!inspector)}
        onRemove={requestRemove}
        canRemove={!busy && !error}
        status={
          isPostStatus(metadata.status)
            ? {
                value: metadata.status,
                onChange: (status) =>
                  draft.setFields((previous) => ({ ...previous, status })),
              }
            : undefined
        }
        publish={
          props.onOpenFile
            ? { reference: props.reference, onError: setFeedback }
            : undefined
        }
        actions={props.actions}
      />
      <ContentEditorNotices draft={draft} entry={entry} discard={discard} />
      <div className='grid min-h-0 flex-1 overflow-auto @3xl:grid-cols-[minmax(0,1fr)_auto]'>
        <ContentBodyEditor
          body={draft.body}
          entryBody={entry.body}
          shortVersion={metadata.shortVersion ?? ''}
          busy={busy}
          setBody={setBody}
          setShortVersion={(shortVersion) =>
            draft.setFields((previous) => ({ ...previous, shortVersion }))
          }
          resolveImageUrl={actions.mediaUrl}
          uploadImage={actions.uploadImage}
          onUploadError={setFeedback}
        />
        {inspector && (
          <ContentInspector
            draft={draft}
            entry={entry}
            actions={actions}
            reference={props.reference}
            active={props.active}
            onOpenFile={props.onOpenFile}
            onOpenSettings={props.onOpenSettings}
          />
        )}
      </div>
      <StudioConfirm confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </div>
  )
}
