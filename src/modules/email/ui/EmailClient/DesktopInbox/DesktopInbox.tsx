import { useState, type CSSProperties, type ReactNode } from 'react'
import { MessageCircleMoreIcon, Undo2Icon } from 'lucide-react'

import { PhoneHeaderActions } from '../../../../../app/shells/PhoneLayout/PhoneHeaderSlot'
import { Button } from '../../../../../components/ui/button'
import { usePhoneLayout } from '../../../../../utils/host/host/usePhoneLayout'
import type {
  EmailAccount,
  EmailThreadSummary,
} from '../../../../../schemas/email.schema'
import { EmailThreadList } from '../../EmailThreadList/EmailThreadList'
import { useEmailListWidth } from './useEmailListWidth/useEmailListWidth'
import {
  PhoneEmailSearch,
  PhoneInboxActions,
} from './PhoneInboxActions/PhoneInboxActions'
import { SETTLE_VERB, type EmailInbox } from '../../useEmailInbox/useEmailInbox'
import { useEmailSearch } from '../../useEmailSearch/useEmailSearch'
import { ReadingPane } from './ReadingPane/ReadingPane'
import {
  PhoneSelectionBar,
  usePhoneMultiSelect,
} from './PhoneSelectionBar/PhoneSelectionBar'
import { cn } from 'cn'
import { useInboxSelection } from './useInboxSelection/useInboxSelection'
import {
  DESKTOP_EMAIL_SEARCH_STORAGE,
  readStoredEmailSearch,
} from '../../utils/emailSearchState/emailSearchState'

/** The settled-thread notice with Undo, and short confirmations like "Reply sent". */
export function DesktopEmailNotice(props: { inbox: EmailInbox; status: string | null }) {
  const { inbox } = props
  return (
    <div className='flex min-w-0 items-center gap-2'>
      {inbox.settled ? (
        <span
          role='status'
          className='flex min-w-0 items-center gap-1.5 rounded-md bg-muted py-0.5 pr-0.5 pl-2 text-xs text-muted-foreground'
        >
          <span className='min-w-0 truncate'>
            {SETTLE_VERB[inbox.settled.action]}{' '}
            <span className='font-medium text-foreground'>{inbox.settled.title}</span>
          </span>
          <Button
            size='xs'
            variant='ghost'
            className='shrink-0'
            disabled={inbox.undoing}
            onClick={() => void inbox.undo()}
          >
            <Undo2Icon data-icon='inline-start' />
            Undo
          </Button>
        </span>
      ) : props.status ? (
        <span
          role='status'
          className='min-w-0 truncate rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground'
        >
          {props.status}
        </span>
      ) : null}
      {inbox.actionError ? (
        <span role='alert' className='min-w-0 truncate text-xs text-destructive'>
          {inbox.actionError}
        </span>
      ) : null}
    </div>
  )
}

/**
 * The settled notice or confirmation: a toast at the top center on desktop, or
 * above the phone's navigation bar while the list shows.
 */
function InboxNotice(props: {
  inbox: EmailInbox
  status: string | null
  phone: boolean
  threadOpen: boolean
}) {
  const visible = Boolean(props.inbox.settled || props.status || props.inbox.actionError)
  return (
    <>
      {!props.phone && visible ? (
        // A toast at the top center of the window, clear of the account bar.
        <div className='pointer-events-none fixed inset-x-3 top-3 z-50 flex justify-center'>
          <div className='pointer-events-auto max-w-md min-w-0 rounded-lg border border-border bg-popover p-1 shadow-lg'>
            <DesktopEmailNotice inbox={props.inbox} status={props.status} />
          </div>
        </div>
      ) : null}
      {props.phone && !props.threadOpen && visible ? (
        // Floats above the navigation bar, since the list scrolls under the header.
        <div className='fixed inset-x-3 bottom-[calc(var(--phone-bottom-inset,0px)+0.5rem)] z-20 flex justify-center'>
          <div className='max-w-full min-w-0 rounded-lg border border-border bg-popover p-1 shadow-lg'>
            <DesktopEmailNotice inbox={props.inbox} status={props.status} />
          </div>
        </div>
      ) : null}
    </>
  )
}

/** The bar above the panes holding the account switcher; narrow screens hide it under a thread. */
function DesktopAccountBar(props: { threadOpen: boolean; children: ReactNode }) {
  return (
    <div
      className={cn(
        'h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3',
        props.threadOpen ? 'hidden @[720px]:flex' : 'flex',
      )}
    >
      {props.children}
    </div>
  )
}

/** The reading pane before a thread is chosen, with the desktop shortcuts. */
function NoThreadSelected() {
  return (
    <div className='flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-muted-foreground'>
      <MessageCircleMoreIcon className='size-8 opacity-40' />
      <p className='text-sm font-medium text-foreground'>Select a conversation</p>
      <p className='text-xs'>
        Shortcuts: <kbd className='rounded border px-1'>j</kbd>/
        <kbd className='rounded border px-1'>k</kbd> navigate ·{' '}
        <kbd className='rounded border px-1'>e</kbd> archive ·{' '}
        <kbd className='rounded border px-1'>#</kbd> delete ·{' '}
        <kbd className='rounded border px-1'>r</kbd> reply ·{' '}
        <kbd className='rounded border px-1'>c</kbd> compose
      </p>
    </div>
  )
}

