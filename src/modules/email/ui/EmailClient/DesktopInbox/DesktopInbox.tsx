import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { MessageCircleMoreIcon, Undo2Icon } from 'lucide-react'

import { PhoneHeaderActions } from '../../../../../components/PhoneLayout/PhoneHeaderSlot'
import { Button } from '../../../../../components/ui/button'
import { usePhoneLayout } from '@agent-center/utils/host/host/usePhoneLayout'
import { splitPinnedConversations } from '@agent-center/modules/conversations/lib/sidebarConversations/sidebarConversations'
import type {
  EmailAccount,
  EmailFolder,
  EmailThreadSummary,
} from '../../../../../schemas/email.schema'
import { EmailThreadList } from '../../EmailThreadList/EmailThreadList'
import { EmailThreadView } from '../../EmailThreadView/EmailThreadView'
import { useEmailListWidth } from './useEmailListWidth/useEmailListWidth'
import {
  PhoneEmailSearch,
  PhoneInboxActions,
} from './PhoneInboxActions/PhoneInboxActions'
import {
  SETTLE_VERB,
  useEmailInbox,
  type EmailInbox,
} from '../../useEmailInbox/useEmailInbox'
import { useEmailSearch } from '../../useEmailSearch/useEmailSearch'
import { useEmailThread } from '../../useEmailThread/useEmailThread'
import {
  DESKTOP_EMAIL_SEARCH_STORAGE,
  readStoredEmailSearch,
} from '../../utils/emailSearchState/emailSearchState'

const isEditableTarget = (target: EventTarget | null): boolean => {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return (
    tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable
  )
}

/**
 * Whether a dialog or popover is open over the client. Its keys belong to it:
 * Escape closes it, and must not also close the selected email.
 */
const overlayOpen = (): boolean =>
  document.querySelector(
    '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]',
  ) !== null

/** Runs a desktop shortcut unless the person is typing or a dialog owns the keys. */
function useShortcuts(handler: (event: KeyboardEvent) => void): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return
      if (isEditableTarget(event.target) || overlayOpen()) return
      handler(event)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handler])
}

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
          <span className='truncate'>
            {SETTLE_VERB[inbox.settled.action]}{' '}
            <span className='font-medium text-foreground'>{inbox.settled.title}</span>
          </span>
          <Button
            size='xs'
            variant='ghost'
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
          className='rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground'
        >
          {props.status}
        </span>
      ) : null}
      {inbox.actionError ? (
        <span role='alert' className='truncate text-xs text-destructive'>
          {inbox.actionError}
        </span>
      ) : null}
    </div>
  )
}

