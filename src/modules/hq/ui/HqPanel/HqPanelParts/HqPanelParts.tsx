import { useEffect, useState } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../../../components/ui/alert-dialog'
import { Button } from '../../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../components/ui/dialog'
import { Input } from '../../../../../components/ui/input'
import { Skeleton } from '../../../../../components/ui/skeleton'
import type { HqPageSummary } from '../../../../../schemas/hq.schema'

export type HqCreating = { kind: 'page' | 'folder'; parentId?: string }

export function HqPanelSkeleton(props: { phone: boolean }) {
  return props.phone ? (
    <div
      role='status'
      aria-label='Loading HQ'
      className='flex h-full min-h-0 flex-col gap-3 p-4'
    >
      <Skeleton className='h-10 w-full rounded-md' />
      <div className='flex flex-col gap-2'>
        {['w-4/5', 'w-3/4', 'w-2/3', 'w-5/6', 'w-3/5'].map((width, index) => (
          <div key={index} className='flex items-center gap-2.5 px-2 py-2'>
            <Skeleton className='size-4 shrink-0 rounded' />
            <Skeleton className={`h-4 ${width}`} />
          </div>
        ))}
      </div>
    </div>
  ) : (
    <div role='status' aria-label='Loading HQ' className='flex h-full min-h-0'>
      <aside className='flex w-56 shrink-0 flex-col gap-3 border-r p-2'>
        <Skeleton className='h-8 w-full rounded-md' />
        <div className='flex flex-col gap-1.5'>
          <div className='flex items-center justify-between px-1'>
            <Skeleton className='h-3.5 w-14' />
            <Skeleton className='size-5 rounded' />
          </div>
          {['w-4/5', 'w-3/4', 'w-2/3', 'w-5/6', 'w-3/5'].map((width, index) => (
            <div key={index} className='flex items-center gap-2 px-2 py-1'>
              <Skeleton className='size-3.5 shrink-0 rounded' />
              <Skeleton className={`h-3.5 ${width}`} />
            </div>
          ))}
        </div>
      </aside>
      <main className='flex min-w-0 flex-1 flex-col gap-3 p-4'>
        <Skeleton className='h-8 w-2/5' />
        <div className='flex flex-wrap items-center gap-2'>
          <Skeleton className='h-4 w-16 rounded-full' />
          <Skeleton className='h-4 w-28' />
          <Skeleton className='h-4 w-36' />
        </div>
        <div className='mt-2 flex flex-col gap-3'>
          <Skeleton className='h-4 w-full max-w-2xl' />
          <Skeleton className='h-4 w-11/12 max-w-2xl' />
          <Skeleton className='h-4 w-4/5 max-w-xl' />
          <Skeleton className='mt-3 h-5 w-44' />
          <Skeleton className='h-4 w-full max-w-2xl' />
          <Skeleton className='h-4 w-3/4 max-w-xl' />
        </div>
      </main>
    </div>
  )
}

/** Names a new page or folder; the title also names its file. */
export function CreateHqItemDialog(props: {
  creating: HqCreating | null
  directory: string
  onClose: () => void
  onCreate: (input: HqCreating & { title: string }) => void
}) {
  const { creating } = props
  const [newTitle, setNewTitle] = useState('')
  useEffect(() => {
    if (props.creating) setNewTitle('')
  }, [props.creating])
  return (
    <Dialog
      open={creating !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>
            {creating?.kind === 'folder'
              ? 'New folder'
              : creating?.parentId
                ? 'New sub-page'
                : 'New page'}
          </DialogTitle>
          <DialogDescription>
            {creating?.kind === 'folder'
              ? `Creates a folder in ${props.directory}/.`
              : `The title also names its file in ${props.directory}/.`}
          </DialogDescription>
        </DialogHeader>
        <form
          className='flex flex-col gap-3'
          onSubmit={(event) => {
            event.preventDefault()
            const title = newTitle.trim()
            if (!title || !creating) return
            props.onCreate({ ...creating, title })
          }}
        >
          <Input
            autoFocus
            aria-label={creating?.kind === 'folder' ? 'Folder name' : 'Page title'}
            placeholder={creating?.kind === 'folder' ? 'Product' : 'Roadmap'}
            value={newTitle}
            onChange={(event) => setNewTitle(event.target.value)}
          />
          <DialogFooter>
            <Button type='submit' disabled={!newTitle.trim()}>
              {creating?.kind === 'folder' ? 'Create folder' : 'Create page'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** Renames an existing page (its title) or folder (its directory name). */
export function RenameHqItemDialog(props: {
  page: HqPageSummary | null
  onClose: () => void
  onRename: (input: { page: HqPageSummary; title: string }) => void
}) {
  const { page } = props
  const [title, setTitle] = useState('')
  useEffect(() => {
    if (page) setTitle(page.title)
  }, [page])
  const isFolder = Boolean(page?.isFolder)
  return (
    <Dialog
      open={page !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>{isFolder ? 'Rename folder' : 'Rename page'}</DialogTitle>
          <DialogDescription>
            {isFolder
              ? 'Updates the folder name in the sidebar and on disk.'
              : 'Updates the page title in the sidebar and heading.'}
          </DialogDescription>
        </DialogHeader>
        <form
          className='flex flex-col gap-3'
          onSubmit={(event) => {
            event.preventDefault()
            const next = title.trim()
            if (!next || !page) return
            props.onRename({ page, title: next })
          }}
        >
          <Input
            autoFocus
            aria-label={isFolder ? 'Folder name' : 'Page title'}
            value={title}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => setTitle(event.target.value)}
          />
          <DialogFooter>
            <Button type='submit' disabled={!title.trim()}>
              Rename
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

export function DeleteHqPageDialog(props: {
  open: boolean
  page?: HqPageSummary
  onClose: () => void
  onDelete: () => void
}) {
  const deletingPage = props.page
  return (
    <AlertDialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) props.onClose()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            Delete{' '}
            {deletingPage?.title ??
              (deletingPage?.isFolder ? 'this folder' : 'this page')}
            ?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {deletingPage?.children.length
              ? deletingPage.isFolder
                ? 'All pages inside it are deleted too. '
                : 'Its sub-pages are deleted too. '
              : ''}
            Git keeps the history, so a commit can bring it back.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={props.onDelete}>Delete</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
