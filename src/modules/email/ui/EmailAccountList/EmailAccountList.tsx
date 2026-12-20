import { ChevronRightIcon, MailIcon, PlusIcon, Trash2Icon } from 'lucide-react'

import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../../components/ui/card'
import { EmptyState } from '../../../../components/ui/Ui'
import type { EmailAccount } from '../../../../schemas/email.schema'

const initialOf = (account: EmailAccount): string =>
  (account.email || account.label || 'E').trim().charAt(0).toUpperCase()

/**
 * Connected email accounts view. Selecting an account opens its inbox.
 */
export function EmailAccountList(props: {
  accounts: EmailAccount[]
  canManage?: boolean
  onSelect: (accountId: string) => void
  onAdd: () => void
  onDisconnect: (account: EmailAccount) => void
  compact?: boolean
}) {
  const canManage = props.canManage !== false
  return (
    <div
      className={
        props.compact
          ? '@container mx-auto flex w-full max-w-3xl flex-col gap-5 p-4'
          : '@container mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 py-6 @[580px]:px-6 @[580px]:py-8'
      }
    >
      <div className='flex flex-wrap items-center justify-between gap-3'>
        <div className='flex flex-col gap-1'>
          <h2 className='text-2xl font-semibold tracking-tight'>Connected emails</h2>
          <p className='text-sm text-muted-foreground'>
            Select an account to open its inbox, archive, delete, and reply to threads.
          </p>
        </div>
        {canManage ? (
          <Button size='sm' onClick={props.onAdd}>
            <PlusIcon data-icon='inline-start' />
            Connect email
          </Button>
        ) : null}
      </div>

      {props.accounts.length === 0 ? (
        <EmptyState
          icon={<MailIcon className='size-6' />}
          title='No email accounts connected'
          body={
            canManage
              ? 'Connect Gmail via a local CLI (gws / gog) or Google OAuth to view and manage your inbox here.'
              : 'Connect Gmail in Agent Center on your Mac to view and manage your inbox here.'
          }
          action={
            canManage ? (
              <Button size='sm' onClick={props.onAdd}>
                <PlusIcon data-icon='inline-start' />
                Connect email
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className='grid grid-cols-1 gap-3 @[540px]:grid-cols-2'>
          {props.accounts.map((account) => (
            <Card
              key={account.id}
              role='button'
              tabIndex={0}
              className='group cursor-pointer transition-colors hover:border-foreground/30 hover:bg-accent/30 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none'
              onClick={() => props.onSelect(account.id)}
              onKeyDown={(event) => {
                if (
                  event.target === event.currentTarget &&
                  (event.key === 'Enter' || event.key === ' ')
                ) {
                  event.preventDefault()
                  props.onSelect(account.id)
                }
              }}
            >
              <CardHeader className='flex flex-row items-center justify-between gap-3'>
                <div className='flex min-w-0 items-center gap-3'>
                  <span
                    aria-hidden='true'
                    className='flex size-10 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary'
                  >
                    {initialOf(account)}
                  </span>
                  <div className='min-w-0'>
                    <CardTitle className='truncate text-base'>{account.label}</CardTitle>
                    <CardDescription className='flex items-center gap-1.5 truncate'>
                      {account.email && account.email !== account.label ? (
                        <span className='truncate'>{account.email}</span>
                      ) : null}
                      <Badge variant='secondary' className='text-[10px]'>
                        {account.mode === 'cli' ? (account.cli ?? 'CLI') : 'Google OAuth'}
                      </Badge>
                    </CardDescription>
                  </div>
                </div>
                <div className='flex shrink-0 items-center gap-1'>
                  {canManage ? (
                    <Button
                      size='icon-sm'
                      variant='ghost'
                      aria-label={`Disconnect ${account.label}`}
                      title='Disconnect account'
                      className='text-muted-foreground opacity-0 hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100'
                      onClick={(event) => {
                        event.stopPropagation()
                        props.onDisconnect(account)
                      }}
                    >
                      <Trash2Icon className='size-3.5' />
                    </Button>
                  ) : null}
                  <ChevronRightIcon
                    aria-hidden='true'
                    className='size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5'
                  />
                </div>
              </CardHeader>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
