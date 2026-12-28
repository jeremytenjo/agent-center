import { useState } from 'react'
import useSWR from 'swr'
import {
  confirmPublishing,
  publishingApi,
  type PublishingCatalog,
} from '../../ContentStudio/Publishing/publishingApi'
import type { PublishingRequest } from '../../../../../schemas/publishing.schema'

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
  )
  const [addingFor, setAddingFor] = useState<string | null>(null)
  const [username, setUsername] = useState('')
  const [profileUrl, setProfileUrl] = useState('')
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
          ...(projectId
            ? { projectId, ownership: 'project' }
            : { ownership: 'personal' }),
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

  /** Lets this project use a global account. */
  const selectAccount = (accountId: string) =>
    accountAction({ operation: 'select-for-project', accountId, projectId })

  // Global accounts this project can choose from; app settings have none.
  const selectable = projectId
    ? (catalog.data?.selectableAccounts ?? []).filter((item) => item.connected)
    : []

  return {
    catalog,
    accounts,
    addingFor,
    setAddingFor,
    username,
    setUsername,
    profileUrl,
    setProfileUrl,
    busy,
    actionError,
    setActionError,
    openAdd,
    saveAccount,
    removeAccount,
    selectAccount,
    selectable,
  }
}
