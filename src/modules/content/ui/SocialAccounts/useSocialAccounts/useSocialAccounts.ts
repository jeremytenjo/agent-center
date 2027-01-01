import { useEffect, useState } from 'react'
import useSWR from 'swr'
import {
  confirmPublishing,
  publishingApi,
  type PublishingCatalog,
} from '../../ContentStudio/Publishing/publishingApi'
import type { PublishingRequest } from '../../../../../schemas/publishing.schema'
import {
  API_EVENTS_RECONNECTED,
  subscribeApiEvents,
} from '../../../../../utils/api/apiEvents/subscribeApiEvents/subscribeApiEvents'
import { desktopBridge } from '../../../../../utils/host/host/host'
import { SOCIAL_PLATFORMS, type SocialPlatform } from '../socialPlatforms/socialPlatforms'
import { startApiSetupConversation } from '../startApiSetupConversation/startApiSetupConversation'

export function parseChannelList(value: string): string[] {
  return [
    ...new Set(
      value
        .split(/[,\n]+/)
        .map((item) =>
          item
            .trim()
            .replace(/^\/?r\//i, '')
            .replace(/\/+$/, ''),
        )
        .filter(Boolean),
    ),
  ]
}

async function connectOAuthAccount(props: {
  destination: string
  clientId: string
  channels: string[]
  projectId?: string
}): Promise<{ cancelled?: boolean }> {
  const connectOAuth = desktopBridge()?.connectPublishingOAuth
  if (!connectOAuth)
    throw new Error('Open Agent Center desktop on macOS to connect via OAuth.')
  const ownership = props.projectId ? ('project' as const) : ('personal' as const)
  const result = (await connectOAuth({
    clientId: props.clientId,
    projectId: props.projectId,
    destination: props.destination,
    ownership,
    media: false,
  })) as { cancelled?: boolean; account?: { id: string } }
  if (!result.cancelled && props.channels.length && result.account?.id) {
    await confirmPublishing({
      request: {
        operation: 'update-account-channels',
        accountId: result.account.id,
        channels: props.channels,
        ...(props.projectId ? { projectId: props.projectId } : {}),
      },
    })
  }
  return result
}

function buildConnectRequest(props: {
  destination: string
  mode: 'api' | 'browser'
  username: string
  profileUrl: string
  secret: string
  channelsText: string
  projectId?: string
}): { request: PublishingRequest } | null {
  const platform = SOCIAL_PLATFORMS.find((item) => item.destination === props.destination)
  const isApi = props.mode === 'api' && Boolean(platform?.api)
  if (isApi) {
    if (!props.secret.trim()) return null
    if (platform?.api?.needsTarget && !props.username.trim()) return null
  } else if (!props.username.trim()) {
    return null
  }
  const ownership = props.projectId ? ('project' as const) : ('personal' as const)
  const channels = platform?.supportsChannels ? parseChannelList(props.channelsText) : []
  const request: PublishingRequest = isApi
    ? {
        operation: 'connect-key',
        destination: props.destination,
        secret: props.secret.trim(),
        ...(platform?.api?.needsTarget ? { target: props.username.trim() } : {}),
        ...(props.projectId ? { projectId: props.projectId } : {}),
        ownership,
      }
    : {
        operation: 'connect-browser',
        destination: props.destination,
        username: props.username.trim(),
        ...(props.profileUrl.trim() ? { profileUrl: props.profileUrl.trim() } : {}),
        ...(channels.length ? { channels } : {}),
        ...(props.projectId ? { projectId: props.projectId } : {}),
        ownership,
      }
  return { request }
}

async function submitAccountForm(props: {
  destination: string
  mode: 'api' | 'browser'
  username: string
  profileUrl: string
  secret: string
  channelsText: string
  projectId?: string
}): Promise<{ submitted: boolean; cancelled?: boolean }> {
  const platform = SOCIAL_PLATFORMS.find((item) => item.destination === props.destination)
  if (props.mode === 'api' && platform?.oauth) {
    if (!props.secret.trim()) return { submitted: false }
    const result = await connectOAuthAccount({
      destination: props.destination,
      clientId: props.secret.trim(),
      channels: platform.supportsChannels ? parseChannelList(props.channelsText) : [],
      projectId: props.projectId,
    })
    return { submitted: true, cancelled: result.cancelled }
  }
  const built = buildConnectRequest(props)
  if (!built) return { submitted: false }
  const { result } = await confirmPublishing({ request: built.request })
  return { submitted: true, cancelled: result.cancelled }
}

function useSocialAccountsCatalog(props: { projectId?: string }) {
  const catalog = useSWR<PublishingCatalog>(
    ['publishing-accounts', props.projectId ?? 'all'],
    () =>
      publishingApi({
        body: props.projectId
          ? { operation: 'catalog', projectId: props.projectId }
          : { operation: 'catalog', all: true },
      }),
    { revalidateOnFocus: true },
  )
  const mutateCatalog = catalog.mutate
  useEffect(() => {
    const subscription = subscribeApiEvents({
      listener: (event) => {
        if (
          event.type === 'agent-conversations-changed' ||
          event.type === API_EVENTS_RECONNECTED
        )
          void mutateCatalog()
      },
    })
    return () => subscription.unsubscribe()
  }, [mutateCatalog])
  return { catalog }
}

/**
 * Loads the social accounts a settings view manages and adds or removes them.
 * Without `projectId` they are the global accounts. With it, the project adds
 * its own accounts and selects global ones to use; removing a global account
 * only deselects it there.
 */
export function useSocialAccounts({ projectId }: { projectId?: string }) {
  const { catalog } = useSocialAccountsCatalog({ projectId })
  const [addingFor, setAddingFor] = useState<string | null>(null)
  const [mode, setMode] = useState<'api' | 'browser'>('browser')
  const [username, setUsername] = useState('')
  const [profileUrl, setProfileUrl] = useState('')
  const [secret, setSecret] = useState('')
  const [channelsText, setChannelsText] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState<unknown>()

  // Personal accounts are listed by every project, so one account can repeat.
  // App settings show only global accounts, a project its own plus the global.
  const accounts = [
    ...new Map((catalog.data?.accounts ?? []).map((item) => [item.id, item])).values(),
  ].filter(
    (item) =>
      item.connected &&
      (projectId ? !item.projectId || item.projectId === projectId : !item.projectId),
  )

  const openAdd = (
    destination: string,
    options?: { mode?: 'api' | 'browser'; username?: string },
  ) => {
    const platform = SOCIAL_PLATFORMS.find((item) => item.destination === destination)
    setAddingFor(destination)
    setMode(options?.mode ?? (platform?.api || platform?.oauth ? 'api' : 'browser'))
    setUsername(options?.username ?? '')
    setProfileUrl('')
    setSecret('')
    setChannelsText('')
    setActionError(undefined)
  }

  const saveAccount = async (destination: string) => {
    if (busy) return
    setBusy(true)
    setActionError(undefined)
    try {
      const outcome = await submitAccountForm({
        destination,
        mode,
        username,
        profileUrl,
        secret,
        channelsText,
        projectId,
      })
      if (outcome.submitted && !outcome.cancelled) {
        setAddingFor(null)
        setUsername('')
        setProfileUrl('')
        setSecret('')
        setChannelsText('')
        await catalog.mutate()
      }
    } catch (failure) {
      setActionError(failure)
    } finally {
      setBusy(false)
    }
  }

  const accountAction = async (request: PublishingRequest) => {
    if (busy) return
    setBusy(true)
    setActionError(undefined)
    try {
      const { result } = await confirmPublishing({ request })
      if (!result.cancelled) await catalog.mutate()
    } catch (failure) {
      setActionError(failure)
    } finally {
      setBusy(false)
    }
  }

  // In a project, removing a global account only deselects it there.
  const removeAccount = (accountId: string) =>
    accountAction(
      projectId
        ? { operation: 'remove-from-project', accountId, projectId }
        : { operation: 'disconnect', accountId },
    )

  /** Verifies an API account's stored Keychain credential against the provider. */
  const checkAccount = (accountId: string, accountProjectId?: string) =>
    accountAction({
      operation: 'check-account',
      accountId,
      ...((accountProjectId ?? projectId)
        ? { projectId: accountProjectId ?? projectId }
        : {}),
    })

  /** Updates the configured target channels/subreddits on an account. */
  const saveChannels = (accountId: string, channels: string[]) =>
    accountAction({
      operation: 'update-account-channels',
      accountId,
      channels,
      ...(projectId ? { projectId } : {}),
    })

  /** Lets this project use a global account. */
  const selectAccount = (accountId: string) =>
    accountAction({ operation: 'select-for-project', accountId, projectId })

  /** Starts an Agent Center Assistant conversation to fetch and set up the API key via computer use. */
  const autoSetupAccount = async (platform: SocialPlatform) => {
    if (busy) return
    setBusy(true)
    setActionError(undefined)
    try {
      await startApiSetupConversation({ platform, projectId, username })
    } catch (failure) {
      setActionError(failure)
    } finally {
      setBusy(false)
    }
  }

  // Global accounts this project can choose from; app settings have none.
  const selectable = projectId
    ? (catalog.data?.selectableAccounts ?? []).filter((item) => item.connected)
    : []

  return {
    catalog,
    accounts,
    addingFor,
    setAddingFor,
    mode,
    setMode,
    username,
    setUsername,
    profileUrl,
    setProfileUrl,
    secret,
    setSecret,
    channelsText,
    setChannelsText,
    busy,
    actionError,
    setActionError,
    openAdd,
    saveAccount,
    saveChannels,
    autoSetupAccount,
    removeAccount,
    checkAccount,
    selectAccount,
    selectable,
  }
}
