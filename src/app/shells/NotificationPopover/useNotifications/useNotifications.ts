import { useCallback, useEffect, useMemo, useState } from 'react'
import useSWR from 'swr'
import { gatewayScope } from '../../../../utils/host/host/gatewayScope'
import {
  type NotificationItem,
  desktopSource,
  gatewaySource,
  projectSource,
  type NotificationListResponse,
  type NotificationScopeView,
} from '../notificationSources/notificationSources'

/** The inbox for a scope: its list, background sync and read and archive actions. */
export function useNotifications(props: {
  scope: NotificationScopeView
  source?: 'project' | 'desktop'
  open: boolean
}) {
  const { open } = props
  const [showArchived, setShowArchived] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [confirmArchiveAll, setConfirmArchiveAll] = useState(false)
  // Callers pass a fresh scope object per render; derive the scope from
  // primitive fields so the sync effect does not loop on identity changes.
  const kind = props.scope.kind
  const featureId = props.scope.kind === 'global' ? '' : props.scope.featureId
  const agentId = props.scope.kind === 'agent' ? props.scope.agentId : ''
  const scope = useMemo<NotificationScopeView>(
    () =>
      kind === 'global'
        ? { kind: 'global' }
        : kind === 'feature'
          ? { kind: 'feature', featureId }
          : { kind: 'agent', featureId, agentId },
    [kind, featureId, agentId],
  )
  const source = useMemo(
    () =>
      (props.source === 'desktop' ? desktopSource() : null) ??
      (gatewayScope() ? gatewaySource() : null) ??
      projectSource({ scope }),
    [props.source, scope],
  )
  const { data, error, mutate } = useSWR<NotificationListResponse>(
    [source.key, showArchived],
    () => source.list({ includeArchived: showArchived, refresh: false }),
    {
      refreshInterval: 30_000,
      revalidateOnFocus: true,
      shouldRetryOnError: false,
    },
  )

  const sync = useCallback(async (): Promise<void> => {
    try {
      await source.list({ includeArchived: showArchived, refresh: true })
      setActionError(null)
      await mutate()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    }
  }, [mutate, source, showArchived])

  useEffect(() => {
    if (source.syncInBackground) void sync()
  }, [source, sync])

  useEffect(() => {
    if (!open) return
    void sync()
  }, [open, sync])

  useEffect(() => {
    if (!source.syncInBackground) return
    const timer = window.setInterval(() => {
      void sync()
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [source, sync])

  useEffect(() => source.subscribe?.(() => void mutate()), [source, mutate])

  const archive = async (next: {
    items?: NotificationItem[]
    archived: boolean
  }): Promise<void> => {
    setBusy(next.items?.[0]?.id ?? 'all')
    try {
      await source.archive(next)
      setActionError(null)
      await mutate()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setBusy(null)
    }
  }

  const markRead = async (items?: NotificationItem[]): Promise<void> => {
    if (!items) setBusy('read-all')
    try {
      await source.markRead(items ? { items } : {})
      setActionError(null)
      await mutate()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      if (!items) setBusy(null)
    }
  }

  return {
    data,
    error,
    scope,
    showArchived,
    setShowArchived,
    busy,
    actionError,
    confirmArchiveAll,
    setConfirmArchiveAll,
    archive,
    markRead,
    notifications: data?.notifications ?? [],
    unread: data?.unreadCount ?? 0,
  }
}
