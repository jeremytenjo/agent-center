import { useState, type ReactNode } from 'react'
import { CopyIcon } from 'lucide-react'

import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuTrigger,
} from '../../../../ui/context-menu'
import { copyImageToClipboard } from './copyImageToClipboard'

/**
 * Right-click menu for an image in a note. Copy puts the image itself on the
 * clipboard, so it pastes into other apps as a picture.
 */
export function MediaCopyMenu(props: {
  url: string
  label: string
  children: ReactNode
}) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = async () => {
    try {
      await copyImageToClipboard({ url: props.url })
      setStatus('copied')
    } catch {
      setStatus('failed')
    }
    window.setTimeout(() => setStatus('idle'), 2_000)
  }
  return (
    <ContextMenu onOpenChange={(open) => open && setStatus('idle')}>
      <ContextMenuTrigger asChild>
        <div className='relative inline-block max-w-full'>
          {props.children}
          {status !== 'idle' ? (
            <span
              role='status'
              className='absolute top-2 left-2 rounded-md bg-background/90 px-2 py-1 text-xs text-foreground shadow-sm'
            >
              {status === 'copied' ? 'Image copied' : 'Could not copy the image'}
            </span>
          ) : null}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={() => void copy()} aria-label={`Copy ${props.label}`}>
          <CopyIcon />
          Copy
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}
