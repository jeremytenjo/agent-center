import { type RefObject } from 'react'
import { ChevronDownIcon, ChevronUpIcon, Undo2Icon, XIcon } from 'lucide-react'

import { Button } from '../../../../../components/ui/button'
import type { InlineChangeHunk } from '../inlineChanges/inlineChanges'

/**
 * One working-tree change under the editor's gutter marker: the lines before
 * and after, with previous, next, revert and close.
 */
export function ChangePopup(props: {
  popupRef: RefObject<HTMLDivElement | null>
  popup: { hunk: InlineChangeHunk; index: number; top: number }
  fileName: string
  total: number
  onShow: (index: number) => void
  onRevert: () => void
  onClose: () => void
}) {
  return (
    <div
      ref={props.popupRef}
      className='absolute left-2 z-50 w-[min(680px,calc(100%-1rem))] overflow-hidden rounded-lg border border-border bg-popover shadow-2xl'
      style={{ top: props.popup.top }}
    >
      <div className='flex flex-wrap items-center gap-2 border-b border-border/70 bg-muted/40 px-3 py-2 text-xs'>
        <span className='min-w-0 truncate font-mono font-medium'>{props.fileName}</span>
        <span className='text-muted-foreground'>Local Changes (Working Tree)</span>
        <span className='text-muted-foreground'>
          {props.popup.index + 1} of {props.total}{' '}
          {props.total === 1 ? 'change' : 'changes'}
        </span>
        <div className='ml-auto flex items-center gap-0.5'>
          <Button
            type='button'
            variant='ghost'
            size='icon-xs'
            aria-label='Previous change'
            title='Previous change'
            onClick={() => props.onShow(props.popup.index - 1)}
          >
            <ChevronUpIcon />
          </Button>
          <Button
            type='button'
            variant='ghost'
            size='icon-xs'
            aria-label='Next change'
            title='Next change'
            onClick={() => props.onShow(props.popup.index + 1)}
          >
            <ChevronDownIcon />
          </Button>
          <Button
            type='button'
            variant='ghost'
            size='icon-xs'
            aria-label='Revert change'
            title='Revert change'
            onClick={props.onRevert}
          >
            <Undo2Icon />
          </Button>
          <Button
            type='button'
            variant='ghost'
            size='icon-xs'
            aria-label='Close change preview'
            title='Close'
            onClick={props.onClose}
          >
            <XIcon />
          </Button>
        </div>
      </div>
      <div className='max-h-72 overflow-auto p-2 font-mono text-[11px] leading-relaxed'>
        {(props.popup.hunk.before
          ? props.popup.hunk.before.replace(/\n$/, '').split('\n')
          : []
        ).map((text, index) => (
          <div
            key={`before-${index}`}
            className='flex gap-2 rounded-sm bg-destructive/10 px-2 text-destructive'
          >
            <span className='w-8 shrink-0 text-right opacity-60'>
              {props.popup.hunk.beforeStartLine + index}
            </span>
            <span className='w-3 shrink-0'>-</span>
            <span className='whitespace-pre-wrap'>{text || ' '}</span>
          </div>
        ))}
        {(props.popup.hunk.after
          ? props.popup.hunk.after.replace(/\n$/, '').split('\n')
          : []
        ).map((text, index) => (
          <div
            key={`after-${index}`}
            className='flex gap-2 rounded-sm bg-success/10 px-2 text-success'
          >
            <span className='w-8 shrink-0 text-right opacity-60'>
              {props.popup.hunk.startLine + index}
            </span>
            <span className='w-3 shrink-0'>+</span>
            <span className='whitespace-pre-wrap'>{text || ' '}</span>
          </div>
        ))}
      </div>
    </div>
  )
}
