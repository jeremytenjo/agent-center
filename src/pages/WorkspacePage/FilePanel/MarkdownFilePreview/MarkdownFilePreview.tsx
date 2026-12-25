import { useEffect } from 'react'
import useSWR from 'swr'

import { Alert, AlertDescription } from '../../../../components/ui/alert'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Skeleton } from '../../../../components/ui/skeleton'
import { MarkdownView } from '../../../../components/markdown/MarkdownView/MarkdownView'
import { FileBreadcrumbs } from '../../../../modules/workspace/ui/FileEdit/FileBreadcrumbs'
import { projectFileSwrKey } from '../../../../modules/workspace/lib/workspaceProjectFile/workspaceProjectFile'
import { apiGet } from '../../../../utils/api/api/api'
import { useFileRevision } from '../utils/useFileRevision/useFileRevision'

/** Front matter is file metadata, not part of the document a reader sees. */
const withoutFrontMatter = (text: string): string =>
  text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '')

/**
 * A Markdown file rendered as a document. It shows the saved file and loads it
 * again when an agent, terminal or editor changes it on disk.
 */
export function MarkdownFilePreview(props: { path: string; unsaved: boolean }) {
  const key = projectFileSwrKey(props.path)
  const { data, error, mutate } = useSWR<{ text: string }>(
    key,
    (path: string) => apiGet<{ text: string }>({ path }),
    { revalidateOnFocus: false },
  )
  const { revision } = useFileRevision({ path: props.path })
  useEffect(() => {
    if (revision) void mutate()
  }, [revision, mutate])

  return (
    <div className='flex size-full min-h-0 flex-col'>
      <div className='flex h-8 shrink-0 items-center gap-2 border-b border-border px-3'>
        <FileBreadcrumbs path={props.path} />
      </div>
      <div className='min-h-0 flex-1 overflow-auto'>
        <div className='mx-auto flex w-full max-w-3xl flex-col gap-3 px-6 py-5'>
          {props.unsaved ? (
            <Alert>
              <AlertDescription>
                This preview shows the saved file. Save to see your latest edits.
              </AlertDescription>
            </Alert>
          ) : null}
          {error && !data ? (
            <ErrorMessage
              message={`Could not load this file: ${error instanceof Error ? error.message : String(error)}`}
            />
          ) : data ? (
            <MarkdownView markdown={withoutFrontMatter(data.text)} />
          ) : (
            <div
              role='status'
              aria-label='Loading preview'
              className='flex flex-col gap-3'
            >
              <Skeleton className='h-7 w-2/5' />
              <Skeleton className='h-4 w-full' />
              <Skeleton className='h-4 w-11/12' />
              <Skeleton className='h-4 w-4/5' />
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
