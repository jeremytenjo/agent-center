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
import type { PublishingCatalog } from '../ContentStudio/Publishing/publishingApi'
import { useSocialAccounts } from './useSocialAccounts/useSocialAccounts'
import { SOCIAL_PLATFORMS } from './socialPlatforms/socialPlatforms'
import { SocialAccountRow } from './SocialAccountRow/SocialAccountRow'
import { SocialAccountForm } from './SocialAccountForm/SocialAccountForm'
import { DiscordSettings } from './DiscordSettings/DiscordSettings'
import { ConnectedCheck } from './ConnectedCheck/ConnectedCheck'
import { GlobalAccountOptions } from './GlobalAccountOptions/GlobalAccountOptions'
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

function SocialPlatformCard(props: {
  platform: (typeof SOCIAL_PLATFORMS)[number]
  connected: ConnectedAccount[]
  projectId?: string
  state: ReturnType<typeof useSocialAccounts>
}) {
  const { platform, connected, projectId, state } = props
  const isAdding = state.addingFor === platform.destination
  const supportsApi = Boolean(platform.api || platform.oauth)
  const hasApi = connected.some((item) => item.mode !== 'browser')
  const hasBrowser = connected.some((item) => item.mode === 'browser')
  const orderedConnected = [...connected].sort(
    (left, right) => Number(left.mode === 'browser') - Number(right.mode === 'browser'),
  )
  const modeLabel = supportsApi
    ? hasBrowser && !hasApi
      ? 'Computer use'
      : 'API'
    : 'Computer use'
  return (
    <Card size='sm'>
      <CardHeader>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <CardTitle className='flex items-center gap-2'>
            {platform.label}
            <Badge variant='secondary'>{modeLabel}</Badge>
            {connected.length > 0 && <ConnectedCheck />}
          </CardTitle>
          {!isAdding && (
            <Button
              type='button'
              variant='outline'
              size='xs'
              disabled={state.busy}
              onClick={() => state.openAdd(platform.destination)}
            >
              <PlusIcon data-icon='inline-start' />
              Add account
            </Button>
          )}
        </div>
        <CardDescription className='text-pretty'>
          {supportsApi
            ? 'Connect via direct API for fast publishing, or add a username for computer use.'
            : 'Add your username so agents can verify the signed-in browser account before posting.'}
          {projectId &&
            ' Add an account for this project, or use one of your global accounts here. Removing a global account only stops this project using it.'}
        </CardDescription>
      </CardHeader>
      <CardContent className='flex flex-col gap-3 text-sm'>
        {orderedConnected.length > 0 ? (
          <ul className='flex flex-col divide-y'>
            {orderedConnected.map((item) => (
              <SocialAccountRow
                key={item.id}
                account={item}
                platformLabel={platform.label}
                busy={state.busy}
                scopeLabel={projectId && !item.projectId ? 'Global' : undefined}
                supportsChannels={platform.supportsChannels}
                channelPrefix={platform.channelPrefix}
                channelsPlaceholder={platform.channelsPlaceholder}
                onSaveChannels={
                  platform.supportsChannels
                    ? (channels) => state.saveChannels(item.id, channels)
                    : undefined
                }
                onUpgrade={
                  supportsApi &&
                  !hasApi &&
                  item.mode === 'browser' &&
                  (!projectId || Boolean(item.projectId))
                    ? () =>
                        state.openAdd(platform.destination, {
                          mode: 'api',
                          username: item.username ?? '',
                        })
                    : undefined
                }
                onCheck={
                  item.mode !== 'browser'
                    ? (accountId, accountProjectId) =>
                        void state.checkAccount(accountId, accountProjectId)
                    : undefined
                }
                onRemove={(accountId) => void state.removeAccount(accountId)}
              />
            ))}
          </ul>
        ) : (
          !isAdding && <p className='text-muted-foreground'>No accounts added.</p>
        )}
        <GlobalAccountOptions
          accounts={state.selectable.filter(
            (item) => item.destination === platform.destination,
          )}
          platformLabel={platform.label}
          busy={state.busy}
          onSelect={(accountId) => void state.selectAccount(accountId)}
        />
        {isAdding && (
          <SocialAccountForm
            platform={platform}
            mode={state.mode}
            username={state.username}
            profileUrl={state.profileUrl}
            secret={state.secret}
            channelsText={state.channelsText}
            busy={state.busy}
            onMode={state.setMode}
            onUsername={state.setUsername}
            onProfileUrl={state.setProfileUrl}
            onSecret={state.setSecret}
            onChannelsText={state.setChannelsText}
            onSave={() => void state.saveAccount(platform.destination)}
            onAutoSetup={() => void state.autoSetupAccount(platform)}
            onCancel={() => {
              state.setAddingFor(null)
              state.setActionError(undefined)
            }}
          />
        )}
      </CardContent>
    </Card>
  )
}

/**
 * Social accounts Content Studio can publish through. Supports adding accounts
 * via direct API or by username for computer-use posting. Without `projectId`
 * (app settings) it manages the global accounts. A global account is never used
 * by a project until that project selects it: with `projectId` each platform
 * offers the global accounts to select, and the project can add its own.
 * Removing a selected global account there only deselects it; the global
 * account stays as it is. Discord connects per project: `projectId` limits it
 * to one project, and app settings pick the project when connecting.
 */
export function SocialAccountsSettings(props: { projectId?: string } = {}) {
  const projectId = props.projectId
  const state = useSocialAccounts({ projectId })
  const orderedEntries = orderPlatformEntries({ accounts: state.accounts, projectId })

  return (
    <div className='flex flex-col gap-4'>
      <StudioError error={state.actionError ?? state.catalog.error} />
      {!state.catalog.data && !state.catalog.error ? (
        <>
          {SOCIAL_PLATFORMS.map((platform) => (
            <SocialPlatformSkeleton key={platform.id} />
          ))}
          <DiscordSettings projectId={projectId} />
        </>
      ) : (
        orderedEntries.map((entry) =>
          entry.kind === 'discord' ? (
            <DiscordSettings key='discord' projectId={projectId} />
          ) : (
            <SocialPlatformCard
              key={entry.platform.id}
              platform={entry.platform}
              connected={entry.connected}
              projectId={projectId}
              state={state}
            />
          ),
        )
      )}
    </div>
  )
}
