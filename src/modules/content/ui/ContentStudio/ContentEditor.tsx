import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import useSWR from 'swr'
import { Button } from '../../../../components/ui/button'
import { Textarea } from '../../../../components/ui/textarea'
import { Tabs, TabsContent } from '../../../../components/ui/tabs'
import {
  PanelTabList,
  PanelTabTrigger,
} from '../../../../components/ui/PanelTab/PanelTab'
import { editorialStatusSchema } from '../../../../schemas/content.schema'
import type { ContentMutation } from '../../core/content/contentRepository/contentRepository'
import {
  attachStudioMedia,
  contentApi,
  mutateEntry,
  studioMediaUrl,
  type ContentReference,
  type StudioEntry,
} from './studioApi'
import {
  StudioConfirm,
  StudioError,
  StudioSection,
  StudioSelect,
  StudioText,
  type StudioConfirmation,
} from './StudioControls'
import { ContentEditorToolbar } from './ContentEditorToolbar/ContentEditorToolbar'
import { RecoveredEditsNotice } from './RecoveredEditsNotice/RecoveredEditsNotice'
import { ContentConflictNotice } from './ContentConflictNotice/ContentConflictNotice'
import { ContentMediaSection } from './ContentMediaSection/ContentMediaSection'
import { ContentEditorLoading } from './ContentEditorLoading/ContentEditorLoading'
import { useContentRecovery } from './useContentRecovery/useContentRecovery'
import { PostPublishing } from './Publishing/PostPublishing'
import { GeneratedContentInspector } from './GeneratedContentInspector'
import { listFields } from './utils/contentListFields/contentListFields'
import { MarkdownEditor } from '../../../../components/markdown/MarkdownEditor/MarkdownEditor'
import { CONTENT_ACCEPTED_MEDIA_TYPES } from '../../../../components/markdown/MarkdownEditor/utils/markdownMediaKind/markdownMediaKind'
import { uniqueMediaName } from '../../../../utils/project/uniqueMediaName/uniqueMediaName'
import {
  retainedDrafts,
  type EditFields,
  warnBeforeDiscardingDrafts,
  clearRetainedDraft,
} from './utils/retainedContentDrafts/retainedContentDrafts'

