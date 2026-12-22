import { useEffect, useState } from 'react'

import { desktopBridge } from '@agent-center/utils/host/host/host'

/**
 * The workspace's global pickers: Cmd/Ctrl+P opens file search and Alt+A opens
 * NPM scripts, from the keyboard or from the desktop app's menu.
 */
export function useWorkspaceShortcuts() {
  const [fileSearchOpen, setFileSearchOpen] = useState(false)
  const [npmScriptsOpen, setNpmScriptsOpen] = useState(false)

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.repeat ||
        event.altKey ||
        event.shiftKey
      )
        return
      if (!(event.metaKey || event.ctrlKey) || event.key.toLowerCase() !== 'p') return
      event.preventDefault()
      event.stopPropagation()
      setFileSearchOpen(true)
    }
    window.addEventListener('keydown', onKeyDown, true)
    const unsubscribe = desktopBridge()?.onOpenFileSearchRequest?.(() =>
      setFileSearchOpen(true),
    )
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      unsubscribe?.()
    }
  }, [])

  useEffect(() => {
    const open = () => setNpmScriptsOpen(true)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.repeat) return
      if (!event.altKey || event.metaKey || event.ctrlKey || event.shiftKey) return
      if (event.code !== 'KeyA') return
      event.preventDefault()
      event.stopPropagation()
      open()
    }
    window.addEventListener('keydown', onKeyDown, true)
    const unsubscribe = desktopBridge()?.onOpenNpmScriptsRequest?.(open)
    return () => {
      window.removeEventListener('keydown', onKeyDown, true)
      unsubscribe?.()
    }
  }, [])

  return { fileSearchOpen, setFileSearchOpen, npmScriptsOpen, setNpmScriptsOpen }
}
