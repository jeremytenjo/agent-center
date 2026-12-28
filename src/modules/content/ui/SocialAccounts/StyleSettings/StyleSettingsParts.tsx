import { RotateCcwIcon } from 'lucide-react'

import { Button } from '../../../../../components/ui/button'
import {
  Card,
  CardContent,
  CardFooter,
  CardHeader,
} from '../../../../../components/ui/card'
import { Skeleton } from '../../../../../components/ui/skeleton'

export function StyleSettingsSkeleton(props: { noun: string; project: boolean }) {
  return (
    <div className='flex flex-col gap-4' aria-label={`Loading ${props.noun}`}>
      <Card size='sm'>
        <CardHeader>
          <div className='flex flex-wrap items-center justify-between gap-3'>
            <div className='flex flex-col gap-1.5'>
              <Skeleton className='h-4 w-28' />
              <Skeleton className='h-3.5 w-80 max-w-full' />
            </div>
            {props.project ? (
              <div className='flex items-center gap-2'>
                <Skeleton className='h-5 w-9 rounded-full' />
                <Skeleton className='h-3.5 w-28' />
              </div>
            ) : null}
          </div>
        </CardHeader>
        <CardContent>
          <Skeleton className='h-48 w-full rounded-md' />
        </CardContent>
        <CardFooter>
          <Skeleton className='h-8 w-24 rounded-md' />
        </CardFooter>
      </Card>
    </div>
  )
}

/** The global (or built-in default) style a project inherits, or how to set one. */
export function InheritedStyle(props: {
  noun: string
  prompt: string
  isDefault: boolean
}) {
  return props.prompt.trim() ? (
    <div className='flex flex-col gap-2'>
      <p className='text-xs font-medium text-muted-foreground'>
        {props.isDefault ? `Default ${props.noun}` : `Global ${props.noun}`}
      </p>
      <div className='rounded-lg border bg-muted/40 px-3 py-2.5 text-sm whitespace-pre-wrap text-foreground/90'>
        {props.prompt}
      </div>
    </div>
  ) : (
    <p className='text-sm text-muted-foreground'>
      No global {props.noun} set yet. Set one in Agent Center settings, or turn on the
      override above for this project.
    </p>
  )
}

/** Save, the optional reset (to the global or default style), and the saved notice. */
export function StyleSaveActions(props: {
  busy: boolean
  dirty: boolean
  savedNotice: boolean
  onSave: () => void
  reset?: { label: string; run: () => void }
}) {
  return (
    <>
      <div className='flex items-center gap-2'>
        <Button
          type='button'
          size='sm'
          disabled={props.busy || !props.dirty}
          onClick={props.onSave}
        >
          {props.busy ? 'Saving…' : 'Save'}
        </Button>
        {props.reset ? (
          <Button
            type='button'
            size='sm'
            variant='ghost'
            disabled={props.busy}
            onClick={props.reset.run}
          >
            <RotateCcwIcon data-icon='inline-start' />
            {props.reset.label}
          </Button>
        ) : null}
      </div>
      {props.savedNotice ? (
        <span role='status' className='text-xs text-muted-foreground'>
          Saved
        </span>
      ) : null}
    </>
  )
}
