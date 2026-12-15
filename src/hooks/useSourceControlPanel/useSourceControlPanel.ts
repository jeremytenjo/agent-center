import { useState } from 'react'

/**
 * Open state for a chat's Source control panel. `open` shows its changes list,
 * or one file's diff when given a path, such as a row of a changes card;
 * `props` spreads onto `SourceControlPanel`.
 */
export function useSourceControlPanel(): {
  open: (path?: string) => void
  props: {
    open: boolean
    initialPath: string | null
    onOpenChange: (open: boolean) => void
  }
} {
  const [panel, setPanel] = useState<{ open: boolean; path: string | null }>({
    open: false,
    path: null,
  })
  return {
    open: (path) => setPanel({ open: true, path: path ?? null }),
    props: {
      open: panel.open,
      initialPath: panel.path,
      onOpenChange: (open) =>
        setPanel((current) => ({ open, path: open ? current.path : null })),
    },
  }
}
