import useSWR from 'swr'
import { Badge } from '../../../../components/ui/badge'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../../components/ui/card'
import { Skeleton } from '../../../../components/ui/skeleton'
import { StudioError } from '../ContentStudio/StudioControls'
import {
  publishingApi,
  type PublishingCatalog,
} from '../ContentStudio/Publishing/publishingApi'

/**
 * The social platforms Content Studio supports. `destination` is the publishing
 * adapter that posts to the platform; a platform without one is listed but
 * cannot publish yet.
 */
const SOCIAL_PLATFORMS: { id: string; label: string; destination?: string }[] = [
  { id: 'twitter', label: 'Twitter (X)', destination: 'x' },
  { id: 'youtube', label: 'YouTube' },
  { id: 'instagram', label: 'Instagram' },
  { id: 'facebook', label: 'Facebook' },
  { id: 'devto', label: 'Dev.to', destination: 'dev-to' },
]

/**
 * Social accounts every project's Content Studio can publish through. Accounts
 * are connected in a project's Content Studio settings and appear in its
 * publishing panel once connected.
 */
export function SocialAccountsSettings() {
  const catalog = useSWR<PublishingCatalog>(['publishing-accounts', 'all'], () =>
    publishingApi({ body: { operation: 'catalog', all: true } }),
  )
  // Personal accounts are listed by every project, so one account can repeat.
  const accounts = [
    ...new Map((catalog.data?.accounts ?? []).map((item) => [item.id, item])).values(),
  ]

  return (
    <div className='flex flex-col gap-4'>
      <StudioError error={catalog.error} />
      {!catalog.data && !catalog.error ? (
        <Skeleton className='h-40 w-full' />
      ) : (
        SOCIAL_PLATFORMS.map((platform) => {
          const destination = catalog.data?.destinations.find(
            (item) => item.id === platform.destination,
          )
          const supported = Boolean(destination?.api)
          const connected = accounts.filter(
            (item) => item.destination === platform.destination,
          )
          return (
            <Card key={platform.id} size='sm'>
              <CardHeader>
                <CardTitle className='flex items-center gap-2'>
                  {platform.label}
                  <Badge variant={supported ? 'secondary' : 'outline'}>
                    {supported ? 'Publishing' : 'Not supported yet'}
                  </Badge>
                </CardTitle>
                <CardDescription className='text-pretty'>
                  {supported
                    ? 'Connect accounts in a project’s Content Studio settings, under Publishing accounts.'
                    : 'Publishing to this platform is not available yet.'}
                </CardDescription>
              </CardHeader>
              {supported && (
                <CardContent className='flex flex-col gap-2 text-sm'>
                  {connected.length ? (
                    connected.map((item) => (
                      <div key={item.id} className='flex flex-wrap items-center gap-2'>
                        <span>
                          {item.displayName}
                          {item.username ? ' · @' + item.username : ''}
                        </span>
                        <Badge variant='outline'>
                          {item.connected ? 'Connected' : 'Disconnected'}
                        </Badge>
                      </div>
                    ))
                  ) : (
                    <p className='text-muted-foreground'>No accounts connected.</p>
                  )}
                </CardContent>
              )}
            </Card>
          )
        })
      )}
    </div>
  )
}
