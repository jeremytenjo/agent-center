import useSWR from 'swr'
import { Smartphone } from 'lucide-react'

import { Badge } from '../../../../components/ui/badge'
import { Card } from '../../../../components/ui/card'
import { readPhoneSession } from '../gatewayApi/gatewayApi'
import { PhoneHostUpdate } from './PhoneHostUpdate'
import { PhonePushNotifications } from './PhonePushNotifications'

/**
 * Settings behind the phone gateway: this device's notifications and pairing.
 * Everything else in Agent Center settings is configuration, which stays on
 * the Mac (see docs/phone-access.md).
 */
export function PhoneDeviceSettings() {
  const session = useSWR('/gateway/session', readPhoneSession)
  return (
    <div className='flex flex-col gap-3 p-4'>
      <PhoneHostUpdate />
      <PhonePushNotifications />
      <Card className='flex-row items-start gap-3 rounded-2xl p-4'>
        <span
          aria-hidden='true'
          className='flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground'
        >
          <Smartphone className='size-4' />
        </span>
        <div className='flex min-w-0 flex-1 flex-col gap-1.5'>
          <div className='flex items-center justify-between gap-2'>
            <h2 className='truncate text-sm font-semibold'>
              {session.data?.device?.name ?? 'Paired device'}
            </h2>
            <Badge variant='success' className='shrink-0'>
              Connected
            </Badge>
          </div>
          <p className='text-xs text-pretty text-muted-foreground'>
            AI providers, permissions, and device pairing are managed in Agent Center
            settings on your Mac.
          </p>
        </div>
      </Card>
    </div>
  )
}
