import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowLeftIcon,
  ArrowRightIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  EllipsisIcon,
  PictureInPicture2Icon,
  RefreshCwIcon,
  SearchIcon,
  WrenchIcon,
  XIcon,
} from 'lucide-react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu'
import { Input } from '../../components/ui/input'
import type { PreviewState } from '../../components/PreviewWorkspace/NativePreview'
import { websiteAddress } from './utils/websiteAddress'

export function WebsiteToolbar(props: { previewId: string; initialUrl: string }) {
  const bridge = window.agentCenterDesktop
  const [state, setState] = useState<PreviewState>({
    id: props.previewId,
    url: props.initialUrl,
    canGoBack: false,
    canGoForward: false,
    loading: false,
    devToolsOpen: false,
  })
  const [address, setAddress] = useState(props.initialUrl)
  const [error, setError] = useState('')
  const [findOpen, setFindOpen] = useState(false)
  const [findText, setFindText] = useState('')
  const [emulating, setEmulating] = useState(false)
  const [emulationWidth, setEmulationWidth] = useState(400)
  const [emulationHeight, setEmulationHeight] = useState(900)
  const [clearOpen, setClearOpen] = useState(false)
  const editing = useRef(false)
  const findInput = useRef<HTMLInputElement>(null)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!bridge) return
    return bridge.onPreviewState?.((next) => {
      if (next.id !== props.previewId) return
      setState(next)
      if (!editing.current) setAddress(next.url)
    })
  }, [bridge, props.previewId])

  useEffect(() => {
    if (!bridge) return
    return bridge.onPreviewFindRequest?.((request) => {
      if (request.id === props.previewId) setFindOpen(true)
    })
  }, [bridge, props.previewId])

  useEffect(() => {
    if (!findOpen) return
    const frame = requestAnimationFrame(() => findInput.current?.focus())
    return () => cancelAnimationFrame(frame)
  }, [findOpen])

  useLayoutEffect(() => {
    if (!emulating) return
    const available = root.current?.nextElementSibling?.clientHeight
    if (!available) return
    setEmulationHeight((current) =>
      Math.abs(current - available) > 2 ? available : current,
    )
  }, [emulating, findOpen])

  const navigate = async (): Promise<void> => {
    try {
      const { url } = websiteAddress({ value: address })
      setError('')
      await bridge?.navigatePreview?.(props.previewId, url.href)
    } catch {
      setError('Enter a valid website address.')
    }
  }

  const runFind = (forward: boolean, findNext: boolean): void => {
    if (!findText) {
      bridge?.stopFindPreview?.(props.previewId)
      return
    }
    bridge?.findPreview?.(props.previewId, findText, forward, findNext)
  }

  const closeFind = (): void => {
    setFindOpen(false)
    bridge?.stopFindPreview?.(props.previewId)
  }

  const validEmulationWidth = Math.max(200, Math.min(5000, emulationWidth))
  const validEmulationHeight = Math.max(200, Math.min(5000, emulationHeight))

  useEffect(() => {
    if (!emulating) return
    bridge?.emulatePreview?.(props.previewId, validEmulationWidth, validEmulationHeight)
  }, [bridge, emulating, props.previewId, validEmulationWidth, validEmulationHeight])

  const toggleEmulation = (): void => {
    if (emulating) {
      setEmulating(false)
      bridge?.disablePreviewEmulation?.(props.previewId)
    } else {
      const available = root.current?.nextElementSibling?.clientHeight
      if (available && available >= 200) setEmulationHeight(available)
      setEmulating(true)
    }
  }

  const popout = (): void => {
    setError('')
    void Promise.resolve(bridge?.popoutPreview?.(props.previewId)).catch((failure) => {
      setError(failure instanceof Error ? failure.message : String(failure))
    })
  }

  const clearStorage = (): void => {
    setClearOpen(false)
    setError('')
    void Promise.resolve(bridge?.clearPreviewStorage?.(props.previewId)).catch(
      (failure) => {
        setError(failure instanceof Error ? failure.message : String(failure))
      },
    )
  }

  return (
    <div ref={root} className='shrink-0 border-b border-border bg-muted/20'>
      <div className='flex h-9 items-center gap-1 px-2'>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label='Back'
          title='Back'
          disabled={!state.canGoBack}
          onClick={() => bridge?.backPreview?.(props.previewId)}
        >
          <ArrowLeftIcon className='size-3.5' />
        </Button>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label='Forward'
          title='Forward'
          disabled={!state.canGoForward}
          onClick={() => bridge?.forwardPreview?.(props.previewId)}
        >
          <ArrowRightIcon className='size-3.5' />
        </Button>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label='Reload'
          title='Reload'
          onClick={() => bridge?.reloadPreview?.(props.previewId)}
        >
          <RefreshCwIcon
            className={state.loading ? 'size-3.5 animate-spin' : 'size-3.5'}
          />
        </Button>
        <Input
          aria-label='Content tab address'
          value={address}
          spellCheck={false}
          onChange={(event) => setAddress(event.target.value)}
          onFocus={(event) => {
            editing.current = true
            event.currentTarget.select()
          }}
          onBlur={() => {
            editing.current = false
            setAddress(state.url)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void navigate()
            } else if (event.key === 'Escape') {
              setAddress(state.url)
              event.currentTarget.blur()
            }
          }}
          className='h-7 min-w-0 flex-1 rounded-md bg-background/70 px-2 font-mono text-xs'
        />
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label='Open in new window'
          title='Open in new window'
          onClick={popout}
        >
          <PictureInPicture2Icon className='size-3.5' />
        </Button>
        <Button
          type='button'
          variant={state.devToolsOpen ? 'secondary' : 'ghost'}
          size='icon-sm'
          aria-label='Developer tools'
          title='Developer tools (F12)'
          aria-pressed={state.devToolsOpen}
          onClick={() => bridge?.togglePreviewDevTools?.(props.previewId)}
        >
          <WrenchIcon className='size-3.5' />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type='button'
              variant='ghost'
              size='icon-sm'
              aria-label='Page menu'
              title='Page menu'
            >
              <EllipsisIcon className='size-3.5' />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align='end' className='w-64'>
            <DropdownMenuItem
              onSelect={() => window.dispatchEvent(new Event('workspace-add-website'))}
            >
              New Tab
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => bridge?.zoomPreview?.(props.previewId, 'in')}
            >
              Zoom In
              <DropdownMenuShortcut>⇧⌘=</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => bridge?.zoomPreview?.(props.previewId, 'out')}
            >
              Zoom Out
              <DropdownMenuShortcut>⇧⌘-</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => bridge?.zoomPreview?.(props.previewId, 'reset')}
            >
              Reset Zoom
              <DropdownMenuShortcut>⌘0</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                setFindOpen(true)
              }}
            >
              Find in Page
              <DropdownMenuShortcut>⌘F</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem disabled>
              Add to Chat
              <span className='ml-auto text-muted-foreground' aria-hidden='true'>
                ›
              </span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={toggleEmulation}>
              Device Emulation
              {emulating ? <CheckIcon className='size-3.5' /> : null}
            </DropdownMenuItem>
            <DropdownMenuItem
              onSelect={() => bridge?.openPreviewExternal?.(props.previewId)}
            >
              Open in External Browser
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled>History</DropdownMenuItem>
            <DropdownMenuItem disabled>
              Add to Favorites
              <DropdownMenuShortcut>⌘D</DropdownMenuShortcut>
            </DropdownMenuItem>
            <DropdownMenuItem disabled>Site Permissions</DropdownMenuItem>
            <DropdownMenuItem onSelect={() => setClearOpen(true)}>
              Clear Storage (Global)
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled>Browser Settings</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      {emulating ? (
        <div className='flex items-center gap-2 border-t border-border px-2 py-1'>
          <span className='text-[11px] font-medium text-muted-foreground'>
            Responsive
          </span>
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
      ) : null}
      {findOpen ? (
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
      ) : null}
      {error ? (
        <p role='alert' className='px-2 pb-1 text-xs text-destructive'>
          {error}
        </p>
      ) : null}

      <AlertDialog open={clearOpen} onOpenChange={setClearOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear this website's storage?</AlertDialogTitle>
            <AlertDialogDescription>
              This clears cookies and site storage for this website, including sign-ins.
              It cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={clearStorage}>Clear storage</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