const autosaveDelay = 800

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
  const { projectId, id } = props.reference
  const { data, error, mutate, isLoading } = useSWR<{ entry: StudioEntry }>(
    props.active ? ['studio-entry', projectId, id] : null,
    () => contentApi({ body: { operation: 'load', projectId, id } }),
    { refreshInterval: props.onOpenFile ? 0 : 20_000 },
  )
  const draftKey = JSON.stringify([projectId, id])
  const [restored] = useState(() => retainedDrafts.get(draftKey))
  const [base, setBase] = useState(restored?.base)
  const [body, setBody] = useState(restored?.body)
  const [fields, setFields] = useState<EditFields>(restored?.fields ?? {})
  const [listDrafts, setListDrafts] = useState(restored?.listDrafts ?? {})
  const [inspector, setInspector] = useState(true)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<unknown>()
  const [confirmation, setConfirmation] = useState<StudioConfirmation | null>(null)
  const [bodyView, setBodyView] = useState('write')
  const dirty =
    body !== undefined ||
    [fields, listDrafts].some((item) => Object.keys(item).length > 0)
  const latest = data?.entry
  const entry = base ?? latest
  const recovery = useContentRecovery({
    active: props.active,
    reference: props.reference,
    draft: dirty && entry ? { token: entry.token, body, fields, listDrafts } : undefined,
  })
  const conflict = Boolean(dirty && base && latest && base.token !== latest.token)
  useEffect(() => {
    if (!dirty && latest) setBase(latest)
  }, [dirty, latest])
  useLayoutEffect(() => {
    if (!dirty || !entry) return
    // Keep drafts in this renderer when Projects or Settings replaces the dock.
    retainedDrafts.set(draftKey, {
      reference: { id, projectId },
      base: entry,
      body,
      fields,
      listDrafts,
    })
    window.addEventListener('beforeunload', warnBeforeDiscardingDrafts)
  }, [body, dirty, draftKey, entry, fields, id, listDrafts, projectId])
  // Edits save on their own once typing pauses. The latest save closure is
  // kept in a ref because it is built after the loading early return.
  const autosave = useRef<{ save: () => void; canSave: boolean }>({
    save: () => {},
    canSave: false,
  })
  const draftRef = useRef({ body, fields, listDrafts })
  draftRef.current = { body, fields, listDrafts }
  // The draft whose save failed: autosave waits for the next edit instead of
  // retrying the same rejected write.
  const [failedDraft, setFailedDraft] = useState<typeof draftRef.current>()
  const saveFailed =
    failedDraft !== undefined &&
    failedDraft.body === body &&
    failedDraft.fields === fields &&
    failedDraft.listDrafts === listDrafts
  useEffect(() => {
    if (!dirty || busy || saveFailed) return
    const timer = window.setTimeout(() => {
      if (autosave.current.canSave) autosave.current.save()
    }, autosaveDelay)
    return () => window.clearTimeout(timer)
  }, [body, busy, dirty, fields, listDrafts, saveFailed])
  function reset() {
    clearRetainedDraft({ key: draftKey })
    void recovery.clear()
    setBody(undefined)
    setFields({})
    setListDrafts({})
  }
  async function perform(propsAction: {
    operation: () => Promise<{ entry?: StudioEntry }>
    clearsDraft?: boolean | (() => boolean)
    removed?: boolean
    onDone?: () => void
    onFailure?: () => void
  }) {
    if (busy) return
    setBusy(true)
    setFeedback(undefined)
    try {
      const result = await propsAction.operation()
      if (result.entry) {
        setBase(result.entry)
        await mutate({ entry: result.entry }, false)
      }
      const clears =
        typeof propsAction.clearsDraft === 'function'
          ? propsAction.clearsDraft()
          : propsAction.clearsDraft
      if (clears) reset()
      props.onChanged()
      if (propsAction.removed) props.onBack()
      propsAction.onDone?.()
    } catch (failure) {
      setFeedback(failure)
      propsAction.onFailure?.()
      await mutate().catch(() => undefined)
    } finally {
      setBusy(false)
    }
  }
  if (!entry)
    return (
      <ContentEditorLoading isLoading={isLoading} error={error} onBack={props.onBack} />
    )

  const metadata = { ...entry.metadata, ...fields }
  const write = (mutation: ContentMutation) => mutateEntry({ projectId, mutation })
  const runMutation = (mutation: ContentMutation) =>
    void perform({
      operation: () => write(mutation),
      removed: mutation.action === 'remove',
    })
  const canSave = dirty && !busy && !conflict && !error && !saveFailed
  const save = (onDone?: () => void) => {
    try {
      const saved = draftRef.current
      const patch: EditFields = { ...fields }
      listFields.forEach(([key]) => {
        if (listDrafts[key] !== undefined) patch[key] = split(listDrafts[key])
      })
      void perform({
        operation: () =>
          write({
            action: 'update',
            id,
            expected: entry.token,
            fields: patch,
            body,
          }),
        // Keep edits typed while the write was in flight; the next autosave
        // sends them against the new token.
        clearsDraft: () =>
          draftRef.current.body === saved.body &&
          draftRef.current.fields === saved.fields &&
          draftRef.current.listDrafts === saved.listDrafts,
        onDone,
        onFailure: () => setFailedDraft(saved),
      })
    } catch (failure) {
      setFeedback(failure)
    }
  }
  autosave.current = { save: () => save(), canSave }
  const changeField = <Key extends keyof EditFields>(key: Key, value: EditFields[Key]) =>
    setFields((previous) => ({ ...previous, [key]: value }))
  const useMedia = (name: string) =>
    studioMediaUrl({ projectId, id, name, token: entry.token })
  const upload = (file?: File) => {
    if (file && !dirty && !busy && !error)
      void perform({
        operation: () =>
          attachStudioMedia({
            reference: props.reference,
            token: entry.token,
            file,
          }),
      })
  }
  const mediaUrl = (source: string): string | undefined => {
    let path: string
    try {
      path = decodeURIComponent(source.split(/[?#]/)[0]!.replace(/^\.\//, ''))
    } catch {
      return undefined
    }
    return entry.media.some((asset) => asset.name === path && !asset.lfsPointer)
      ? useMedia(path)
      : undefined
  }
  // Inline images attach colocated media without touching index.md, so the
  // unsaved draft stays and rebases on the reloaded entry.
  const uploadImage = async (uploadProps: { file: File }) => {
    const { name } = uniqueMediaName({ fileName: uploadProps.file.name })
    const file = new File([uploadProps.file], name, {
      type: uploadProps.file.type,
    })
    await attachStudioMedia({
      reference: props.reference,
      token: entry.token,
      file,
    })
    const fresh = await contentApi<{ entry: StudioEntry }>({
      body: { operation: 'load', projectId, id },
    })
    setBase(fresh.entry)
    await mutate(fresh, false)
    props.onChanged()
    return { src: './' + encodeURIComponent(name) }
  }
  const discard = (confirm: () => void) =>
    dirty
      ? setConfirmation({
          title: 'Discard unsaved changes?',
          message: 'Your unsaved Markdown and metadata edits will be lost.',
          action: 'Discard changes',
          confirm,
        })
      : confirm()
  const disabled = dirty || busy || Boolean(error)
  const requestRemove = () =>
    setConfirmation({
      title: 'Remove post?',
      message:
        'The Markdown and all attachments in this directory will be removed from the repository checkout.',
      action: 'Remove post',
      confirm: () => {
        reset()
        return runMutation({
          action: 'remove',
          id,
          expected: entry.token,
          confirm: true,
        })
      },
    })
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
        publish={
          props.onOpenFile
            ? { reference: props.reference, onError: setFeedback }
            : undefined
        }
        actions={props.actions}
      />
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
      <div className='grid min-h-0 flex-1 overflow-auto @3xl:grid-cols-[minmax(0,1fr)_auto]'>
        <div className='flex min-h-96 min-w-0 flex-col gap-3 p-3 @3xl:min-h-0'>
          <Tabs value={bodyView} onValueChange={setBodyView} className='min-h-0 flex-1'>
            <PanelTabList animated aria-label='Body editor'>
              <PanelTabTrigger value='write'>Write</PanelTabTrigger>
              <PanelTabTrigger value='markdown'>Markdown</PanelTabTrigger>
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
                resolveImageUrl={mediaUrl}
                uploadImage={uploadImage}
                acceptedMediaTypes={CONTENT_ACCEPTED_MEDIA_TYPES}
                onUploadError={setFeedback}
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
          </Tabs>
        </div>
        {inspector && (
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
                onChange={(value) =>
                  changeField('status', editorialStatusSchema.parse(value))
                }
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
        )}
      </div>
      <StudioConfirm confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </div>
  )
}

function split(value: string) {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
}
