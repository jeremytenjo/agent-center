import { lazy, type RefObject, Suspense, useMemo, useRef, useState } from 'react'
import { SaveIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { Skeleton } from '../../../../components/ui/skeleton'
import { ErrorState } from '../../../../components/ui/Ui'
import { apiUrl } from '../../../../utils/api/api/api'
import { getProjectMedia } from '../../../../utils/project/projectMedia/projectMedia'
import { useActiveWorkspaceId } from '../../../workspace/lib/workspaceScope/workspaceScope'
import {
  FilePreviewBody,
  FilePreviewSkeleton,
  type PreviewedFile,
  useFilePreview,
} from '../../../workspace/ui/FilePreview/FilePreview'
import type { ChatFileLink } from '../../lib/chatFileLinks/chatFileLinks'

const FileEdit = lazy(() =>
  import('../../../workspace/ui/FileEdit/FileEdit').then((module) => ({
    default: module.FileEdit,
  })),
)

const fileName = (path: string): string => path.split('/').pop() ?? path

/** Loads a project media file (image, video, audio, PDF) as a `File` for preview. */
function MediaFileBody(props: { path: string; contentType: string }) {
  const workspaceId = useActiveWorkspaceId()
  const attachment = useMemo<PreviewedFile>(
    () => ({ filename: fileName(props.path), mimeType: props.contentType, size: 0 }),
    [props.path, props.contentType],
  )
  const { file, url, error, retry } = useFilePreview({
    attachment,
    load: async (signal) => {
      const response = await fetch(
        apiUrl(
          `/api/project/media?path=${encodeURIComponent(props.path)}&workspace=${encodeURIComponent(workspaceId)}`,
        ),
        { signal, headers: { 'X-Ac-Workspace': workspaceId } },
      )
      if (!response.ok) throw new Error(`Could not load ${attachment.filename}.`)
      return new File([await response.blob()], attachment.filename, {
        type: props.contentType,
      })
    },
  })
  return (
    <div className='min-h-0 flex-1 overflow-y-auto rounded-md border bg-background'>
      {error ? (
        <div className='p-4'>
          <ErrorState message={error} onRetry={retry} />
        </div>
      ) : file && url ? (
        <FilePreviewBody file={file} url={url} hint='Open it on your Mac instead.' />
      ) : (
        <FilePreviewSkeleton attachment={attachment} />
      )}
    </div>
  )
}

/** Any other project file opens in the editor, with a Save action once edited. */
function EditableFileBody(props: {
  link: ChatFileLink
  onDirtyChange: (dirty: boolean) => void
  saveRef: RefObject<(() => void) | null>
}) {
  return (
    <div className='min-h-0 flex-1 overflow-hidden rounded-md border bg-background'>
      <Suspense
        fallback={
          <div
            role='status'
            aria-label='Loading editor'
            className='flex flex-col gap-2.5 p-4'
          >
            <Skeleton className='h-4 w-48' />
            <Skeleton className='h-4 w-64 max-w-full' />
            <Skeleton className='h-4 w-56 max-w-full' />
          </div>
        }
      >
        <FileEdit
          path={props.link.path}
          line={props.link.line}
          column={props.link.column}
          onDirtyChange={props.onDirtyChange}
          saveRef={props.saveRef}
        />
      </Suspense>
    </div>
  )
}

/**
 * Opens a file a chat message links to in a modal, for the phone layout where
 * there is no workspace Browser panel beside the chat. Media files (images,
 * video, audio, PDFs) are previewed; anything else opens in the editor.
 */
export function ChatFileDialog(props: {
  link: ChatFileLink | null
  onClose: () => void
}) {
  const [dirty, setDirty] = useState(false)
  const saveRef = useRef<(() => void) | null>(null)
  const { link } = props
  const media = link ? getProjectMedia({ path: link.path }).media : undefined
  return (
    <Dialog
      open={link !== null}
      onOpenChange={(open) => {
        if (open) return
        setDirty(false)
        props.onClose()
      }}
    >
      <DialogContent className='flex h-[85vh] flex-col gap-3 sm:max-w-4xl'>
        <DialogHeader className='flex-row items-center gap-3 pr-8'>
          <div className='flex min-w-0 flex-1 flex-col gap-0.5 text-left'>
            <DialogTitle className='truncate'>
              {link ? fileName(link.path) : 'File'}
            </DialogTitle>
            <DialogDescription className='truncate font-mono text-xs'>
              {link?.path ?? ''}
            </DialogDescription>
          </div>
          {dirty ? (
            <Button
              type='button'
              size='sm'
              className='shrink-0 touch-manipulation'
              onClick={() => saveRef.current?.()}
            >
              <SaveIcon data-icon='inline-start' />
              Save
            </Button>
          ) : null}
        </DialogHeader>
        {link && media ? (
          <MediaFileBody
            key={link.path}
            path={link.path}
            contentType={media.contentType}
          />
        ) : link ? (
          <EditableFileBody
            key={link.path}
            link={link}
            onDirtyChange={setDirty}
            saveRef={saveRef}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