/** The reading pane for one thread, with the thread's own shortcuts. */
function ReadingPane(props: {
  account: EmailAccount
  threadId: string
  summary: EmailThreadSummary | null
  inbox: EmailInbox
  contactPhotoEmails: ReadonlySet<string>
  onRemoved: () => void
  onBack: () => void
  onStatus: (message: string) => void
}) {
  const [replyFocus, setReplyFocus] = useState(0)
  const thread = useEmailThread({
    accountId: props.account.id,
    threadId: props.threadId,
    summary: props.summary,
    inbox: props.inbox,
    onRemoved: props.onRemoved,
  })
  const reply = async (body: string, files?: File[]): Promise<void> => {
    await thread.reply(body, files)
    props.onStatus('Reply sent')
  }
  useShortcuts(
    useCallback(
      (event: KeyboardEvent) => {
        const actions: Record<string, () => unknown> = {
          e: thread.archive,
          '#': thread.trash,
          u: thread.toggleUnread,
          s: thread.toggleStar,
          r: () => setReplyFocus((count) => count + 1),
        }
        const action = actions[event.key]
        if (action) {
          event.preventDefault()
          void action()
        } else if (event.key === 'Escape') props.onBack()
      },
      [thread, props],
    ),
  )
  return (
    <EmailThreadView
      accountId={props.account.id}
      accountEmail={props.account.email || props.account.label}
      contactPhotoEmails={props.contactPhotoEmails}
      thread={{ ...thread, reply }}
      threadId={props.threadId}
      replyFocusTrigger={replyFocus}
      onBack={props.onBack}
    />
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
  /** The account switcher: left of the bar above the panes, or in the phone header. */
  accountBar: ReactNode
  status: string | null
  onStatus: (message: string) => void
}) {
  const accountId = props.account.id
  const [folder, setFolder] = useState<EmailFolder>('inbox')
  const [selectedId, setSelectedId] = useState<string | null>(
    props.initialThreadId ?? null,
  )
  // A thread opened from search or the agent may not be in the folder listed.
  const [opened, setOpened] = useState<EmailThreadSummary | null>(null)
  const inbox = useEmailInbox({ accountId, folder })
  const search = useEmailSearch({
    accountId,
    loadedThreads: inbox.threads,
    storage: DESKTOP_EMAIL_SEARCH_STORAGE,
  })
  const [searchOpen, setSearchOpen] = useState(() => {
    const stored = readStoredEmailSearch({ storage: DESKTOP_EMAIL_SEARCH_STORAGE })
    return stored.open && Boolean(stored.query || stored.filters.length || stored.agent)
  })

  useEffect(() => {
    if (props.initialThreadId || props.onThreadChange)
      setSelectedId(props.initialThreadId ?? null)
  }, [props.initialThreadId])

  const threads = useMemo(() => {
    const { pinned, rest } = splitPinnedConversations(
      inbox.threads,
      (thread) => thread.starred,
    )
    return [...pinned, ...rest]
  }, [inbox.threads])
  const summary = useMemo(
    () =>
      threads.find((thread) => thread.id === selectedId) ??
      (opened?.id === selectedId ? opened : null),
    [threads, selectedId, opened],
  )

  const selectThread = (threadId: string | null): void => {
    setSelectedId(threadId)
    props.onThreadChange?.(threadId)
  }
  const open = useCallback(
    (thread: EmailThreadSummary) => {
      setOpened(thread)
      selectThread(thread.id)
    },
    [props.onThreadChange],
  )

  const changeFolder = (next: EmailFolder): void => {
    setFolder(next)
    selectThread(null)
  }

  const phone = usePhoneLayout()
  /** On a phone the thread fills the screen, so settling it returns to the list. */
  const nextAfter = (id: string): string | null => {
    if (phone) return null
    const index = threads.findIndex((item) => item.id === id)
    if (index < 0) return null
    return (threads[index + 1] ?? threads[index - 1])?.id ?? null
  }

  const removeAndAdvance = (thread: EmailThreadSummary, action: 'archive' | 'trash') => {
    if (selectedId === thread.id) selectThread(nextAfter(thread.id))
    void (action === 'archive' ? inbox.archive(thread) : inbox.trash(thread))
  }

  useShortcuts(
    useCallback(
      (event: KeyboardEvent) => {
        if (event.key === 'c') {
          event.preventDefault()
          props.onCompose()
          return
        }
        const down = event.key === 'j' || event.key === 'ArrowDown'
        const up = event.key === 'k' || event.key === 'ArrowUp'
        if ((!down && !up) || !threads.length) return
        event.preventDefault()
        const index = threads.findIndex((item) => item.id === selectedId)
        const next = down
          ? threads[Math.min(index + 1, threads.length - 1)]
          : threads[Math.max(index - 1, 0)]
        if (next) open(next)
      },
      [threads, selectedId, open, props],
    ),
  )

  const { width: listWidth, handle: listResizeHandle } = useEmailListWidth()

  return (
    <>
      {phone ? (
        selectedId ? null : (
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
        <div
          className={
            selectedId
              ? 'hidden h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3 @[720px]:flex'
              : 'flex h-11 shrink-0 items-center justify-between gap-2 border-b border-border px-3'
          }
        >
          {props.accountBar}
        </div>
      )}
      {!phone && (inbox.settled || props.status || inbox.actionError) ? (
        // A toast at the top center of the window, clear of the account bar.
        <div className='pointer-events-none fixed inset-x-3 top-3 z-50 flex justify-center'>
          <div className='pointer-events-auto max-w-md min-w-0 rounded-lg border border-border bg-popover p-1 shadow-lg'>
            <DesktopEmailNotice inbox={inbox} status={props.status} />
          </div>
        </div>
      ) : null}
      {phone && !selectedId && (inbox.settled || props.status || inbox.actionError) ? (
        // Floats above the navigation bar, since the list scrolls under the header.
        <div className='fixed inset-x-3 bottom-[calc(var(--phone-bottom-inset,0px)+0.5rem)] z-20 flex justify-center'>
          <div className='rounded-lg border border-border bg-popover p-1 shadow-lg'>
            <DesktopEmailNotice inbox={inbox} status={props.status} />
          </div>
        </div>
      ) : null}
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
            search={search}
            searchOpen={searchOpen}
            onSearchOpenChange={setSearchOpen}
            selectedThreadId={selectedId}
            onOpen={open}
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
          )}
        </div>
      </div>
    </>
  )
}
