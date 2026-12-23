import { useRef } from 'react'
import { ListFilterIcon, PenSquareIcon, SearchIcon } from 'lucide-react'

import { Button } from '../../../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '../../../../../../components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '../../../../../../components/ui/dropdown-menu'
import type {
  EmailFolder,
  EmailThreadSummary,
} from '../../../../../../schemas/email.schema'
import { handleSearchNavigation } from '../../../../../../utils/navigation/searchNavigation/searchNavigation'
import { EMAIL_FOLDERS } from '../../../EmailInboxList/EmailInboxList'
import { EmailSearchBox, resetEmailSearch } from '../../../EmailSearchBox/EmailSearchBox'
import {
  EmailSearchFilters,
  EmailSearchResults,
} from '../../../EmailSearchResults/EmailSearchResults'
import type { EmailSearch } from '../../../useEmailSearch/useEmailSearch'

/** The phone inbox's top-right actions: search, folder filter and compose. */
export function PhoneInboxActions(props: {
  folder: EmailFolder
  onFolderChange: (folder: EmailFolder) => void
  onSearch: () => void
  onCompose: () => void
}) {
  return (
    <div className='flex shrink-0 items-center gap-0.5'>
      <Button
        size='icon-lg'
        variant='ghost'
        aria-label='Search mail'
        onClick={props.onSearch}
      >
        <SearchIcon className='size-5' />
      </Button>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            size='icon-lg'
            variant='ghost'
            aria-label='Filter emails'
            className='relative'
          >
            <ListFilterIcon className='size-5' />
            {props.folder !== 'inbox' ? (
              <span
                aria-hidden='true'
                className='absolute top-1.5 right-1.5 size-2 rounded-full bg-primary'
              />
            ) : null}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='end' className='w-48'>
          <DropdownMenuLabel>Show</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={props.folder}
            onValueChange={(value) => props.onFolderChange(value as EmailFolder)}
          >
            {EMAIL_FOLDERS.map(({ id, label, Icon }) => (
              <DropdownMenuRadioItem key={id} value={id} className='py-2.5'>
                <Icon aria-hidden='true' className='size-4 text-muted-foreground' />
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <Button
        size='icon-lg'
        variant='ghost'
        aria-label='Compose email'
        onClick={props.onCompose}
      >
        <PenSquareIcon className='size-5' />
      </Button>
    </div>
  )
}

/**
 * Search on a phone: a full-screen sheet with the shared search field, filters
 * and results. Opening a result shows the thread; going back returns here.
 */
export function PhoneEmailSearch(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  search: EmailSearch
  accountId: string
  contactPhotoEmails: ReadonlySet<string>
  onOpenThread: (thread: EmailThreadSummary) => void
}) {
  const { search } = props
  const inputRef = useRef<HTMLInputElement>(null)
  const close = (): void => {
    resetEmailSearch(search)
    props.onOpenChange(false)
  }
  return (
    <Dialog open={props.open} onOpenChange={(open) => (open ? undefined : close())}>
      <DialogContent
        showCloseButton={false}
        aria-describedby={undefined}
        onKeyDown={handleSearchNavigation}
        // Escape from a result returns to the field; only Escape in the field closes.
        onEscapeKeyDown={(event) => {
          if (document.activeElement === inputRef.current) return
          event.preventDefault()
          inputRef.current?.focus()
        }}
        className='flex h-dvh w-screen max-w-none flex-col gap-0 rounded-none bg-background p-0 pt-[env(safe-area-inset-top,0px)] ring-0 sm:max-w-none'
      >
        <DialogTitle className='sr-only'>Search mail</DialogTitle>
        <div className='flex flex-col gap-2 border-b border-border p-3'>
          <div className='flex items-center gap-2'>
            <EmailSearchBox
              search={search}
              inputRef={inputRef}
              open={false}
              onOpen={() => undefined}
              onClose={close}
              autoFocus
              className='[&_input]:h-10 [&_input]:text-base'
            />
            <Button variant='ghost' onClick={close}>
              Cancel
            </Button>
          </div>
          <EmailSearchFilters search={search} />
        </div>
        <div className='min-h-0 flex-1 overflow-y-auto px-3 py-2 pb-[env(safe-area-inset-bottom,0px)]'>
          <EmailSearchResults
            search={search}
            accountId={props.accountId}
            contactPhotoEmails={props.contactPhotoEmails}
            onOpen={props.onOpenThread}
          />
        </div>
      </DialogContent>
    </Dialog>
  )
}
