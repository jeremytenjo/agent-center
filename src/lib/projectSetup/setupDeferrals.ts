import { useMemo, useSyncExternalStore } from 'react'

import type { ProjectSetupIssue } from './projectSetup'

type StepId = ProjectSetupIssue['id']

const changeEvent = 'ac:setup-deferred'
const storageKey = (conversationId: string): string =>
  `ac:setup-deferred:${conversationId}`

/** The steps answered with "Not now" in one setup conversation, as stored. */
function readRaw(conversationId: string | null): string {
  if (!conversationId || typeof window === 'undefined') return ''
  try {
    return window.localStorage.getItem(storageKey(conversationId)) ?? ''
  } catch {
    return ''
  }
}

/** Leaves a setup step for later: setup counts as done without it. */
export function deferSetupStep(props: { conversationId: string; id: StepId }): void {
  const current = readRaw(props.conversationId).split(',').filter(Boolean)
  if (current.includes(props.id)) return
  try {
    window.localStorage.setItem(
      storageKey(props.conversationId),
      [...current, props.id].join(','),
    )
  } catch {
    /* Without storage the step simply shows again next time. */
  }
  window.dispatchEvent(new Event(changeEvent))
}

const subscribe = (onChange: () => void): (() => void) => {
  window.addEventListener(changeEvent, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(changeEvent, onChange)
    window.removeEventListener('storage', onChange)
  }
}

/** The setup steps left for later in this conversation. */
export function useSetupDeferrals(conversationId: string | null): StepId[] {
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(conversationId),
    () => '',
  )
  return useMemo(() => raw.split(',').filter(Boolean) as StepId[], [raw])
}
