import { useRef } from 'react'
import { Loader2Icon, PenSquareIcon, SearchIcon, XIcon } from 'lucide-react'

import { PullToRefresh } from '../../../../components/PullToRefresh/PullToRefresh'
import { Button } from '../../../../components/ui/button'
import { Input } from '../../../../components/ui/input'
import { handleSearchNavigation } from '../../../../utils/searchNavigation/searchNavigation'
import type { EmailFolder, EmailThreadSummary } from '../../../../schemas/email.schema'
import { useEmailShell } from '../emailData/emailData'
import { EmailFolderPicker, EmailInboxList } from '../EmailInboxList/EmailInboxList'
import {
  EmailSearchFilters,
  EmailSearchResults,
} from '../EmailSearchResults/EmailSearchResults'
import type { EmailRowActions } from '../EmailThreadRow/EmailThreadRow'
import type { EmailInbox } from '../useEmailInbox/useEmailInbox'
import type { EmailSearch } from '../useEmailSearch/useEmailSearch'

/**
 * The desktop list pane: search with the shared filters and results while it
 * is open, otherwise folders and the folder's conversations with hover actions.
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
}) {
  const { search } = props
  const { touch } = useEmailShell()
  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const close = (): void => {
    search.clear()
    search.clearFilters()
    search.leaveAgent()
    search.forget()
    props.onSearchOpenChange(false)
    inputRef.current?.blur()
  }

  return (
    <div
      onKeyDown={handleSearchNavigation}
      className='flex h-full min-h-0 flex-col border-border bg-background @[720px]:border-r'
    >
      <div className='flex flex-col gap-2 border-b border-border p-3'>
        <div className='flex items-center gap-1.5'>
          <form
            role='search'
            className='relative min-w-0 flex-1'
            onSubmit={(event) => {
              event.preventDefault()
              search.runQuery(search.query)
            }}
          >
            {search.searching ? (
              <Loader2Icon
                aria-hidden='true'
                className='pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground motion-safe:animate-spin'
              />
            ) : (
              <SearchIcon
                aria-hidden='true'
                className='pointer-events-none absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground'
              />
            )}
            <Input
              ref={inputRef}
              data-search-input
              type='search'
              maxLength={200}
              value={search.query}
              onFocus={() => props.onSearchOpenChange(true)}
              onChange={(event) => {
                search.setQuery(event.target.value)
                props.onSearchOpenChange(true)
              }}
              onKeyDown={(event) => {
                if (event.key !== 'Escape') return
                event.preventDefault()
                close()
              }}
              placeholder='Search messages…'
              aria-label='Search mail'
              className='h-8 rounded-full pr-8 pl-8 text-xs [&::-webkit-search-cancel-button]:hidden'
            />
            {props.searchOpen ? (
              <button
                type='button'
                aria-label='Close search'
                title='Close search (Esc)'
                onClick={close}
                className='absolute top-1/2 right-2 flex size-5 -translate-y-1/2 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground'
              >
                <XIcon className='size-3.5' />
              </button>
            ) : null}
          </form>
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

        {props.searchOpen ? (
          <EmailSearchFilters search={search} />
        ) : (
          <EmailFolderPicker folder={props.folder} onChange={props.onFolderChange} />
        )}
      </div>

      <PullToRefresh
        scrollRef={scrollRef}
        enabled={touch && !props.searchOpen}
        onRefresh={props.inbox.refresh}
        label='Refreshing emails'
        className='min-h-0 flex-1 overflow-y-auto py-1.5'
      >
        {props.searchOpen ? (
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
          />
        )}
      </PullToRefresh>
    </div>
  )
}
