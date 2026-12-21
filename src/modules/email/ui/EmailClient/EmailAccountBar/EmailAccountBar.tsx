import { ArrowLeftIcon, ChevronDownIcon, MailIcon, PlusIcon } from 'lucide-react'

import { Button } from '../../../../../components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../../../components/ui/dropdown-menu'
import type { EmailAccount } from '../../../../../schemas/email.schema'
import { EmailContactAvatar } from '../../EmailContactAvatar/EmailContactAvatar'

type AccountBarProps = {
  accounts: readonly EmailAccount[]
  activeAccount: EmailAccount
  canManage: boolean
  onSelect: (accountId: string | null) => void
  onConnect: () => void
}

/** Desktop: back to all accounts, and a menu to switch or connect accounts. */
export function DesktopEmailAccountBar(props: AccountBarProps) {
  return (
    <div className='flex min-w-0 items-center gap-1.5'>
      <Button
        size='sm'
        variant='ghost'
        onClick={() => props.onSelect(null)}
        aria-label='All email accounts'
      >
        <ArrowLeftIcon data-icon='inline-start' />
        Accounts
      </Button>
      <span aria-hidden='true' className='h-4 w-px bg-border' />
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size='sm' variant='ghost' className='max-w-xs gap-1.5 font-medium'>
            <MailIcon className='size-3.5 shrink-0 text-muted-foreground' />
            <span className='truncate'>{props.activeAccount.label}</span>
            <ChevronDownIcon className='size-3.5 shrink-0 text-muted-foreground' />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align='start' className='w-64'>
          {props.accounts.map((account) => (
            <DropdownMenuItem
              key={account.id}
              onSelect={() => props.onSelect(account.id)}
            >
              <span className='truncate'>{account.label}</span>
            </DropdownMenuItem>
          ))}
          {props.canManage ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={props.onConnect}>
                <PlusIcon className='mr-1.5 size-3.5' />
                Connect another email
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

const accountEmail = (account: EmailAccount): string => account.email || account.label

/** Phone: the account's picture, opening the accounts to switch to and Add account. */
export function PhoneEmailAccountMenu(
  props: AccountBarProps & { contactPhotoEmails: ReadonlySet<string> },
) {
  const active = props.activeAccount
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          size='icon-lg'
          variant='ghost'
          className='rounded-full'
          aria-label={`Email account: ${active.label}`}
        >
          <EmailContactAvatar
            accountId={active.id}
            name={active.label}
            email={accountEmail(active)}
            hasPhoto={props.contactPhotoEmails.has(accountEmail(active).toLowerCase())}
            size='sm'
          />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align='end' className='w-72'>
        <DropdownMenuLabel>Accounts</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={active.id} onValueChange={props.onSelect}>
          {props.accounts.map((account) => (
            <DropdownMenuRadioItem key={account.id} value={account.id} className='py-2'>
              <span className='flex min-w-0 flex-col'>
                <span className='truncate font-medium'>{account.label}</span>
                {account.email && account.email !== account.label ? (
                  <span className='truncate text-xs text-muted-foreground'>
                    {account.email}
                  </span>
                ) : null}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        {props.canManage ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem className='py-2' onSelect={props.onConnect}>
              <PlusIcon className='size-4' />
              Add account
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
