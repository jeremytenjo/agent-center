import { useState } from 'react'
import type { IDockviewHeaderActionsProps } from 'dockview-react'
import { PlusIcon } from 'lucide-react'

import { Button } from '../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog'
import { Field, FieldGroup, FieldLabel } from '../../components/ui/field'
import { Input } from '../../components/ui/input'
import { websiteAddress } from './utils/websiteAddress'

/** Adds a website tab to the group whose header rendered it. */
export function WebsiteHeaderActions(props: IDockviewHeaderActionsProps) {
  const [open, setOpen] = useState(false)
  const [address, setAddress] = useState('')
  const [error, setError] = useState('')

  const add = (): void => {
    try {
      const { url } = websiteAddress({ value: address })
      props.containerApi.addPanel({
        id: crypto.randomUUID(),
        component: 'website',
        tabComponent: 'websiteTab',
        title: url.hostname,
        params: { url: url.href },
        position: { referenceGroup: props.group.id, direction: 'within' },
      })
      setAddress('')
      setError('')
      setOpen(false)
    } catch {
      setError('Enter a valid website address.')
    }
  }

  const change = (value: string): void => {
    setAddress(value)
    if (error) setError('')
  }

  const changeOpen = (next: boolean): void => {
    setOpen(next)
    if (!next) {
      setAddress('')
      setError('')
    }
  }

  return (
    <>
      <Button
        variant='ghost'
        size='icon-sm'
        aria-label='Add website tab'
        title='Add website tab'
        onClick={() => setOpen(true)}
      >
        <PlusIcon />
      </Button>
      <Dialog open={open} onOpenChange={changeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Add website</DialogTitle>
            <DialogDescription>
              Open a website beside the project preview.
            </DialogDescription>
          </DialogHeader>
          <form
            className='flex flex-col gap-4'
            onSubmit={(event) => {
              event.preventDefault()
              add()
            }}
          >
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor='workspace-website-address'>
                  Website address
                </FieldLabel>
                <Input
                  id='workspace-website-address'
                  value={address}
                  onChange={(event) => change(event.target.value)}
                  placeholder='https://example.com'
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? 'workspace-website-address-error' : undefined}
                  autoFocus
                />
                {error ? (
                  <p
                    id='workspace-website-address-error'
                    role='alert'
                    className='text-sm text-destructive'
                  >
                    {error}
                  </p>
                ) : null}
              </Field>
            </FieldGroup>
            <DialogFooter>
              <Button type='button' variant='ghost' onClick={() => changeOpen(false)}>
                Cancel
              </Button>
              <Button type='submit'>Open</Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  )
}
