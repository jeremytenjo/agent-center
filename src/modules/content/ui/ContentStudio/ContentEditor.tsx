import { useEffect, useLayoutEffect, useState } from 'react'
import useSWR from 'swr'
import { ArrowLeftIcon, SaveIcon, PanelRightIcon } from 'lucide-react'
import { Button } from '../../../../components/ui/button'
import { Badge } from '../../../../components/ui/badge'
import { Textarea } from '../../../../components/ui/textarea'
import { Skeleton } from '../../../../components/ui/skeleton'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../../../../components/ui/tabs'
import {
  editorialStatusSchema,
  type ContentMetadata,
} from '../../../../schemas/content.schema'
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
import { ConversationFields, PublicationFields } from './ContentMetadataFields'
import {
  ContentEvidenceInspector,
  WritingContextInspector,
  WritingReferences,
} from './ContentEvidenceInspector'

import { useContentRecovery } from './useContentRecovery/useContentRecovery'
import { PublishingInspector } from './Publishing/PublishingInspector'
import { GeneratedContentInspector } from './GeneratedContentInspector'
import { MarkdownEditor } from '../../../../components/MarkdownEditor/MarkdownEditor'
import { uniqueMediaName } from '../../../../lib/uniqueMediaName/uniqueMediaName'

type EditFields = NonNullable<Extract<ContentMutation, { action: 'update' }>['fields']>
type EditorialDraft = {
  reference: ContentReference
  base: StudioEntry
  body?: string
  fields: EditFields
  listDrafts: Record<string, string>
  releaseDrafts: Record<string, string>
}
const retainedDrafts = new Map<string, EditorialDraft>()

export function retainedContentReferences() {
  const references: Partial<Record<StudioEntry['category'], ContentReference>> = {}
  retainedDrafts.forEach((draft) => {
    references[draft.base.category] = draft.reference
  })
  return references
}

function warnBeforeDiscardingDrafts(event: BeforeUnloadEvent) {
  if (!retainedDrafts.size) return
  event.preventDefault()
  event.returnValue = ''
}

function clearRetainedDraft(props: { key: string }) {
  retainedDrafts.delete(props.key)
  if (!retainedDrafts.size)
    window.removeEventListener('beforeunload', warnBeforeDiscardingDrafts)
}

const listFields = [
  ['tags', 'Tags'],
  ['audience', 'Audience'],
  ['destinations', 'Publishing destinations'],
  ['contexts', 'Development context IDs'],
  ['features', 'Associated features'],
  ['relatedPosts', 'Related content IDs'],
  ['revisions', 'Git revisions'],
  ['knowledgeRecords', 'Knowledge record IDs'],
] as const
const releaseLists = [
  ['verifiedRevisions', 'Verified revisions'],
  ['approvedMergeReviews', 'Approved merge reviews'],
  ['mergedRevisions', 'Merged revisions'],
  ['targetBranches', 'Target branches'],
] as const
const releaseText = [
  ['identifier', 'Release identifier'],
  ['releaseEvidence', 'Release evidence URL'],
  ['deploymentEvidence', 'Deployment evidence URL'],
] as const