/**
 * One account's mail on desktop: the list pane (folders or search) and the
 * reading pane, split when wide and stacked when narrow.
 */
export function DesktopInbox(props: {
  account: EmailAccount
  contactPhotoEmails: ReadonlySet<string>
  initialThreadId?: string
  onThreadChange?: (threadId: string | null) => void
  onCompose: () => void
  /** Opens a Gmail draft from the Drafts folder in the composer. */
  onOpenDraft: (threadId: string) => void
  /** The account switcher: left of the bar above the panes, or in the phone header. */
  accountBar: ReactNode
  status: string | null
  onStatus: (message: string) => void
}) {
  const accountId = props.account.id
  const phone = usePhoneLayout()
  const {
    folder,
    changeFolder,
    inbox,
    selectedId,
    summary,
    selectThread,
    open,
    nextAfter,
    removeAndAdvance,
  } = useInboxSelection({
    accountId,
    initialThreadId: props.initialThreadId,
    onThreadChange: props.onThreadChange,
    onCompose: props.onCompose,
    phone,
  })
  const search = useEmailSearch({
    accountId,
    loadedThreads: inbox.threads,
    storage: DESKTOP_EMAIL_SEARCH_STORAGE,
  })
  const [searchOpen, setSearchOpen] = useState(() => {
    const stored = readStoredEmailSearch({ storage: DESKTOP_EMAIL_SEARCH_STORAGE })
    return stored.open && Boolean(stored.query || stored.filters.length || stored.agent)
  })

  // A draft on its own opens in the composer; a reply draft opens its thread.
  const openFromList = (thread: EmailThreadSummary) =>
    folder === 'drafts' && thread.messageCount === 1 && thread.labelIds.includes('DRAFT')
      ? props.onOpenDraft(thread.id)
      : open(thread)
  const { width: listWidth, handle: listResizeHandle } = useEmailListWidth()
  const multi = usePhoneMultiSelect({ phone, threadOpen: Boolean(selectedId) })

  return (
    <>
      {phone ? (
        selectedId || multi.selected ? null : (
          <PhoneHeaderActions>
            <PhoneInboxActions
              folder={folder}
              onFolderChange={changeFolder}
              onSearch={() => setSearchOpen(true)}
              onCompose={props.onCompose}
            />
            {props.accountBar}
          </PhoneHeaderActions>
        )
      ) : (
        <DesktopAccountBar threadOpen={Boolean(selectedId)}>
          {props.accountBar}
        </DesktopAccountBar>
      )}
      {multi.selected ? (
        <PhoneSelectionBar
          inbox={inbox}
          selected={multi.selected}
          onDone={() => multi.onChange(null)}
          onStatus={props.onStatus}
        />
      ) : (
        <InboxNotice
          inbox={inbox}
          status={props.status}
          phone={phone}
          threadOpen={Boolean(selectedId)}
        />
      )}
      {phone ? (
        <PhoneEmailSearch
          open={searchOpen && !selectedId}
          onOpenChange={setSearchOpen}
          search={search}
          accountId={accountId}
          contactPhotoEmails={props.contactPhotoEmails}
          onOpenThread={open}
        />
      ) : null}
      <div className='flex min-h-0 flex-1 overflow-hidden'>
        <div
          style={{ '--email-list-width': `${listWidth}px` } as CSSProperties}
          className={
            selectedId
              ? 'relative hidden min-h-0 w-full shrink-0 @[720px]:block @[720px]:w-(--email-list-width) @[720px]:max-w-[60%]'
              : 'relative block min-h-0 w-full shrink-0 @[720px]:w-(--email-list-width) @[720px]:max-w-[60%]'
          }
        >
          {listResizeHandle}
          <EmailThreadList
            accountId={accountId}
            contactPhotoEmails={props.contactPhotoEmails}
            inbox={inbox}
            folder={folder}
            onFolderChange={changeFolder}
            multiSelect={phone ? multi : undefined}
            search={search}
            searchOpen={searchOpen}
            onSearchOpenChange={setSearchOpen}
            selectedThreadId={selectedId}
            onOpen={openFromList}
            onCompose={props.onCompose}
            actions={{
              onArchive: (thread) => removeAndAdvance(thread, 'archive'),
              onTrash: (thread) => removeAndAdvance(thread, 'trash'),
              onToggleUnread: (thread) => void inbox.toggleUnread(thread),
              onToggleStar: (thread) => void inbox.toggleStar(thread),
            }}
          />
        </div>

        <div
          className={
            selectedId
              ? 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'
              : 'hidden min-h-0 min-w-0 flex-1 flex-col overflow-hidden @[720px]:flex'
          }
        >
          {selectedId ? (
            <ReadingPane
              key={selectedId}
              account={props.account}
              threadId={selectedId}
              summary={summary}
              inbox={inbox}
              contactPhotoEmails={props.contactPhotoEmails}
              onRemoved={() => selectThread(nextAfter(selectedId))}
              onBack={() => selectThread(null)}
              onStatus={props.onStatus}
            />
          ) : (
            <NoThreadSelected />
          )}
        </div>
      </div>
    </>
  )
}
