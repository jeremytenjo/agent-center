import { useState } from 'react'
import useSWR from 'swr'
import { PlusIcon } from 'lucide-react'
import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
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
  confirmPublishing,
  publishingApi,
  type PublishingCatalog,
} from '../ContentStudio/Publishing/publishingApi'
import { SOCIAL_PLATFORMS } from './socialPlatforms/socialPlatforms'
import { SocialAccountRow } from './SocialAccountRow/SocialAccountRow'
import { SocialAccountForm } from './SocialAccountForm/SocialAccountForm'
import { DiscordSettings } from './DiscordSettings/DiscordSettings'
import { ConnectedCheck } from './ConnectedCheck/ConnectedCheck'
import { DISCORD_DESTINATION } from './DiscordSettings/DiscordChannelSummary/DiscordChannelSummary'

type ConnectedAccount = PublishingCatalog['accounts'][number]

type PlatformEntry =
  | {
      kind: 'social'
      platform: (typeof SOCIAL_PLATFORMS)[number]
      connected: ConnectedAccount[]
    }
  | { kind: 'discord'; isConnected: boolean }

/** Places platforms with connected accounts first while preserving relative order. */
function orderPlatformEntries(props: {
  accounts: ConnectedAccount[]
  projectId?: string
}): PlatformEntry[] {
  const discordConnected = props.accounts.some(
    (item) =>
      item.destination === DISCORD_DESTINATION &&
      (!props.projectId || !item.projectId || item.projectId === props.projectId),
  )
  const entries: PlatformEntry[] = [
    ...SOCIAL_PLATFORMS.map((platform) => ({
      kind: 'social' as const,
      platform,
      connected: props.accounts.filter(
        (item) => item.destination === platform.destination,
      ),
    })),
    { kind: 'discord' as const, isConnected: discordConnected },
  ]
  return entries.sort((a, b) => {
    const aConnected = a.kind === 'discord' ? a.isConnected : a.connected.length > 0
    const bConnected = b.kind === 'discord' ? b.isConnected : b.connected.length > 0
    return Number(bConnected) - Number(aConnected)
  })
}

function SocialPlatformSkeleton() {
  return (
    <Card size='sm'>
      <CardHeader>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <div className='flex items-center gap-2'>
            <Skeleton className='h-4 w-24' />
            <Skeleton className='h-5 w-24 rounded-full' />
          </div>
          <Skeleton className='h-7 w-24 rounded-md' />
        </div>
        <Skeleton className='h-3.5 w-3/4 max-w-md' />
      </CardHeader>
      <CardContent>
        <Skeleton className='h-4 w-40' />
      </CardContent>
    </Card>
  )
}

/**
 * Social accounts every project's Content Studio can publish through. Supports
 * adding accounts by username for computer-use posting, alongside any
 * API-connected accounts. Discord connects per project: `projectId` limits it
 * to one project, and app settings pick the project when connecting.
 */
export function SocialAccountsSettings(props: { projectId?: string } = {}) {
  const catalog = useSWR<PublishingCatalog>(['publishing-accounts', 'all'], () =>
    publishingApi({ body: { operation: 'catalog', all: true } }),
  )
  const [addingFor, setAddingFor] = useState<string | null>(null)
  const [username, setUsername] = useState('')
  const [profileUrl, setProfileUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<unknown>()

  // Personal accounts are listed by every project, so one account can repeat.
  const accounts = [
    ...new Map((catalog.data?.accounts ?? []).map((item) => [item.id, item])).values(),
  ].filter((item) => item.connected)

  const openAdd = (destination: string) => {
    setAddingFor(destination)
    setUsername('')
    setProfileUrl('')
    setActionError(undefined)
  }

  const saveAccount = async (destination: string) => {
    if (busy || !username.trim()) return
    setBusy(true)
    setActionError(undefined)
    try {
      const trimmedUrl = profileUrl.trim()
      const { result } = await confirmPublishing({
        request: {
          operation: 'connect-browser',
          destination,
          username: username.trim(),
          ...(trimmedUrl ? { profileUrl: trimmedUrl } : {}),
          ownership: 'personal',
        },
      })
      if (!result.cancelled) {
        setAddingFor(null)
        setUsername('')
        setProfileUrl('')
        await catalog.mutate()
      }
    } catch (failure) {
      setActionError(failure)
    } finally {
      setBusy(false)
    }
  }

  const removeAccount = async (accountId: string) => {
    if (busy) return
    setBusy(true)
    setActionError(undefined)
    try {
      const { result } = await confirmPublishing({
        request: { operation: 'disconnect', accountId },
      })
      if (!result.cancelled) await catalog.mutate()
    } catch (failure) {
      setActionError(failure)
    } finally {
      setBusy(false)
    }
  }

  const orderedEntries = orderPlatformEntries({
    accounts,
    projectId: props.projectId,
  })

  return (
    <div className='flex flex-col gap-4'>
      <StudioError error={actionError ?? catalog.error} />
      {!catalog.data && !catalog.error ? (
        <>
          {SOCIAL_PLATFORMS.map((platform) => (
            <SocialPlatformSkeleton key={platform.id} />
          ))}
          <DiscordSettings projectId={props.projectId} />
        </>
      ) : (
        orderedEntries.map((entry) => {
          if (entry.kind === 'discord') {
            return <DiscordSettings key='discord' projectId={props.projectId} />
          }
          const { platform, connected } = entry
          const isAdding = addingFor === platform.destination
          return (
            <Card key={platform.id} size='sm'>
              <CardHeader>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                  <CardTitle className='flex items-center gap-2'>
                    {platform.label}
                    <Badge variant='secondary'>Computer use</Badge>
                    {connected.length > 0 && <ConnectedCheck />}
                  </CardTitle>
                  {!isAdding && (
                    <Button
                      type='button'
                      variant='outline'
                      size='xs'
                      disabled={busy}
                      onClick={() => openAdd(platform.destination)}
                    >
                      <PlusIcon data-icon='inline-start' />
                      Add account
                    </Button>
                  )}
                </div>
                <CardDescription className='text-pretty'>
                  Add your username so agents can verify the signed-in browser account
                  before posting.
                </CardDescription>
              </CardHeader>
              <CardContent className='flex flex-col gap-3 text-sm'>
                {connected.length > 0 ? (
                  <ul className='flex flex-col divide-y'>
                    {connected.map((item) => (
                      <SocialAccountRow
                        key={item.id}
                        account={item}
                        platformLabel={platform.label}
                        busy={busy}
                        onRemove={(accountId) => void removeAccount(accountId)}
                      />
                    ))}
                  </ul>
                ) : (
                  !isAdding && <p className='text-muted-foreground'>No accounts added.</p>
                )}
                {isAdding && (
                  <SocialAccountForm
                    platform={platform}
                    username={username}
                    profileUrl={profileUrl}
                    busy={busy}
                    onUsername={setUsername}
                    onProfileUrl={setProfileUrl}
                    onSave={() => void saveAccount(platform.destination)}
                    onCancel={() => {
                      setAddingFor(null)
                      setActionError(undefined)
                    }}
                  />
                )}
              </CardContent>
            </Card>
          )
        })
      )}
    </div>
  )
}
