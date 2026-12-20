import { useMemo, useState } from 'react'
import { AlertCircle, EllipsisIcon, X } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '../../../../components/ui/dropdown-menu'
import { cn } from '../../../../lib/utils'
import {
  emailContactPhotosSchema,
  type EmailContactPhotos,
} from '../../../../schemas/email.schema'
import {
  emailContactPhotosPath,
  EmailMessageStream,
  EmailReplyComposer,
  emailThreadActions,
  loadOpenedAttachment,
  PHONE_EMAIL_ACCOUNT,
  threadPartner,
  useEmailAccounts,
  useEmailResource,
  useEmailThread,
  type OpenedEmailAttachment,
} from '../../../email/ui'
import { PhoneAttachmentViewer } from '../PhoneAttachmentViewer/PhoneAttachmentViewer'
import { useVisualViewport } from '../PhoneChat/useVisualViewport/useVisualViewport'
import { PhoneEmailShell } from '../PhoneEmailShell/PhoneEmailShell'
import { PhoneHeader } from '../PhoneHeader/PhoneHeader'
import { PhonePullToRefresh } from '../PhonePullToRefresh/PhonePullToRefresh'
import { phoneHref } from '../phoneRoute/phoneRoute'

/** Actions shown as header buttons; the rest go in the header's menu. */
const HEADER_ACTIONS = new Set(['star', 'archive'])

/**
 * One email conversation on the phone PWA: the shared thread, its actions and
 * reply field, with the agent conversation on the floating bottom-right button.
 */
export function PhoneEmailThread(props: { accountId: string; threadId: string }) {
  return (
    <PhoneEmailShell>
      <PhoneThread {...props} />
    </PhoneEmailShell>
  )
}

function PhoneThread(props: { accountId: string; threadId: string }) {
  const viewport = useVisualViewport()
  const { accounts } = useEmailAccounts({ memory: PHONE_EMAIL_ACCOUNT })
  const account = accounts.find((item) => item.id === props.accountId)
  const thread = useEmailThread({
    accountId: props.accountId,
    threadId: props.threadId,
    onRemoved: () => {
      window.location.hash = phoneHref({ name: 'email' })
    },
  })
  const contactPhotos = useEmailResource<EmailContactPhotos>({
    path: emailContactPhotosPath({ accountId: props.accountId }),
    schema: emailContactPhotosSchema,
    config: { revalidateOnFocus: false, shouldRetryOnError: false },
  })
  const contactPhotoEmails = useMemo(
    () => new Set(contactPhotos.data?.emails ?? []),
    [contactPhotos.data],
  )
  const [preview, setPreview] = useState<OpenedEmailAttachment | null>(null)
  const accountEmail = account ? account.email || account.label : undefined
  const partner = threadPartner({ messages: thread.messages, accountEmail })
  const actions = emailThreadActions(thread)
  const conversation = actions.find((action) => action.id === 'conversation')
  const menuActions = actions.filter(
    (action) => action.id !== 'conversation' && !HEADER_ACTIONS.has(action.id),
  )
  const hasThread = Boolean(thread.summary)

  return (
    <section
      aria-label='Email thread'
      className='flex h-dvh flex-col overflow-hidden'
      style={viewport.style}
    >
      <PhoneHeader
        title={thread.summary?.subject || 'Email'}
        {...(hasThread ? { subtitle: partner.name } : {})}
        backHref={phoneHref({ name: 'email' })}
        action={
          hasThread ? (
            <>
              {actions
                .filter((action) => HEADER_ACTIONS.has(action.id))
                .map((action) => (
                  <Button
                    variant='outline'
                    size='icon-lg'
                    className='size-11 touch-manipulation'
                    key={action.id}
                    aria-label={action.label}
                    disabled={action.busy}
                    onClick={action.onSelect}
                  >
                    {action.icon}
                  </Button>
                ))}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant='outline'
                    size='icon-lg'
                    className='size-11 touch-manipulation'
                    aria-label='More email actions'
                  >
                    <EllipsisIcon />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align='end' className='w-56'>
                  {menuActions.map((action) => (
                    <DropdownMenuItem
                      key={action.id}
                      disabled={action.busy}
                      onSelect={action.onSelect}
                      className={cn(
                        'min-h-11 touch-manipulation gap-2 py-2',
                        action.destructive && 'text-destructive',
                      )}
                    >
                      {action.icon}
                      {action.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : undefined
        }
      />

      <div className='relative flex min-h-0 flex-1 flex-col'>
        <EmailMessageStream
          accountId={props.accountId}
          threadId={props.threadId}
          messages={thread.messages}
          accountEmail={accountEmail}
          contactPhotoEmails={contactPhotoEmails}
          loading={thread.loading}
          error={thread.error}
          onOpenAttachment={setPreview}
          className='pb-20'
          wrap={(content, scrollRef) => (
            <PhonePullToRefresh
              scrollRef={scrollRef}
              onRefresh={() => thread.resource.mutate()}
              className='min-h-full'
            >
              {content}
            </PhonePullToRefresh>
          )}
        />

        {conversation ? (
          <Button
            size='icon-lg'
            className='absolute right-4 bottom-4 z-20 size-14 touch-manipulation shadow-xl'
            type='button'
            aria-label={conversation.label}
            disabled={conversation.busy}
            onClick={conversation.onSelect}
          >
            {conversation.icon}
          </Button>
        ) : null}
      </div>

      {thread.actionError ? (
        <div
          role='alert'
          className='mx-3 mb-2 flex shrink-0 items-start gap-2 rounded-xl border border-destructive/25 bg-destructive/10 px-3 py-2 text-xs text-pretty text-destructive'
        >
          <AlertCircle aria-hidden='true' className='mt-0.5 size-3.5 shrink-0' />
          <span className='min-w-0 flex-1'>{thread.actionError}</span>
          <button
            type='button'
            aria-label='Dismiss error'
            onClick={thread.clearActionError}
            className='-my-1 -mr-1 flex size-7 shrink-0 touch-manipulation items-center justify-center rounded-lg hover:bg-destructive/15'
          >
            <X className='size-3.5' />
          </button>
        </div>
      ) : null}

      <PhoneAttachmentViewer
        attachment={preview}
        onClose={() => setPreview(null)}
        load={loadOpenedAttachment({
          accountId: props.accountId,
          threadId: props.threadId,
          attachment: preview,
        })}
      />

      <div
        className={cn(
          'shrink-0 border-t bg-background pt-2 pr-[max(env(safe-area-inset-right,0px),0.75rem)] pl-[max(env(safe-area-inset-left,0px),0.75rem)]',
          viewport.keyboardOpen
            ? 'pb-2'
            : 'pb-[calc(env(safe-area-inset-bottom,0px)+0.5rem)]',
        )}
      >
        <EmailReplyComposer
          threadId={props.threadId}
          recipientName={partner.name}
          disabled={!hasThread}
          onReply={thread.reply}
        />
      </div>
    </section>
  )
}
