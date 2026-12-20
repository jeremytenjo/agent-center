import { useCallback, useEffect, useRef, useState } from 'react'

import { useEmailResource } from '../emailData/emailData'
import type { EmailAccountsResponse } from '../utils/emailApi/emailApi'

/** Where a shell remembers the account the person last opened. */
export type EmailAccountMemory = { key: string; storage: 'session' | 'local' }

export const PHONE_EMAIL_ACCOUNT: EmailAccountMemory = {
  key: 'phone-email-account',
  storage: 'session',
}

export const DESKTOP_EMAIL_ACCOUNT: EmailAccountMemory = {
  key: 'agent-center.email-default-account',
  storage: 'local',
}

const store = (memory: EmailAccountMemory): Storage | null => {
  try {
    return memory.storage === 'session' ? window.sessionStorage : window.localStorage
  } catch {
    return null
  }
}

export const readRememberedAccount = (memory: EmailAccountMemory): string | null => {
  try {
    return store(memory)?.getItem(memory.key) || null
  } catch {
    return null
  }
}

const rememberAccount = (memory: EmailAccountMemory, id: string): void => {
  try {
    store(memory)?.setItem(memory.key, id)
  } catch {
    /* Storage can be unavailable in private browsing. */
  }
}

/**
 * Connected accounts and the one being read. `select(null)` shows the account
 * list instead, for shells that have one; otherwise the remembered or first
 * account is active.
 */
export function useEmailAccounts(props: {
  memory: EmailAccountMemory
  /** An account the route names, which wins over the remembered one. */
  accountId?: string
}) {
  const resource = useEmailResource<EmailAccountsResponse>({
    path: '/api/email/accounts',
  })
  const accounts = resource.data?.accounts ?? []
  const [selectedId, setSelectedId] = useState<string | null>(
    () => props.accountId ?? readRememberedAccount(props.memory),
  )
  const [listing, setListing] = useState(false)
  const previousRouteAccount = useRef(props.accountId)
  const routeChanged = previousRouteAccount.current !== props.accountId

  useEffect(() => {
    previousRouteAccount.current = props.accountId
    if (props.accountId === undefined) return
    setSelectedId(props.accountId || null)
    if (props.accountId) setListing(false)
  }, [props.accountId])

  const remembered = readRememberedAccount(props.memory)
  const fallback =
    accounts.find((account) => account.id === remembered) ?? accounts[0] ?? null
  const requestedAccount =
    routeChanged && props.accountId !== undefined ? props.accountId : selectedId
  const explicitRoute =
    props.accountId !== undefined && requestedAccount === props.accountId
  const activeAccount =
    accounts.find((account) => account.id === requestedAccount) ??
    (explicitRoute || listing ? null : fallback)

  useEffect(() => {
    if (activeAccount && activeAccount.id !== remembered)
      rememberAccount(props.memory, activeAccount.id)
  }, [activeAccount, remembered, props.memory])

  const select = useCallback(
    (id: string | null) => {
      setListing(id === null)
      setSelectedId(id)
      if (id) rememberAccount(props.memory, id)
    },
    [props.memory],
  )

  return {
    resource,
    accounts,
    detectedClis: resource.data?.detectedClis ?? [],
    activeAccount,
    select,
  }
}
