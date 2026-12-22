import { createContext, useContext, useEffect, useRef, type ReactNode } from 'react'
import useSWR, { type SWRConfiguration } from 'swr'
import type { ZodType } from 'zod'

import { apiGet } from '@agent-center/utils/api/api/api'

/**
 * How one email shell reaches its data. The phone PWA and the desktop app run
 * the same hooks and components; this is the only thing that differs.
 */
export type EmailShell = {
  /** First element of every SWR key, so a shell's caches never mix with another's. */
  scope: string
  /** Pushes a callback when mail changed on the server; returns an unsubscribe. */
  subscribe?: (onChange: () => void) => () => void
  /** A link to a thread, for shells that navigate by URL (the phone). */
  threadHref?: (props: { accountId: string; threadId: string }) => string
  /** Warms a thread's cache before navigation. */
  preloadThread?: (props: { accountId: string; threadId: string }) => void
  /** Opens a thread's dedicated agent conversation once the server created it. */
  openConversation?: (props: {
    accountId: string
    threadId: string
    conversationId: string
  }) => void
  /** Touch layout: larger targets, no hover-only controls. */
  touch: boolean
}

const EmailShellContext = createContext<EmailShell>({ scope: 'email', touch: false })

const listeners = new Map<string, Set<() => void>>()

/** Tells every email list and thread in a shell to refetch. */
export function notifyEmailChanged(props: { scope: string }): void {
  listeners.get(props.scope)?.forEach((listener) => listener())
}

/** Calls `onChange` whenever mail in the shell changed, here or on the server. */
export function useEmailChanged(onChange: () => void): void {
  const { scope } = useEmailShell()
  const ref = useRef(onChange)
  ref.current = onChange
  useEffect(() => {
    const listener = (): void => ref.current()
    const set = listeners.get(scope) ?? new Set()
    set.add(listener)
    listeners.set(scope, set)
    return () => {
      set.delete(listener)
    }
  }, [scope])
}

/** Provides the shell to every shared email hook and component below it. */
export function EmailShellProvider(props: { shell: EmailShell; children: ReactNode }) {
  const { scope, subscribe } = props.shell
  useEffect(() => {
    if (!subscribe) return
    let timer: number | undefined
    const unsubscribe = subscribe(() => {
      if (timer !== undefined) return
      timer = window.setTimeout(() => {
        timer = undefined
        notifyEmailChanged({ scope })
      }, 250)
    })
    return () => {
      unsubscribe()
      if (timer !== undefined) window.clearTimeout(timer)
    }
  }, [scope, subscribe])
  return (
    <EmailShellContext.Provider value={props.shell}>
      {props.children}
    </EmailShellContext.Provider>
  )
}

export function useEmailShell(): EmailShell {
  return useContext(EmailShellContext)
}

/** The SWR key of an email endpoint in a shell. */
export const emailKey = (scope: string, path: string): [string, string] => [scope, path]

export const fetchEmail = <T,>([, path]: [string, string]): Promise<T> =>
  apiGet<T>({ path })

/** One email endpoint through SWR, refetched when mail changes. */
export function useEmailResource<T>(props: {
  path: string | null
  schema?: ZodType<T>
  config?: SWRConfiguration<T>
}) {
  const { scope } = useEmailShell()
  const resource = useSWR<T>(
    props.path === null ? null : emailKey(scope, props.path),
    ([, path]: [string, string]) => apiGet<T>({ path, schema: props.schema }),
    { revalidateOnFocus: true, keepPreviousData: true, ...props.config },
  )
  useEmailChanged(() => {
    if (props.path !== null) void resource.mutate()
  })
  return resource
}

/** A thrown value as a message for the person. */
export const errorMessage = (reason: unknown): string =>
  reason instanceof Error ? reason.message : String(reason)
