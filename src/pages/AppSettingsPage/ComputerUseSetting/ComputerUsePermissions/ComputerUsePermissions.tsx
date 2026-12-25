import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Skeleton } from '../../../../components/ui/skeleton'
import {
  isPermissionGranted,
  type SystemPermission,
  useSystemPermissions,
} from '../useSystemPermissions/useSystemPermissions'

const PERMISSIONS: { id: SystemPermission; title: string; description: string }[] = [
  {
    id: 'screen',
    title: 'Screen Recording',
    description: 'To see what is on screen.',
  },
  {
    id: 'accessibility',
    title: 'Accessibility',
    description: 'To read and operate other apps’ controls.',
  },
]

/**
 * The macOS access computer use needs, granted to Agent Center in its own
 * name. Agents inherit it. Renders nothing off macOS or outside the desktop app.
 */
export function ComputerUsePermissions(props: { enabled: boolean }) {
  const permissions = useSystemPermissions()
  if (!permissions.available) return null
  if (permissions.error) return <ErrorMessage message={permissions.error} />
  const status = permissions.status
  if (!status)
    return (
      <div
        className='flex flex-col gap-2'
        role='status'
        aria-label='Loading macOS access'
      >
        <Skeleton className='h-9 w-full rounded-md' />
        <Skeleton className='h-9 w-full rounded-md' />
      </div>
    )
  if (!status.supported) return null
  const missing = PERMISSIONS.filter(
    (item) => !isPermissionGranted({ status, id: item.id }),
  )

  return (
    <div className='flex flex-col gap-2'>
      <p className='text-sm font-medium text-foreground'>Needs macOS access</p>
      <ul className='flex flex-col divide-y rounded-md border'>
        {PERMISSIONS.map((permission) => {
          const granted = isPermissionGranted({ status, id: permission.id })
          return (
            <li
              key={permission.id}
              aria-label={permission.title}
              className='flex flex-col gap-1.5 px-3 py-2.5'
            >
              <div className='flex items-center justify-between gap-3'>
                <div className='flex min-w-0 flex-col'>
                  <span className='text-sm text-foreground'>{permission.title}</span>
                  <span className='text-sm text-pretty text-muted-foreground'>
                    {permission.description}
                  </span>
                </div>
                {granted ? (
                  <Badge variant='success'>Granted</Badge>
                ) : (
                  <Button
                    size='sm'
                    disabled={permissions.requesting !== null}
                    onClick={() => void permissions.request(permission.id)}
                  >
                    {permissions.requesting === permission.id
                      ? 'Asking…'
                      : 'Grant access'}
                  </Button>
                )}
              </div>
              {!granted && permissions.requested.has(permission.id) ? (
                <p className='text-sm text-pretty text-muted-foreground'>
                  macOS doesn’t add Agent Center to this list by itself. Drag Agent Center
                  from the Finder window that opened into the {permission.title} list in
                  System Settings (or click “+” and choose it) and turn it on. If it is
                  already on there, remove it with “−” and add it again.
                </p>
              ) : null}
            </li>
          )
        })}
      </ul>
      {missing.length > 0 && permissions.requested.size > 0 ? (
        <div className='flex items-center justify-between gap-3 rounded-md border px-3 py-2.5'>
          <p className='text-sm text-pretty text-muted-foreground'>
            macOS applies new access after Agent Center restarts. If macOS offers “Quit &
            Reopen”, choose “Later” and restart here.
          </p>
          {permissions.restart ? (
            <Button size='sm' variant='outline' onClick={permissions.restart}>
              Restart Agent Center
            </Button>
          ) : null}
        </div>
      ) : null}
      {props.enabled && missing.length > 0 ? (
        <p role='status' className='text-sm text-pretty text-warning'>
          Computer use is on, but agents can’t use it until{' '}
          {missing.length === 1 ? `${missing[0].title} is` : 'both are'} granted.
        </p>
      ) : null}
    </div>
  )
}
