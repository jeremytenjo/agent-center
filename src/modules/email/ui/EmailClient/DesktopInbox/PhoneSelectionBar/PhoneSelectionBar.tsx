import { useEffect, useState } from 'react'
import { ArchiveIcon, MailIcon, MailOpenIcon, Trash2Icon } from 'lucide-react'

import { PhoneHeaderActions } from '../../../../../../app/shells/PhoneLayout/PhoneHeaderSlot'
import { PHONE_FLOATING_BAR } from '../../../../../../app/shells/PhoneLayout/phoneInsets'
import { Button } from '../../../../../../components/ui/button'
import { cn } from 'cn'
import type { EmailThreadSummary } from '../../../../../../schemas/email.schema'
import type { EmailInbox } from '../../../useEmailInbox/useEmailInbox'

/**
 * The phone list's selection mode: the selected thread ids, or null outside
 * it. Opening a thread ends it, and it never starts off a phone.
 */
export function usePhoneMultiSelect(props: { phone: boolean; threadOpen: boolean }): {
  selected: ReadonlySet<string> | null
  onChange: (ids: ReadonlySet<string> | null) => void
} {
  const [selected, setSelected] = useState<ReadonlySet<string> | null>(null)
  useEffect(() => {
    if (props.threadOpen) setSelected(null)
  }, [props.threadOpen])
  return {
    selected: props.phone && !props.threadOpen ? selected : null,
    onChange: setSelected,
  }
}

const conversations = (count: number): string =>
  count === 1 ? '1 conversation' : `${count} conversations`

/**
 * The phone's selection mode actions, floating above the navigation bar: how
 * many threads are selected, and mark read or unread, archive and delete for
 * all of them at once, with Done in the header. Each action ends selection mode.
 */
export function PhoneSelectionBar(props: {
  inbox: EmailInbox
  selected: ReadonlySet<string>
  onDone: () => void
  onStatus: (message: string) => void
}) {
  const { inbox } = props
  const [busy, setBusy] = useState(false)
  const threads = inbox.threads.filter((thread) => props.selected.has(thread.id))
  const count = threads.length
  const anyUnread = threads.some((thread) => thread.unread)
  const run = async (
    action: (threads: EmailThreadSummary[]) => Promise<boolean>,
    status: string,
  ): Promise<void> => {
    setBusy(true)
    try {
      if (!(await action(threads))) return
      props.onDone()
      props.onStatus(status)
    } finally {
      setBusy(false)
    }
  }
  const disabled = busy || count === 0

  return (
    <>
      <PhoneHeaderActions>
        <Button variant='ghost' onClick={props.onDone}>
          Done
        </Button>
      </PhoneHeaderActions>
      <div
        role='toolbar'
        aria-label='Selected emails'
        className={cn(
          'fixed inset-x-3 bottom-[calc(var(--phone-bottom-inset,0px)+0.5rem)] z-20 flex items-center gap-1 rounded-xl border border-border p-1.5 shadow-lg',
          PHONE_FLOATING_BAR,
        )}
      >
        <span role='status' className='min-w-0 flex-1 truncate px-2 text-sm font-medium'>
          {count === 0 ? 'Select emails' : `${count} selected`}
        </span>
        <Button
          size='icon-lg'
          variant='ghost'
          disabled={disabled}
          aria-label={anyUnread ? 'Mark as read' : 'Mark as unread'}
          onClick={() =>
            void run(
              (items) => inbox.markManyUnread(items, !anyUnread),
              `Marked ${conversations(count)} as ${anyUnread ? 'read' : 'unread'}`,
            )
          }
        >
          {anyUnread ? (
            <MailOpenIcon className='size-5' />
          ) : (
            <MailIcon className='size-5' />
          )}
        </Button>
        <Button
          size='icon-lg'
          variant='ghost'
          disabled={disabled}
          aria-label='Archive selected'
          onClick={() =>
            void run(
              (items) => inbox.settleMany(items, 'archive'),
              `Archived ${conversations(count)}`,
            )
          }
        >
          <ArchiveIcon className='size-5' />
        </Button>
        <Button
          size='icon-lg'
          variant='ghost'
          disabled={disabled}
          aria-label='Delete selected'
          className='text-destructive hover:text-destructive'
          onClick={() =>
            void run(
              (items) => inbox.settleMany(items, 'trash'),
              `Moved ${conversations(count)} to Trash`,
            )
          }
        >
          <Trash2Icon className='size-5' />
        </Button>
      </div>
    </>
  )
}
