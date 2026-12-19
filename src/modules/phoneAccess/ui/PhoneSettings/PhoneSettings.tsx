import { Smartphone } from 'lucide-react'

import { GlassCard } from '../../../../../vendor/liquid-glass'
import { Badge } from '../../../../components/ui/badge'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { PhoneNotifications } from '../PhoneNotifications/PhoneNotifications'

/** Settings tab on the phone PWA: push notifications and pairing info. */
export function PhoneSettings(props: { deviceName?: string }) {
  return (
    <div className='flex min-h-dvh flex-col'>
      <PhoneHeader title='Settings' />
      <main className='flex flex-col gap-3 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)]'>
        <PhoneNotifications variant='card' />
        <GlassCard className='flex items-start gap-3 rounded-2xl p-4'>
          <span
            aria-hidden='true'
            className='flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground'
          >
            <Smartphone className='size-4' />
          </span>
          <div className='flex min-w-0 flex-1 flex-col gap-1.5'>
            <div className='flex items-center justify-between gap-2'>
              <h2 className='truncate text-sm font-semibold'>
                {props.deviceName ?? 'Paired device'}
              </h2>
              <Badge variant='success' className='shrink-0'>
                Connected
              </Badge>
            </div>
            <p className='text-xs text-pretty text-muted-foreground'>
              AI providers, permissions, and device pairing are managed in Agent Center
              Settings on your Mac.
            </p>
          </div>
        </GlassCard>
      </main>
    </div>
  )
}
