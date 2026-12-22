import { useState } from 'react'
import useSWR from 'swr'
import { ExternalLinkIcon, FolderOpenIcon, GlobeIcon, Unlink2Icon } from 'lucide-react'
import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '../../../../components/ui/card'
import { Skeleton } from '../../../../components/ui/skeleton'
import { EmptyState } from '../../../../components/ui/Ui'
import { StudioError } from '../ContentStudio/StudioControls'
import {
  confirmPublishing,
  publishingApi,
  type PublishingCatalog,
} from '../ContentStudio/Publishing/publishingApi'
import { desktopBridge } from '@agent-center/utils/host/host/host'

/** Matches PORTFOLIO_DESTINATION in core/publishing/portfolioSite. */
const PORTFOLIO_DESTINATION = 'portfolio'

/**
 * The portfolio website Content Studio publishes to alongside the social
 * accounts: a local website repository with a `publishing.json` manifest that
 * Content Agents write published posts into.
 */
export function PortfolioSettings() {
  const catalog = useSWR<PublishingCatalog>(['publishing-accounts', 'all'], () =>
    publishingApi({ body: { operation: 'catalog', all: true } }),
  )
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<unknown>()
  const portfolio = (catalog.data?.accounts ?? []).find(
    (item) => item.connected && item.destination === PORTFOLIO_DESTINATION,
  )

  const run = async (work: () => Promise<void>) => {
    if (busy) return
    setBusy(true)
    setActionError(undefined)
    try {
      await work()
    } catch (failure) {
      setActionError(failure)
    } finally {
      setBusy(false)
    }
  }

  const linkFolder = () =>
    run(async () => {
      const choose = desktopBridge()?.choosePublishingFolder
      if (!choose) throw new Error('Open Agent Center desktop to choose a folder.')
      const path = await choose()
      if (!path) return
      const { result } = await confirmPublishing({
        request: { operation: 'connect-portfolio', path },
      })
      if (!result.cancelled) await catalog.mutate()
    })

  const unlink = (accountId: string) =>
    run(async () => {
      const { result } = await confirmPublishing({
        request: { operation: 'disconnect', accountId },
      })
      if (!result.cancelled) await catalog.mutate()
    })

  if (!catalog.data && !catalog.error)
    return (
      <div className='flex flex-col gap-4' aria-label='Loading portfolio settings'>
        <Card size='sm'>
          <CardHeader>
            <div className='flex items-center gap-2'>
              <Skeleton className='h-4 w-32' />
              <Skeleton className='h-5 w-28 rounded-full' />
            </div>
            <Skeleton className='h-3.5 w-full max-w-lg' />
          </CardHeader>
          <CardContent className='grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2.5'>
            <Skeleton className='h-4 w-16' />
            <Skeleton className='h-4 w-44' />
            <Skeleton className='h-4 w-14' />
            <Skeleton className='h-4 w-64 max-w-full' />
            <Skeleton className='h-4 w-20' />
            <Skeleton className='h-4 w-36' />
          </CardContent>
          <CardFooter className='flex gap-2'>
            <Skeleton className='h-8 w-28 rounded-md' />
            <Skeleton className='h-8 w-20 rounded-md' />
          </CardFooter>
        </Card>
      </div>
    )

  return (
    <div className='flex flex-col gap-4'>
      <StudioError error={actionError ?? catalog.error} />
      {portfolio ? (
        <Card size='sm'>
          <CardHeader>
            <CardTitle className='flex items-center gap-2'>
              Portfolio website
              <Badge variant='secondary'>Local repository</Badge>
            </CardTitle>
            <CardDescription className='text-pretty'>
              When you publish a post, its Content Agent also writes it into this
              repository, following the site’s publishing.json.
            </CardDescription>
          </CardHeader>
          <CardContent className='flex flex-col gap-3 text-sm'>
            <dl className='grid grid-cols-[max-content_minmax(0,1fr)] gap-x-4 gap-y-2'>
              <dt className='text-muted-foreground'>Website</dt>
              <dd className='min-w-0'>
                {portfolio.profileUrl ? (
                  <a
                    href={portfolio.profileUrl}
                    target='_blank'
                    rel='noreferrer'
                    className='inline-flex items-center gap-1 underline hover:text-foreground'
                  >
                    {portfolio.displayName}
                    <ExternalLinkIcon aria-hidden='true' className='size-3' />
                  </a>
                ) : (
                  portfolio.displayName
                )}
              </dd>
              <dt className='text-muted-foreground'>Folder</dt>
              <dd
                className='min-w-0 truncate font-mono text-xs leading-5'
                title={portfolio.path}
              >
                {portfolio.path}
              </dd>
              {!!portfolio.collections?.length && (
                <>
                  <dt className='text-muted-foreground'>Collections</dt>
                  <dd className='flex min-w-0 flex-col gap-1'>
                    {portfolio.collections.map((collection) => (
                      <span
                        key={collection.id}
                        className='flex flex-wrap items-center gap-2'
                      >
                        <span className='font-mono text-xs'>{collection.route}</span>
                        <span className='text-muted-foreground'>
                          {collection.types.join(', ')}
                        </span>
                      </span>
                    ))}
                  </dd>
                </>
              )}
            </dl>
          </CardContent>
          <CardFooter className='flex flex-wrap gap-2'>
            <Button
              type='button'
              size='sm'
              variant='outline'
              disabled={busy}
              onClick={() => void linkFolder()}
            >
              <FolderOpenIcon data-icon='inline-start' />
              Change folder
            </Button>
            <Button
              type='button'
              size='sm'
              variant='ghost'
              disabled={busy}
              onClick={() => void unlink(portfolio.id)}
            >
              <Unlink2Icon data-icon='inline-start' />
              Unlink
            </Button>
          </CardFooter>
        </Card>
      ) : (
        <EmptyState
          icon={<GlobeIcon />}
          title='No portfolio linked'
          body='Link your portfolio website’s repository so published posts go there too. The folder needs a publishing.json at its root.'
          action={
            <Button
              type='button'
              size='sm'
              disabled={busy}
              onClick={() => void linkFolder()}
            >
              <FolderOpenIcon data-icon='inline-start' />
              Link folder
            </Button>
          }
        />
      )}
    </div>
  )
}
