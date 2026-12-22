import { useContext, useEffect, useState, useSyncExternalStore } from 'react'
import { GlobeIcon, XIcon } from 'lucide-react'
import { Button } from '../../../../components/ui/button'
import { cn } from 'cn'
import {
  getBrowserFavoritesSnapshot,
  loadBrowserFavorites,
  setBrowserFavorite,
  subscribeBrowserFavorites,
} from '@agent-center/modules/browser/lib/browserFavorites/browserFavorites'
import {
  getBrowserHistorySnapshot,
  loadBrowserHistory,
  safeFavicon,
  subscribeBrowserHistory,
} from '@agent-center/modules/browser/lib/browserHistory/browserHistory'
import { includeMainPreviewFavorite } from '../../utils/mainPreviewFavorite'
import { MainPreviewFavoriteContext } from '../../workspaceDockContext'
import { desktopBridge } from '@agent-center/utils/host/host/host'

export function FavoriteFavicon(props: {
  url: string
  favicon?: string
  className?: string
}) {
  const [failed, setFailed] = useState(false)
  const source = safeFavicon(props.favicon) ?? new URL('/favicon.ico', props.url).href
  useEffect(() => setFailed(false), [source])
  const className = cn('shrink-0', props.className ?? 'size-4')
  if (failed) return <GlobeIcon className={className} />
  return (
    <img
      src={source}
      alt=''
      className={cn(className, 'object-contain')}
      onError={() => setFailed(true)}
    />
  )
}

export function NewTabFavorites(props: { previewId: string }) {
  const mainFavorite = useContext(MainPreviewFavoriteContext)
  const favorites = useSyncExternalStore(
    subscribeBrowserFavorites,
    getBrowserFavoritesSnapshot,
    getBrowserFavoritesSnapshot,
  )
  const history = useSyncExternalStore(
    subscribeBrowserHistory,
    getBrowserHistorySnapshot,
    getBrowserHistorySnapshot,
  )
  const [error, setError] = useState('')
  const visibleFavorites = includeMainPreviewFavorite({
    favorites,
    main: mainFavorite,
    history,
  }).favorites
  useEffect(() => {
    void loadBrowserFavorites()
    void loadBrowserHistory()
  }, [])
  return (
    <div className='flex min-h-0 min-w-0 flex-1 flex-col items-center overflow-auto p-8'>
      <div className='flex w-full max-w-4xl flex-col gap-4'>
        <h2 className='text-sm font-medium text-muted-foreground'>Favorites</h2>
        {visibleFavorites.length === 0 ? (
          <p className='text-sm text-muted-foreground'>
            Add a website to favorites to see it here.
          </p>
        ) : null}
        <ul className='grid grid-cols-[repeat(auto-fill,minmax(0,11rem))] justify-center gap-x-5 gap-y-6'>
          {visibleFavorites.map((entry) => (
            <li
              key={entry.url}
              className='group relative flex min-w-0 flex-col items-center'
            >
              <div className='relative w-full'>
                <button
                  type='button'
                  title={`${entry.title} — ${entry.url}`}
                  onClick={() => {
                    setError('')
                    void desktopBridge()
                      ?.navigatePreview(props.previewId, entry.url)
                      .catch((failure: unknown) =>
                        setError(
                          failure instanceof Error ? failure.message : String(failure),
                        ),
                      )
                  }}
                  className='flex aspect-square w-full items-center justify-center rounded-2xl border border-border bg-card p-5 transition-colors hover:border-foreground/20 hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50 focus-visible:outline-none'
                >
                  <FavoriteFavicon
                    url={entry.url}
                    favicon={entry.favicon}
                    className='size-20'
                  />
                  <span className='sr-only'>Open {entry.title}</span>
                </button>
                {entry.url === mainFavorite?.url ? null : (
                  <Button
                    variant='ghost'
                    size='icon-xs'
                    className='absolute top-1.5 right-1.5 bg-background/80 opacity-100 backdrop-blur transition-opacity sm:opacity-0 sm:group-focus-within:opacity-100 sm:group-hover:opacity-100'
                    aria-label={`Remove ${entry.title} from favorites`}
                    title='Remove from favorites'
                    onClick={() => {
                      setError('')
                      void setBrowserFavorite({ entry, favorite: false }).catch(
                        (failure: unknown) =>
                          setError(
                            failure instanceof Error ? failure.message : String(failure),
                          ),
                      )
                    }}
                  >
                    <XIcon />
                  </Button>
                )}
              </div>
              <span className='mt-2 w-full truncate px-1 text-center text-xs text-muted-foreground'>
                {entry.title}
              </span>
            </li>
          ))}
        </ul>
        {error ? (
          <p role='alert' className='text-sm text-destructive'>
            {error}
          </p>
        ) : null}
      </div>
    </div>
  )
}