export function ContentEditor(props: {
  reference: ContentReference
  projectName: string
  active: boolean
  onBack: () => void
  onChanged: () => void
  onGenerate?: () => void
  onOpenFile?: (path: string) => void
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
  const [releaseDrafts, setReleaseDrafts] = useState(restored?.releaseDrafts ?? {})
  const [inspector, setInspector] = useState(true)
  const [busy, setBusy] = useState(false)
  const [feedback, setFeedback] = useState<unknown>()
  const [owner, setOwner] = useState('')
  const [slug, setSlug] = useState('')
  const [mediaRename, setMediaRename] = useState<{ name: string; to: string }>()
  const [confirmation, setConfirmation] = useState<StudioConfirmation | null>(null)
  const [bodyView, setBodyView] = useState('write')
  const dirty =
    body !== undefined ||
    [fields, listDrafts, releaseDrafts].some((item) => Object.keys(item).length > 0)
  const latest = data?.entry
  const entry = base ?? latest
  const recovery = useContentRecovery({
    active: props.active,
    reference: props.reference,
    draft:
      dirty && entry
        ? { token: entry.token, body, fields, listDrafts, releaseDrafts }
        : undefined,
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
      releaseDrafts,
    })
    window.addEventListener('beforeunload', warnBeforeDiscardingDrafts)
  }, [body, dirty, draftKey, entry, fields, id, listDrafts, projectId, releaseDrafts])
  function reset() {
    clearRetainedDraft({ key: draftKey })
    void recovery.clear()
    setBody(undefined)
    setFields({})
    setListDrafts({})
    setReleaseDrafts({})
  }
  async function perform(propsAction: {
    operation: () => Promise<{ entry?: StudioEntry }>
    clearsDraft?: boolean
    removed?: boolean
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
      if (propsAction.clearsDraft) reset()
      props.onChanged()
      if (propsAction.removed) props.onBack()
    } catch (failure) {
      setFeedback(failure)
      await mutate().catch(() => undefined)
    } finally {
      setBusy(false)
    }
  }
  if (!entry)
    return (
      <div className='flex flex-col gap-3 p-3'>
        <Button size='sm' variant='outline' className='self-start' onClick={props.onBack}>
          <ArrowLeftIcon />
          Back to list
        </Button>
        <StudioError error={error} />
        {isLoading && <Skeleton className='h-36' />}
      </div>
    )

  const metadata = { ...entry.metadata, ...fields }
  const write = (mutation: ContentMutation) => mutateEntry({ projectId, mutation })
  const runMutation = (mutation: ContentMutation) =>
    void perform({
      operation: () => write(mutation),
      removed: mutation.action === 'remove',
    })
  const save = () => {
    try {
      const patch: EditFields = { ...fields }
      listFields.forEach(([key]) => {
        if (listDrafts[key] !== undefined) patch[key] = split(listDrafts[key])
      })
      if (Object.keys(releaseDrafts).length) {
        const release: NonNullable<ContentMetadata['release']> = {
          verifiedRevisions: [],
          approvedMergeReviews: [],
          mergedRevisions: [],
          targetBranches: [],
          ...entry.metadata.release,
        }
        releaseLists.forEach(([key]) => {
          if (releaseDrafts[key] !== undefined) release[key] = split(releaseDrafts[key])
        })
        releaseText.forEach(([key]) => {
          if (releaseDrafts[key] !== undefined)
            release[key] = releaseDrafts[key].trim() || undefined
        })
        patch.release = release
      }
      void perform({
        operation: () =>
          write({ action: 'update', id, expected: entry.token, fields: patch, body }),
        clearsDraft: true,
      })
    } catch (failure) {
      setFeedback(failure)
    }
  }
  const changeField = <Key extends keyof EditFields>(key: Key, value: EditFields[Key]) =>
    setFields((previous) => ({ ...previous, [key]: value }))
  const useMedia = (name: string) =>
    studioMediaUrl({ projectId, id, name, token: entry.token })
  const upload = (file?: File) => {
    if (file && !dirty && !busy && !error)
      void perform({
        operation: () =>
          attachStudioMedia({ reference: props.reference, token: entry.token, file }),
      })
  }
  const mediaUrl = (source: string): string | undefined => {
    let path: string
    try {
      path = decodeURIComponent(source.replace(/^\.\//, ''))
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
    const file = new File([uploadProps.file], name, { type: uploadProps.file.type })
    await attachStudioMedia({ reference: props.reference, token: entry.token, file })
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
      <div className='flex flex-wrap items-center gap-2 border-b px-3 py-2'>
        <Button
          size='sm'
          variant='ghost'
          onClick={() =>
            discard(() => {
              reset()
              props.onBack()
            })
          }
          disabled={busy}
        >
          <ArrowLeftIcon />
          Back to list
        </Button>
        <span className='min-w-0 flex-1 truncate text-xs text-muted-foreground'>
          {props.projectName} / {entry.featureId ?? 'Project content'}
        </span>
        <Badge variant='secondary' aria-live='polite'>
          {busy ? 'Working…' : dirty ? 'Unsaved changes' : 'Saved'}
        </Badge>
        {props.onGenerate && (
          <Button
            size='sm'
            variant='outline'
            disabled={busy || dirty}
            onClick={props.onGenerate}
          >
            Generate from entry
          </Button>
        )}
        <Button
          size='sm'
          variant='outline'
          onClick={() => setInspector(!inspector)}
          aria-pressed={inspector}
        >
          <PanelRightIcon />
          Inspector
        </Button>
        <Button
          size='sm'
          onClick={save}
          disabled={!dirty || busy || conflict || Boolean(error)}
        >
          <SaveIcon />
          Save
        </Button>
      </div>
      {recovery.recovered && (
        <div className='flex flex-col gap-2 border-b p-3'>
          <p className='font-medium'>Unsaved edits from an earlier session</p>
          {recovery.recovered.conflict && (
            <StudioSection title='Compare recovered Markdown'>
              <p className='text-muted-foreground'>
                The repository changed. Review these edits before applying them to the
                current version.
              </p>
              <Textarea
                readOnly
                aria-label='Recovered Markdown'
                value={recovery.recovered.draft.body ?? ''}
              />
              <Textarea readOnly aria-label='Current Markdown' value={entry.body} />
            </StudioSection>
          )}
          <div className='flex flex-wrap gap-2'>
            <Button
              size='sm'
              variant='outline'
              disabled={busy}
              onClick={() => {
                const recovered = recovery.recovered
                if (!recovered) return
                const restore = () => {
                  setBase(entry)
                  setBody(recovered.draft.body)
                  setFields(recovered.draft.fields as EditFields)
                  setListDrafts(recovered.draft.listDrafts)
                  setReleaseDrafts(recovered.draft.releaseDrafts)
                  recovery.hideRecovery()
                }
                if (recovered.conflict)
                  setConfirmation({
                    title: 'Apply recovered edits to the current entry?',
                    message:
                      'The recovered Markdown and changed fields will replace their current values if you save.',
                    action: 'Apply edits for review',
                    confirm: restore,
                  })
                else restore()
              }}
            >
              {recovery.recovered.conflict ? 'Apply edits for review' : 'Restore edits'}
            </Button>
            <Button size='sm' variant='ghost' onClick={() => void recovery.clear()}>
              Discard recovered edits
            </Button>
          </div>
        </div>
      )}
      {recovery.error != null && (
        <div className='p-3'>
          <StudioError error={recovery.error} />
        </div>
      )}
      {(feedback || error || conflict) && (
        <div className='flex shrink-0 flex-col gap-2 border-b p-3'>
          <StudioError
            error={
              feedback ??
              error ??
              'This entry changed on disk. Compare the current Markdown and review your changes before saving.'
            }
          />
          <div className='flex flex-wrap gap-2'>
            <Button
              size='sm'
              variant='outline'
              disabled={busy}
              onClick={() =>
                discard(() => {
                  reset()
                  setFeedback(undefined)
                  void mutate()
                })
              }
            >
              Reload from disk
            </Button>
            {conflict && latest && (
              <Button
                size='sm'
                variant='outline'
                onClick={() =>
                  setConfirmation({
                    title: 'Apply your edits over the newer revision?',
                    message:
                      'Your changed fields and any edited Markdown will override the same fields on disk when you next save. Review both versions first.',
                    action: 'Keep my edits',
                    confirm: () => {
                      setBase(latest)
                      setFeedback(undefined)
                    },
                  })
                }
              >
                Keep my edits for review
              </Button>
            )}
          </div>
          {conflict && latest && (
            <StudioSection title='Current file on disk'>
              <p>
                {latest.metadata.title} · {latest.metadata.status}
              </p>
              <Textarea
                readOnly
                aria-label='Current Markdown on disk'
                value={latest.body}
              />
            </StudioSection>
          )}
        </div>
      )}
      <div className='grid min-h-0 flex-1 overflow-auto @3xl:grid-cols-[minmax(0,1fr)_auto]'>
        <div className='flex min-h-96 min-w-0 flex-col gap-3 p-3 @3xl:min-h-0'>
          <StudioText
            label='Title'
            value={metadata.title}
            onChange={(value) => changeField('title', value)}
            disabled={busy}
          />
          <Tabs value={bodyView} onValueChange={setBodyView} className='min-h-0 flex-1'>
            <TabsList variant='line' aria-label='Body editor'>
              <TabsTrigger value='write'>Write</TabsTrigger>
              <TabsTrigger value='markdown'>Markdown</TabsTrigger>
            </TabsList>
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
                label='Content type'
                value={metadata.type}
                onChange={(value) => changeField('type', value)}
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
              {listFields.slice(0, 3).map(([key, label]) => (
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
            <StudioSection title='Associations'>
              {listFields.slice(3).map(([key, label]) => (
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
              <ConversationFields
                records={metadata.conversations}
                disabled={busy}
                onChange={(records) => changeField('conversations', records)}
              />
            </StudioSection>
            <StudioSection title='Publishing' lazy>
              <PublishingInspector
                entry={entry}
                reference={props.reference}
                disabled={disabled}
                onRecorded={() => {
                  void mutate()
                }}
              />
            </StudioSection>
            <StudioSection title='Evidence' lazy>
              <ContentEvidenceInspector
                reference={props.reference}
                active={props.active}
                localProject={Boolean(props.onOpenFile)}
                entry={entry}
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
            <StudioSection title='Writing profile and strategy' lazy>
              <WritingReferences
                projectId={projectId}
                active={props.active}
                metadata={metadata}
                disabled={busy}
                onChange={changeField}
              />
              <WritingContextInspector
                active={props.active}
                projectId={projectId}
                metadata={{
                  ...metadata,
                  audience:
                    listDrafts.audience === undefined
                      ? metadata.audience
                      : split(listDrafts.audience),
                }}
              />
            </StudioSection>
            <StudioSection title='Media' lazy>
              <label className='flex flex-col gap-1 text-xs'>
                Attach local file
                <input
                  type='file'
                  disabled={disabled}
                  onChange={(event) => {
                    upload(event.target.files?.[0])
                    event.target.value = ''
                  }}
                  className='max-w-full text-sm file:mr-2'
                />
              </label>
              <p className='text-xs text-muted-foreground'>
                {dirty
                  ? 'Save edits before changing attachments.'
                  : 'Drop a file into the editor or select one above.'}
              </p>
              {entry.media.map((asset) => (
                <div key={asset.name} className='flex flex-col gap-2 border-b pb-2'>
                  <div className='break-all font-medium'>{asset.name}</div>
                  <div className='text-xs text-muted-foreground'>
                    {new Intl.NumberFormat(undefined, {
                      style: 'unit',
                      unit: 'kilobyte',
                      maximumFractionDigits: 1,
                    }).format(asset.size / 1024)}
                    {asset.lfsPointer ? ' · Git LFS pointer' : ''}
                  </div>
                  {!asset.lfsPointer &&
                    props.active &&
                    (/\.(png|jpe?g|gif|webp|avif)$/i.test(asset.name) ? (
                      <img
                        src={useMedia(asset.name)}
                        alt={asset.name}
                        loading='lazy'
                        className='h-24 w-full object-contain'
                      />
                    ) : /\.(mp4|mov|webm)$/i.test(asset.name) ? (
                      <video
                        aria-label={asset.name}
                        controls
                        preload='none'
                        src={useMedia(asset.name)}
                        className='max-h-44'
                      />
                    ) : null)}
                  <StudioText
                    label={'Alt text for ' + asset.name}
                    value={
                      metadata.media.find((item) => item.path === asset.name)?.alt ?? ''
                    }
                    disabled={busy}
                    onChange={(alt) => {
                      changeField('media', [
                        ...metadata.media.filter((item) => item.path !== asset.name),
                        { path: asset.name, alt: alt || undefined },
                      ])
                    }}
                  />
                  <div className='flex flex-wrap gap-1'>
                    <Button
                      size='xs'
                      variant='outline'
                      disabled={busy}
                      onClick={() =>
                        setBody(
                          (body ?? entry.body) +
                            '\n\n' +
                            (/\.(png|jpe?g|gif|webp|avif)$/i.test(asset.name)
                              ? '!'
                              : '') +
                            `[${asset.name}](./${encodeURIComponent(asset.name)})`,
                        )
                      }
                    >
                      Insert reference
                    </Button>
                    <Button
                      size='xs'
                      variant='outline'
                      disabled={disabled}
                      onClick={() => setMediaRename({ name: asset.name, to: asset.name })}
                    >
                      Rename
                    </Button>
                    <Button
                      size='xs'
                      variant='ghost'
                      disabled={disabled}
                      onClick={() =>
                        setConfirmation({
                          title: 'Remove attachment?',
                          message:
                            asset.name +
                            ' will be removed from the repository directory.',
                          action: 'Remove attachment',
                          confirm: () =>
                            runMutation({
                              action: 'remove-media',
                              id,
                              expected: entry.token,
                              name: asset.name,
                              confirm: true,
                            }),
                        })
                      }
                    >
                      Remove
                    </Button>
                  </div>
                </div>
              ))}
              {mediaRename && (
                <form
                  className='flex flex-col gap-2'
                  onSubmit={(event) => {
                    event.preventDefault()
                    runMutation({
                      action: 'rename-media',
                      id,
                      expected: entry.token,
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
                  <Button type='submit' size='sm' disabled={disabled}>
                    Rename attachment
                  </Button>
                </form>
              )}
            </StudioSection>
            <StudioSection title='Publication and release'>
              <p className='text-xs text-muted-foreground'>
                Anyone with repository access can read drafts saved there. Confirm remote
                repository visibility separately.
              </p>
              {entry.category === 'changelog' && (
                <>
                  {releaseLists.map(([key, label]) => (
                    <StudioText
                      key={key}
                      label={label}
                      value={
                        releaseDrafts[key] ??
                        entry.metadata.release?.[key]?.join(', ') ??
                        ''
                      }
                      onChange={(value) =>
                        setReleaseDrafts((previous) => ({ ...previous, [key]: value }))
                      }
                      disabled={busy}
                    />
                  ))}
                  {releaseText.map(([key, label]) => (
                    <StudioText
                      key={key}
                      label={label}
                      value={releaseDrafts[key] ?? entry.metadata.release?.[key] ?? ''}
                      onChange={(value) =>
                        setReleaseDrafts((previous) => ({ ...previous, [key]: value }))
                      }
                      disabled={busy}
                    />
                  ))}
                  <p className='text-xs text-muted-foreground'>
                    Record release and deployment evidence separately. Deployment requires
                    its own evidence.
                  </p>
                </>
              )}
              <PublicationFields
                records={metadata.publications}
                disabled={busy}
                onChange={(records) => changeField('publications', records)}
              />
            </StudioSection>
            <StudioSection title='Ownership and lifecycle'>
              <StudioText
                label='Repository directory name'
                value={slug}
                onChange={setSlug}
                placeholder={entry.path.split('/').at(-1)}
                disabled={disabled}
              />
              <Button
                size='sm'
                variant='outline'
                disabled={
                  disabled || !slug.trim() || slug.trim() === entry.path.split('/').at(-1)
                }
                onClick={() =>
                  runMutation({
                    action: 'rename',
                    id,
                    expected: entry.token,
                    slug: slug.trim(),
                  })
                }
              >
                Rename directory
              </Button>
              <StudioText
                label='New owner feature ID'
                value={owner}
                onChange={setOwner}
                placeholder='Leave blank for project ownership'
                disabled={disabled}
              />
              <Button
                size='sm'
                variant='outline'
                disabled={disabled || (owner.trim() || undefined) === entry.featureId}
                onClick={() =>
                  setConfirmation({
                    title: 'Move content ownership?',
                    message:
                      'The Markdown and all attached media will move to ' +
                      (owner.trim() || 'project content') +
                      ' in ' +
                      props.projectName +
                      '.',
                    action: 'Move content',
                    confirm: () =>
                      runMutation({
                        action: 'reassociate',
                        id,
                        expected: entry.token,
                        featureId: owner.trim() || null,
                      }),
                  })
                }
              >
                Change owner
              </Button>
              <Button
                size='sm'
                variant='outline'
                disabled={disabled}
                onClick={() =>
                  runMutation(
                    entry.metadata.status === 'archived'
                      ? { action: 'restore', id, expected: entry.token }
                      : { action: 'archive', id, expected: entry.token },
                  )
                }
              >
                {entry.metadata.status === 'archived'
                  ? 'Restore as draft'
                  : 'Archive entry'}
              </Button>
              <Button
                size='sm'
                variant='destructive'
                disabled={disabled}
                onClick={() =>
                  setConfirmation({
                    title: 'Remove content entry?',
                    message:
                      'The Markdown and all attachments in this directory will be removed from the repository checkout.',
                    action: 'Remove entry',
                    confirm: () =>
                      runMutation({
                        action: 'remove',
                        id,
                        expected: entry.token,
                        confirm: true,
                      }),
                  })
                }
              >
                Remove entry
              </Button>
            </StudioSection>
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
