import { MailIcon, SparklesIcon } from 'lucide-react'

import { GlassButton, GlassCard } from '../../../../../vendor/liquid-glass'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { phoneHref } from '../phoneRoute/phoneRoute'

/** Email tab on the phone PWA. */
export function PhoneEmail() {
  return (
    <div className='flex min-h-dvh flex-col'>
      <PhoneHeader title='Email' />
      <main className='flex flex-col gap-3 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+5.5rem)]'>
        <GlassCard className='flex flex-col gap-3 rounded-2xl p-4'>
          <div className='flex items-start gap-3'>
            <span
              aria-hidden='true'
              className='flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary'
            >
              <MailIcon className='size-5' />
            </span>
            <div className='flex min-w-0 flex-1 flex-col gap-1'>
              <h2 className='text-base font-semibold'>Email on Agent Center</h2>
              <p className='text-sm text-pretty text-muted-foreground'>
                Manage connected Gmail accounts and full inbox threads on your Mac, or ask
                your Personal Assistant from here to summarize and check your mail.
              </p>
            </div>
          </div>
          <div className='flex flex-wrap gap-2'>
            <GlassButton
              asChild
              size='sm'
              material='tinted'
              icon={<SparklesIcon />}
              iconPosition='start'
              className='bg-primary text-primary-foreground'
            >
              <a href={phoneHref({ name: 'personal', tab: 'conversations' })}>
                Ask Personal Assistant
              </a>
            </GlassButton>
          </div>
        </GlassCard>
      </main>
    </div>
  )
}
