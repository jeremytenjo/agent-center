import { useRef, useState } from 'react'

import { FileEdit } from '../../../components/FileEdit/FileEdit'
import { Button } from '../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog'

/** Edits the detected agent-center.config.ts file without leaving settings. */
export function ConfigFileDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  path: string | null
  displayPath?: string | null
  onSaved: () => void
}) {
  const save = useRef<(() => void) | null>(null)
  const closeAfterSave = useRef(false)
  const [dirty, setDirty] = useState(false)

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className='flex h-[min(82vh,820px)] w-[min(96vw,1100px)] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-[1100px]'>
        <DialogHeader className='shrink-0 border-b border-border px-4 py-3'>
          <DialogTitle className='text-sm'>Edit config file</DialogTitle>
          <DialogDescription className='font-mono text-xs break-all'>
            {props.displayPath ?? props.path}
          </DialogDescription>
        </DialogHeader>
        <div className='min-h-0 flex-1'>
          {props.path ? (
            <FileEdit
              key={props.path}
              path={props.path}
              line={1}
              onDirtyChange={setDirty}
              saveRef={save}
              onSaved={() => {
                setDirty(false)
                props.onSaved()
                if (!closeAfterSave.current) return
                closeAfterSave.current = false
                props.onOpenChange(false)
              }}
            />
          ) : null}
        </div>
        <DialogFooter className='shrink-0 border-t border-border px-4 py-3'>
          {dirty ? (
            <span className='mr-auto text-xs text-muted-foreground'>Unsaved changes</span>
          ) : null}
          <Button
            type='button'
            variant='outline'
            onClick={() => props.onOpenChange(false)}
          >
            Close
          </Button>
          <Button
            type='button'
            disabled={!dirty}
            onClick={() => {
              closeAfterSave.current = true
              save.current?.()
            }}
          >
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
