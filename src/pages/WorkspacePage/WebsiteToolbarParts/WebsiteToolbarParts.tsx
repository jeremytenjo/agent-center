import { ChevronDownIcon, ChevronUpIcon, SearchIcon, StarIcon, XIcon } from 'lucide-react'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import { Input } from '../../../components/ui/input'
import type { useWebsiteToolbar } from '../useWebsiteToolbar/useWebsiteToolbar'

export function FavoriteButton(props: { toolbar: ReturnType<typeof useWebsiteToolbar> }) {
  const { mainFavorite, favorite, canFavorite, updateFavorite } = props.toolbar
  const label = mainFavorite
    ? 'Main preview is always a favorite'
    : favorite
      ? 'Remove from favorites'
      : 'Add to favorites'
  return (
    <Button
      type='button'
      variant='ghost'
      size='icon-sm'
      aria-label={label}
      title={label}
      aria-pressed={favorite}
      disabled={!canFavorite || mainFavorite}
      onClick={() => updateFavorite(!favorite)}
    >
      <StarIcon fill={favorite ? 'currentColor' : 'none'} />
    </Button>
  )
}

export function EmulationBar(props: { toolbar: ReturnType<typeof useWebsiteToolbar> }) {
  const {
    emulationWidth,
    setEmulationWidth,
    validEmulationWidth,
    emulationHeight,
    setEmulationHeight,
    validEmulationHeight,
    toggleEmulation,
  } = props.toolbar
  return (
    <div className='flex items-center gap-2 border-t border-border px-2 py-1'>
      <span className='text-[11px] font-medium text-muted-foreground'>Responsive</span>
      <Input
        type='number'
        min={200}
        max={5000}
        aria-label='Emulated width'
        value={emulationWidth}
        onChange={(event) => setEmulationWidth(Number(event.target.value))}
        onBlur={() => setEmulationWidth(validEmulationWidth)}
        className='h-7 w-20 text-xs'
      />
      <span className='text-xs text-muted-foreground'>×</span>
      <Input
        type='number'
        min={200}
        max={5000}
        aria-label='Emulated height'
        value={emulationHeight}
        onChange={(event) => setEmulationHeight(Number(event.target.value))}
        onBlur={() => setEmulationHeight(validEmulationHeight)}
        className='h-7 w-20 text-xs'
      />
      <span className='text-[11px] text-muted-foreground'>px</span>
      <Button
        type='button'
        variant='ghost'
        size='sm'
        className='ml-auto h-7'
        onClick={toggleEmulation}
      >
        Exit
      </Button>
    </div>
  )
}

export function FindBar(props: {
  previewId: string
  toolbar: ReturnType<typeof useWebsiteToolbar>
}) {
  const { bridge, findInput, findText, setFindText, runFind, closeFind } = props.toolbar
  return (
    <div className='flex items-center gap-1 border-t border-border px-2 py-1'>
      <SearchIcon aria-hidden='true' className='size-3.5 text-muted-foreground' />
      <Input
        ref={findInput}
        aria-label='Find in page'
        placeholder='Find in page'
        value={findText}
        onChange={(event) => {
          setFindText(event.target.value)
          if (!event.target.value) bridge?.stopFindPreview?.(props.previewId)
          else bridge?.findPreview?.(props.previewId, event.target.value, true, false)
        }}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            event.preventDefault()
            runFind(!event.shiftKey, true)
          } else if (event.key === 'Escape') {
            event.preventDefault()
            closeFind()
          }
        }}
        className='h-7 min-w-0 flex-1 text-xs'
      />
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        aria-label='Previous match'
        title='Previous match'
        onClick={() => runFind(false, true)}
      >
        <ChevronUpIcon className='size-3.5' />
      </Button>
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        aria-label='Next match'
        title='Next match'
        onClick={() => runFind(true, true)}
      >
        <ChevronDownIcon className='size-3.5' />
      </Button>
      <Button
        type='button'
        variant='ghost'
        size='icon-sm'
        aria-label='Close find'
        title='Close find'
        onClick={closeFind}
      >
        <XIcon className='size-3.5' />
      </Button>
    </div>
  )
}

export function ClearStorageDialog(props: {
  toolbar: ReturnType<typeof useWebsiteToolbar>
}) {
  const { clearOpen, setClearOpen, clearStorage } = props.toolbar
  return (
    <AlertDialog open={clearOpen} onOpenChange={setClearOpen}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Clear this website's storage?</AlertDialogTitle>
          <AlertDialogDescription>
            This clears cookies and site storage for this website, including sign-ins. It
            cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={clearStorage}>Clear storage</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
