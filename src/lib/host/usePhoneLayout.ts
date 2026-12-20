import { useSyncExternalStore } from 'react'

import { hostKind } from './host'

/** Phones, and only phones: the desktop app keeps its layout at any window width. */
export const PHONE_LAYOUT_QUERY = '(max-width: 767px)'

function phoneMedia(): MediaQueryList | undefined {
  return typeof window === 'undefined' || !window.matchMedia
    ? undefined
    : window.matchMedia(PHONE_LAYOUT_QUERY)
}

/** Whether the UI uses the phone layout: a browser (not the desktop app) on a phone-sized screen. */
export function isPhoneLayout(): boolean {
  return hostKind() === 'web' && phoneMedia()?.matches === true
}

function subscribe(onChange: () => void): () => void {
  const media = phoneMedia()
  media?.addEventListener('change', onChange)
  return () => media?.removeEventListener('change', onChange)
}

/** `isPhoneLayout`, following rotation and resizes. */
export function usePhoneLayout(): boolean {
  return useSyncExternalStore(subscribe, isPhoneLayout, () => false)
}
