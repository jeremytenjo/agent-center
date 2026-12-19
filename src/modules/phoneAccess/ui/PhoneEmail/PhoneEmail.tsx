import { useState } from 'react'
import { ChevronRight, Loader2Icon, MailIcon, SparklesIcon } from 'lucide-react'

import { GlassButton, GlassCard } from '../../../../../vendor/liquid-glass'
import { PERSONAL_ASSISTANT_TYPE_ID } from '../../../../schemas/agentType.schema'
import { apiPost, setApiBase } from '../../../../utils/api'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { phoneHref } from '../phoneRoute/phoneRoute'

const QUICK_PROMPTS = [
  {
    id: 'unread',
    label: 'Summarize unread emails',
    prompt: 'Summarize my unread emails and highlight anything urgent.',
  },
  {
    id: 'today',
    label: 'Review today’s inbox',
    prompt: 'Give me a brief rundown of the emails I received today.',
  },
] as const

/** Email tab on the phone PWA: quick Personal Assistant email actions and Mac info. */
export function PhoneEmail() {
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const askAssistant = async (props: { id: string; prompt: string }): Promise<void> => {
    setBusyId(props.id)
    setError(null)
    try {
      setApiBase('/personal')
      const { conversation } = await apiPost<{ conversation: { id: string } }>({
        path: '/api/agent-conversations',
        body: { typeId: PERSONAL_ASSISTANT_TYPE_ID },
      })
      await apiPost({
        path: `/api/agent-conversations/${encodeURIComponent(conversation.id)}/messages`,
        body: { message: props.prompt },
      })
      window.location.hash = phoneHref({
        name: 'personalConversation',
        conversationId: conversation.id,
      })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
      setBusyId(null)
    }
  }

  return (
    <div className='flex min-h-dvh flex-col'>
      <PhoneHeader title='Email' subtitle='Via Personal Assistant' />
      <main className='flex flex-col gap-3 p-3 pb-[calc(env(safe-area-inset-bottom,0px)+6rem)]'>
        <section aria-label='Quick email actions' className='flex flex-col gap-2'>
          <h2 className='px-1 text-xs font-medium text-muted-foreground'>
            Quick actions
          </h2>
          {QUICK_PROMPTS.map((item) => {
            const busy = busyId === item.id
            return (
              <button
                key={item.id}
                type='button'
                disabled={busyId !== null}
                onClick={() => void askAssistant({ id: item.id, prompt: item.prompt })}
                className='flex min-h-14 touch-manipulation items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left transition-colors active:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring'
              >
                <span
                  aria-hidden='true'
                  className='flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary'
                >
                  {busy ? (
                    <Loader2Icon className='size-4 motion-safe:animate-spin' />
                  ) : (
                    <SparklesIcon className='size-4' />
                  )}
                </span>
                <span className='min-w-0 flex-1 text-sm font-medium'>
                  {busy ? 'Starting conversation…' : item.label}
                </span>
                <ChevronRight
                  aria-hidden='true'
                  className='size-4 shrink-0 text-muted-foreground'
                />
              </button>
            )
          })}
        </section>
        {error ? (
          <p
            role='alert'
            className='rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2.5 text-xs text-pretty text-destructive'
          >
            {error}
          </p>
        ) : null}
        <GlassCard className='flex flex-col gap-3 rounded-2xl p-4'>
          <div className='flex items-start gap-3'>
            <span
              aria-hidden='true'
              className='flex size-9 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground'
            >
              <MailIcon className='size-4' />
            </span>
            <div className='flex min-w-0 flex-1 flex-col gap-1'>
              <h2 className='text-sm font-semibold'>Full inbox on Mac</h2>
              <p className='text-xs text-pretty text-muted-foreground'>
                Connected Gmail accounts and full email threads are managed in Agent
                Center on your Mac.
              </p>
            </div>
          </div>
          <div className='flex justify-end'>
            <GlassButton
              asChild
              size='md'
              icon={<SparklesIcon />}
              iconPosition='start'
              className='touch-manipulation'
            >
              <a href={phoneHref({ name: 'personal', tab: 'conversations' })}>
                Open Assistant
              </a>
            </GlassButton>
          </div>
        </GlassCard>
      </main>
    </div>
  )
}
