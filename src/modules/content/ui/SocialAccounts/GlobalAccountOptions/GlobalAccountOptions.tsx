import { PlusIcon } from 'lucide-react'
import { Button } from '../../../../../components/ui/button'
import type { PublishingCatalog } from '../../ContentStudio/Publishing/publishingApi'

type Account = PublishingCatalog['accounts'][number]

/**
 * Global accounts from Agent Center settings that a project has not selected.
 * None is used until the project selects it here.
 */
export function GlobalAccountOptions(props: {
  accounts: Account[]
  platformLabel: string
  busy: boolean
  onSelect: (accountId: string) => void
}) {
  if (!props.accounts.length) return null
  return (
    <div className='flex flex-col gap-2 border-t pt-3'>
      <p className='text-xs text-muted-foreground'>Global accounts you can use here</p>
      <ul className='flex flex-col gap-2'>
        {props.accounts.map((item) => {
          const handle = item.username ? '@' + item.username : item.displayName
          return (
            <li
              key={item.id}
              className='flex flex-wrap items-center justify-between gap-2'
            >
              <span className='text-muted-foreground'>{handle}</span>
              <Button
                type='button'
                variant='outline'
                size='xs'
                disabled={props.busy}
                aria-label={`Use ${handle} on ${props.platformLabel} in this project`}
                onClick={() => props.onSelect(item.id)}
              >
                <PlusIcon data-icon='inline-start' />
                Use in this project
              </Button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
