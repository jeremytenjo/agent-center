import { lazy, Suspense, useContext, useEffect, useState } from 'react'
import { type IDockviewPanelHeaderProps, type IDockviewPanelProps } from 'dockview-react'
import { EyeIcon, FileIcon, XIcon } from 'lucide-react'
import { FileBreadcrumbs } from '../../../modules/workspace/ui/FileEdit/FileBreadcrumbs'
import { Button } from '../../../components/ui/button'
import { ErrorMessage } from '../../../components/ui/ErrorMessage/ErrorMessage'
import { PinStateIcon } from '../../../components/ui/PinStateIcon'
import { apiUrl } from '../../../utils/api/api/api'
import { getProjectMedia } from '../../../utils/project/projectMedia/projectMedia'
import { ZoomableImage } from '../../../components/ui/ZoomableImage/ZoomableImage'
import { Skeleton } from '../../../components/ui/skeleton'
import { WorkspaceIdentityContext, closePanel } from '../workspaceDockContext'
import { useFileRevision } from './utils/useFileRevision/useFileRevision'
import { MarkdownFilePreview } from './MarkdownFilePreview/MarkdownFilePreview'
import { isMarkdownPath } from './utils/isMarkdownPath/isMarkdownPath'

export const FileEdit = lazy(() =>
  import('../../../modules/workspace/ui/FileEdit/FileEdit').then((module) => ({
    default: module.FileEdit,
  })),
)

export type FileParams = {
  path: string
  line?: number
  column?: number
  dirty?: boolean
  pinned?: boolean
  /** A Markdown file shown rendered instead of as source. */
  preview?: boolean
}
export function FilePanel(props: IDockviewPanelProps<FileParams>) {
  const workspaceId = useContext(WorkspaceIdentityContext)
  const { media } = getProjectMedia({ path: props.params.path })
  const { revision } = useFileRevision({ path: props.params.path })
  const [failed, setFailed] = useState(false)
  useEffect(() => setFailed(false), [props.params.path, workspaceId, revision])
  if (media) {
    // The revision changes the URL when the file changes on disk, so the
    // preview loads the new contents instead of keeping the first ones.
    const source = apiUrl(
      `/api/project/media?path=${encodeURIComponent(props.params.path)}&workspace=${encodeURIComponent(workspaceId)}&revision=${revision}`,
    )
    const filename = props.params.path.split('/').pop() ?? props.params.path
    return (
      <div className='flex size-full min-h-0 flex-col'>
        <div className='border-b border-border px-3 py-2'>
          <FileBreadcrumbs path={props.params.path} />
        </div>
        {failed ? (
          <div className='p-4'>
            <ErrorMessage message='Could not preview this file.' />
          </div>
        ) : media.kind === 'pdf' ? (
          <iframe
            title={filename}
            src={source}
            className='min-h-0 w-full flex-1 border-0'
          />
        ) : media.kind === 'image' ? (
          <ZoomableImage
            src={source}
            alt={filename}
            className='min-h-0 flex-1'
            contentClassName='p-4'
            onError={() => setFailed(true)}
          />
        ) : (
          <div className='flex min-h-0 flex-1 items-center justify-center overflow-auto p-4'>
            {media.kind === 'video' ? (
              <video
                src={source}
                controls
                preload='metadata'
                onError={() => setFailed(true)}
                className='max-h-full max-w-full'
                aria-label={filename}
              />
            ) : (
              <audio
                src={source}
                controls
                preload='metadata'
                onError={() => setFailed(true)}
                className='w-full max-w-xl'
                aria-label={filename}
              />
            )}
          </div>
        )}
      </div>
    )
  }
  const { preview, dirty } = useFileTabParams(props)
  const previewing = preview && isMarkdownPath(props.params.path)
  // The editor stays mounted under the preview, so unsaved edits survive it.
  return (
    <>
      {previewing ? (
        <MarkdownFilePreview path={props.params.path} unsaved={dirty} />
      ) : null}
      <div className={previewing ? 'hidden' : 'contents'}>{editor(props)}</div>
    </>
  )
}

function editor(props: IDockviewPanelProps<FileParams>) {
  return (
    <Suspense
      fallback={
        <div
          role='status'
          aria-label='Loading editor'
          className='flex h-full min-h-0 flex-col bg-background'
        >
          <div className='flex h-8 shrink-0 items-center gap-2 border-b border-border px-3'>
            <FileBreadcrumbs path={props.params.path} />
          </div>
          <div className='flex flex-1 flex-col gap-2.5 p-4'>
            <Skeleton className='h-4 w-48' />
            <Skeleton className='h-4 w-80 max-w-full' />
            <Skeleton className='h-4 w-64 max-w-full' />
            <Skeleton className='h-4 w-96 max-w-full' />
            <Skeleton className='h-4 w-56 max-w-full' />
            <Skeleton className='h-4 w-72 max-w-full' />
          </div>
          <div className='h-6 shrink-0 border-t border-border bg-muted/40' />
        </div>
      }
    >
      <FileEdit
        path={props.params.path}
        line={props.params.line}
        column={props.params.column}
        onDirtyChange={(dirty) => {
          if (((props.api.getParameters() as FileParams).dirty ?? false) !== dirty)
            props.api.updateParameters({ ...props.api.getParameters(), dirty })
        }}
      />
    </Suspense>
  )
}
/** The tab's live dirty, pinned and preview state, which the tab menu and editor change. */
function useFileTabParams(props: {
  api: IDockviewPanelProps<FileParams>['api']
  params: FileParams
}) {
  const read = (params: FileParams) => ({
    dirty: params.dirty === true,
    pinned: params.pinned === true,
    preview: params.preview === true,
  })
  const [state, setState] = useState(() => read(props.params))
  useEffect(() => {
    setState(read(props.params))
    const subscription = props.api.onDidParametersChange((params) =>
      setState(read(params as FileParams)),
    )
    return () => subscription.dispose()
    // read is pure; the params it reads are the dependencies.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.api, props.params.dirty, props.params.pinned, props.params.preview])
  return state
}

export function FileTab(props: IDockviewPanelHeaderProps<FileParams>) {
  const { dirty, pinned, preview } = useFileTabParams(props)
  const previewing = preview && isMarkdownPath(props.params.path)
  return (
    <div className='flex h-full items-center gap-1 pr-0.5 pl-2'>
      {pinned ? (
        <PinStateIcon
          pinned
          label='Pinned'
          className='size-3 shrink-0 text-muted-foreground'
        />
      ) : null}
      {previewing ? (
        <EyeIcon aria-label='Preview' className='size-3.5 text-muted-foreground' />
      ) : (
        <FileIcon className='size-3.5 text-muted-foreground' />
      )}
      <span className='max-w-48 truncate text-sm' title={props.params.path}>
        {props.api.title}
        {dirty ? ' •' : ''}
      </span>
      {!pinned ? (
        <Button
          variant='ghost'
          size='icon-xs'
          aria-label={`Close ${props.api.title}`}
          onClick={(event) => {
            event.stopPropagation()
            const panel = props.containerApi.getPanel(props.api.id)
            if (panel) closePanel({ panel })
          }}
        >
          <XIcon />
        </Button>
      ) : null}
    </div>
  )
}
