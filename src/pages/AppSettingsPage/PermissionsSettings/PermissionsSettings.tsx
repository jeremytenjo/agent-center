import { useCallback, useEffect, useState } from 'react'

import type { SystemPermissionStatus } from '../../../components/PreviewWorkspace/NativePreview'
import { Badge } from '../../../components/ui/badge'
import { Button } from '../../../components/ui/button'
import { Card, CardAction, CardContent, CardHeader } from '../../../components/ui/card'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '../../../components/ui/empty'
import { Skeleton } from '../../../components/ui/skeleton'
import { Section } from '../../../components/ui/Ui'
import { desktopBridge } from '../../../lib/host/host'

type Permission = 'screen' | 'accessibility'

const PERMISSIONS: { id: Permission; title: string; description: string }[] = [
  {
    id: 'screen',
    title: 'Screen Recording',
    description:
      'Lets agents take screenshots to check what an app or page looks like on screen.',
  },
  {
    id: 'accessibility',
    title: 'Accessibility',
    description:
      'Lets agents read and operate other apps’ controls, such as clicking and typing.',
  },
]

const granted = (props: { status: SystemPermissionStatus; id: Permission }): boolean =>
  props.id === 'screen' ? props.status.screen === 'granted' : props.status.accessibility

/**
 * macOS access Agent Center asks for in its own name. Agents and project
 * servers it starts inherit it, so they can see and operate the screen.
 */
export function PermissionsSettings() {
  const desktop = desktopBridge()
  const [status, setStatus] = useState<SystemPermissionStatus | null>(null)
  const [requesting, setRequesting] = useState<Permission | null>(null)
  const [requested, setRequested] = useState<Set<Permission>>(new Set())
  const [error, setError] = useState<string | null>(null)

  const refresh = useCallback(() => {
    void desktop
      ?.systemPermissions?.()
      .then(setStatus)
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : String(reason)),
      )
  }, [desktop])

  useEffect(() => {
    refresh()
    // A grant made in System Settings shows up when the user comes back or
    // toggles it side-by-side without refocusing this window.
    window.addEventListener('focus', refresh)
    const timer = window.setInterval(refresh, 2000)
    return () => {
      window.removeEventListener('focus', refresh)
      window.clearInterval(timer)
    }
  }, [refresh])

  if (!desktop?.systemPermissions || !desktop.requestSystemPermission)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Permissions need the desktop app</EmptyTitle>
          <EmptyDescription className='text-pretty'>
            Screen Recording and Accessibility access are granted to the Agent Center
            desktop app on macOS.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  if (error)
    return (
      <p role='alert' className='text-sm text-destructive'>
        {error}
      </p>
    )
  if (!status)
    return (
      <div className='flex flex-col gap-4' role='status' aria-label='Loading permissions'>
        {[0, 1].map((item) => (
          <Card key={item} aria-hidden='true' className='gap-0'>
            <CardHeader className='pb-3'>
              <Skeleton className='h-4 w-32' />
              <CardAction>
                <Skeleton className='h-7 w-24 rounded-md' />
              </CardAction>
            </CardHeader>
            <CardContent className='flex flex-col gap-2'>
              <Skeleton className='h-4 w-5/6' />
              <Skeleton className='h-4 w-2/3' />
            </CardContent>
          </Card>
        ))}
      </div>
    )
  if (!status.supported)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>Nothing to grant on this system</EmptyTitle>
          <EmptyDescription className='text-pretty'>
            Screen Recording and Accessibility permissions only exist on macOS.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )

  const request = async (permission: Permission): Promise<void> => {
    setRequesting(permission)
    try {
      setStatus(await desktop.requestSystemPermission!(permission))
      setRequested((current) => new Set(current).add(permission))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setRequesting(null)
    }
  }

  return (
    <div className='flex flex-col gap-4'>
      {PERMISSIONS.map((permission) => {
        const isGranted = granted({ status, id: permission.id })
        return (
          <Section
            key={permission.id}
            title={permission.title}
            action={
              isGranted ? (
                <Badge variant='success'>Granted</Badge>
              ) : (
                <Button
                  size='sm'
                  disabled={requesting !== null}
                  onClick={() => void request(permission.id)}
                >
                  {requesting === permission.id ? 'Asking…' : 'Grant access'}
                </Button>
              )
            }
          >
            <div className='flex flex-col gap-1.5 text-sm text-muted-foreground'>
              <p className='text-pretty'>{permission.description}</p>
              {!isGranted && requested.has(permission.id) ? (
                <p className='text-pretty'>
                  Turn on Agent Center in System Settings, then quit and reopen Agent
                  Center. macOS applies{' '}
                  {permission.id === 'screen' ? 'Screen Recording' : 'Accessibility'}{' '}
                  access to apps started after it is granted.
                  {permission.id === 'accessibility'
                    ? ' If it is already turned on from an older build, remove it with “−” in System Settings and grant access again.'
                    : ''}
                </p>
              ) : null}
            </div>
          </Section>
        )
      })}
    </div>
  )
}
