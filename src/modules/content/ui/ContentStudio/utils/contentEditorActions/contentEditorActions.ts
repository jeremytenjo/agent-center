import type { ContentMutation } from '../../../../core/content/contentRepository/contentRepository'
import {
  attachStudioMedia,
  contentApi,
  mutateEntry,
  studioMediaUrl,
  type ContentReference,
  type StudioEntry,
} from '../../studioApi'
import { listFields } from '../contentListFields/contentListFields'
import { uniqueMediaName } from '../../../../../../utils/project/uniqueMediaName/uniqueMediaName'
import { type EditFields } from '../retainedContentDrafts/retainedContentDrafts'
import type { useContentDraft } from '../../useContentDraft/useContentDraft'

/** Saving, media and removal for the loaded post; built each render after the entry loads. */
export function contentEditorActions(props: {
  draft: ReturnType<typeof useContentDraft>
  entry: StudioEntry
  reference: ContentReference
  onChanged: () => void
}) {
  const { draft, entry } = props
  const {
    projectId,
    id,
    fields,
    listDrafts,
    body,
    dirty,
    busy,
    error,
    conflict,
    saveFailed,
    draftRef,
    perform,
    setFeedback,
    setFailedDraft,
    setBase,
    mutate,
    setConfirmation,
    reset,
  } = draft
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
  return {
    runMutation,
    canSave,
    save,
    useMedia,
    upload,
    mediaUrl,
    uploadImage,
    discard,
    disabled,
    requestRemove,
  }
}

function split(value: string) {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
}
