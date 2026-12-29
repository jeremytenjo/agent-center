import { useEffect, useRef, useState } from 'react'
import { PenSquareIcon } from 'lucide-react'

import { PullToRefresh } from '../../../../components/ui/PullToRefresh/PullToRefresh'
import { Button } from '../../../../components/ui/button'
import { usePhoneLayout } from '../../../../utils/host/host/usePhoneLayout'
import { handleSearchNavigation } from '../../../../utils/navigation/searchNavigation/searchNavigation'
import type { EmailFolder, EmailThreadSummary } from '../../../../schemas/email.schema'
import { useEmailShell } from '../emailData/emailData'
import { EmailFolderPicker, EmailInboxList } from '../EmailInboxList/EmailInboxList'
import { EmailSearchBox, resetEmailSearch } from '../EmailSearchBox/EmailSearchBox'
import {
  EmailSearchFilters,
  EmailSearchResults,
} from '../EmailSearchResults/EmailSearchResults'
import type { EmailRowActions } from '../EmailThreadRow/EmailThreadRow'
import type { EmailInbox } from '../useEmailInbox/useEmailInbox'
import type { EmailSearch } from '../useEmailSearch/useEmailSearch'
import { useTwoFingerSelect } from './useTwoFingerSelect/useTwoFingerSelect'

/** The phone's multi-select: null outside selection mode. */
export type EmailMultiSelect = {
  selected: ReadonlySet<string> | null
  onChange: (ids: ReadonlySet<string> | null) => void
}

/**
 * The desktop list pane: search with the shared filters and results while it
 * is open, otherwise folders and the folder's conversations with hover actions.
 * On a phone the toolbar above holds search, folders and compose, so the pane
 * is only the folder's conversations.
 */
export function EmailThreadList(props: {
  accountId: string
  contactPhotoEmails?: ReadonlySet<string>
  inbox: EmailInbox
  folder: EmailFolder
  onFolderChange: (folder: EmailFolder) => void
  search: EmailSearch
  searchOpen: boolean
  onSearchOpenChange: (open: boolean) => void
  selectedThreadId: string | null
  onOpen: (thread: EmailThreadSummary) => void
  onCompose: () => void
  actions: EmailRowActions
  /** Two-finger drag and tap selection; the phone passes it, desktop does not. */
  multiSelect?: EmailMultiSelect
}) {
  const { search } = props
  const { touch } = useEmailShell()
  const phone = usePhoneLayout()
  const searching = props.searchOpen && !phone
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const [scrollElement, setScrollElement] = useState<HTMLDivElement | null>(null)
  useEffect(() => {
    if (scrollRef.current !== scrollElement) setScrollElement(scrollRef.current)
  })
  const { multiSelect } = props
  useTwoFingerSelect({
    element: scrollElement,
    enabled: Boolean(multiSelect) && !searching,
    selected: multiSelect?.selected ?? null,
    onChange: (ids) => multiSelect?.onChange(ids),
  })
  const selectedIds = multiSelect?.selected
  const close = (): void => {
    resetEmailSearch(search)
    props.onSearchOpenChange(false)
    inputRef.current?.blur()
  }

  return (
    <div
      onKeyDown={handleSearchNavigation}
      className='flex h-full min-h-0 flex-col border-border bg-background @[720px]:border-r'
    >
      {phone ? null : (
        <div className='flex flex-col gap-2 border-b border-border p-3'>
          <div className='flex items-center gap-1.5'>
            <EmailSearchBox
              search={search}
              inputRef={inputRef}
              open={props.searchOpen}
              onOpen={() => props.onSearchOpenChange(true)}
              onClose={close}
            />
            <Button
              size='icon-sm'
              variant='ghost'
              onClick={props.onCompose}
              aria-label='Compose email'
              title='New message (c)'
            >
              <PenSquareIcon className='size-4' />
            </Button>
          </div>

          {searching ? (
            <EmailSearchFilters search={search} />
          ) : (
            <EmailFolderPicker folder={props.folder} onChange={props.onFolderChange} />
          )}
        </div>
      )}

      <PullToRefresh
        scrollRef={scrollRef}
        enabled={touch && !searching}
        // On a phone the list fills the screen until a thread opens.
        phoneScrollUnder={phone && !props.selectedThreadId}
        onRefresh={props.inbox.refresh}
        label='Refreshing emails'
        className='min-h-0 flex-1 overflow-x-hidden overflow-y-auto py-1.5'
      >
        {searching ? (
          <div className='px-3 py-1.5'>
            <EmailSearchResults
              search={search}
              accountId={props.accountId}
              contactPhotoEmails={props.contactPhotoEmails}
              selectedThreadId={props.selectedThreadId}
              onOpen={props.onOpen}
              onQueryChosen={() => {
                if (document.activeElement?.matches(':focus-visible'))
                  inputRef.current?.focus()
              }}
            />
          </div>
        ) : (
          <EmailInboxList
            inbox={props.inbox}
            accountId={props.accountId}
            folder={props.folder}
            contactPhotoEmails={props.contactPhotoEmails}
            selectedThreadId={props.selectedThreadId}
            onOpen={props.onOpen}
            actions={props.actions}
            scrollRef={scrollRef}
            selection={
              selectedIds && multiSelect
                ? {
                    ids: selectedIds,
                    onToggle: (thread) => {
                      const next = new Set(selectedIds)
                      if (!next.delete(thread.id)) next.add(thread.id)
                      multiSelect.onChange(next)
                    },
                  }
                : null
            }
          />
        )}
      </PullToRefresh>
    </div>
  )
}
