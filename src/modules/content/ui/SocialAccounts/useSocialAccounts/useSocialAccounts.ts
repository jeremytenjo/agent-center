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
import { SOCIAL_PLATFORMS, type SocialPlatform } from '../socialPlatforms/socialPlatforms'
import { startApiSetupConversation } from '../startApiSetupConversation/startApiSetupConversation'

function buildConnectRequest(props: {
  destination: string
  mode: 'api' | 'browser'
  username: string
  profileUrl: string
  secret: string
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
        ...(props.projectId ? { projectId: props.projectId } : {}),
        ownership,
      }
  return { request }
}

/**
 * Loads the social accounts a settings view manages and adds or removes them.
 * Without `projectId` they are the global accounts. With it, the project adds
 * its own accounts and selects global ones to use; removing a global account
 * only deselects it there.
 */
export function useSocialAccounts({ projectId }: { projectId?: string }) {
  const catalog = useSWR<PublishingCatalog>(
    ['publishing-accounts', projectId ?? 'all'],
    () =>
      publishingApi({
        body: projectId
          ? { operation: 'catalog', projectId }
          : { operation: 'catalog', all: true },
      }),
    { revalidateOnFocus: true },
  )
  const mutateCatalog = catalog.mutate

  // Refresh live when a setup agent finishes connecting an API account.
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
  const [addingFor, setAddingFor] = useState<string | null>(null)
  const [mode, setMode] = useState<'api' | 'browser'>('browser')
  const [username, setUsername] = useState('')
  const [profileUrl, setProfileUrl] = useState('')
  const [secret, setSecret] = useState('')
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
    setMode(options?.mode ?? (platform?.api ? 'api' : 'browser'))
    setUsername(options?.username ?? '')
    setProfileUrl('')
    setSecret('')
    setActionError(undefined)
  }

  const saveAccount = async (destination: string) => {
    if (busy) return
    const built = buildConnectRequest({
      destination,
      mode,
      username,
      profileUrl,
      secret,
      projectId,
    })
    if (!built) return
    setBusy(true)
    setActionError(undefined)
    try {
      const { result } = await confirmPublishing({ request: built.request })
      if (!result.cancelled) {
        setAddingFor(null)
        setUsername('')
        setProfileUrl('')
        setSecret('')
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
    busy,
    actionError,
    setActionError,
    openAdd,
    saveAccount,
    autoSetupAccount,
    removeAccount,
    checkAccount,
    selectAccount,
    selectable,
  }
}
