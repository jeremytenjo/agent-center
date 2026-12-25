import {
  ArrowLeftIcon,
  ArrowRightIcon,
  EllipsisIcon,
  RefreshCwIcon,
  WrenchIcon,
} from 'lucide-react'
import { Button } from '../../components/ui/button'
import { ErrorMessage } from '../../components/ui/ErrorMessage/ErrorMessage'
import { useWebsiteToolbar } from './useWebsiteToolbar/useWebsiteToolbar'
import { AddressBar } from './AddressBar/AddressBar'
import {
  ClearStorageDialog,
  EmulationBar,
  FavoriteButton,
  FindBar,
} from './WebsiteToolbarParts/WebsiteToolbarParts'

export type WebsiteToolbarProps = {
  previewId: string
  initialUrl: string
  mainFavoriteUrl?: string
}

export function WebsiteToolbar(props: WebsiteToolbarProps) {
  const websiteToolbar = useWebsiteToolbar(props)
  const { root, state, bridge, emulating, findOpen, error, back, forward, reload } =
    websiteToolbar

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
          onClick={back}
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
          onClick={forward}
        >
          <ArrowRightIcon className='size-3.5' />
        </Button>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label='Reload'
          title='Reload'
          onClick={reload}
        >
          <RefreshCwIcon
            className={state.loading ? 'size-3.5 animate-spin' : 'size-3.5'}
          />
        </Button>
        <AddressBar toolbar={websiteToolbar} />
        <FavoriteButton toolbar={websiteToolbar} />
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
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          aria-label='Page menu'
          title='Page menu'
          aria-haspopup='menu'
          onClick={() => bridge?.showPreviewPageMenu?.(props.previewId)}
        >
          <EllipsisIcon className='size-3.5' />
        </Button>
      </div>
      {emulating ? <EmulationBar toolbar={websiteToolbar} /> : null}
      {findOpen ? <FindBar previewId={props.previewId} toolbar={websiteToolbar} /> : null}
      {error ? (
        <div className='px-2 pb-1.5'>
          <ErrorMessage size='sm' message={error} />
        </div>
      ) : null}

      <ClearStorageDialog toolbar={websiteToolbar} />
    </div>
  )
}
