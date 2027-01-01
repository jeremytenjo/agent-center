import { ExternalLinkIcon, Trash2Icon, ZapIcon } from 'lucide-react'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import type { PublishingCatalog } from '../../ContentStudio/Publishing/publishingApi'

/**
 * One connected account on a platform, with its profile link and actions.
 * Without `onRemove` the row is read-only.
 */
export function SocialAccountRow(props: {
  account: PublishingCatalog['accounts'][number]
  platformLabel: string
  busy: boolean
  onRemove?: (accountId: string) => void
  onUpgrade?: () => void
  onCheck?: (accountId: string, projectId?: string) => void
  scopeLabel?: string
}) {
  const { account: item, busy } = props
  const handle = item.username ? '@' + item.username : item.displayName
  const showDisplayName = item.displayName && item.displayName !== handle
  const isBrowser = item.mode === 'browser'
  return (
    <li className='flex flex-wrap items-center justify-between gap-2 py-2 first:pt-0 last:pb-0'>
      <div className='flex min-w-0 flex-wrap items-center gap-2'>
        <span className='font-medium'>{handle}</span>
        {showDisplayName && (
          <span className='text-muted-foreground'>{item.displayName}</span>
        )}
        <Badge variant='outline'>{isBrowser ? 'Computer use' : 'API'}</Badge>
        {props.scopeLabel && <Badge variant='secondary'>{props.scopeLabel}</Badge>}
        {item.profileUrl && (
          <a
            href={item.profileUrl}
            target='_blank'
            rel='noreferrer'
            className='inline-flex items-center gap-1 text-xs text-muted-foreground underline hover:text-foreground'
          >
            Profile
            <ExternalLinkIcon aria-hidden='true' className='size-3' />
          </a>
        )}
      </div>
      <div className='flex items-center gap-1'>
        {isBrowser && props.onUpgrade && (
          <Button
            type='button'
            variant='outline'
            size='xs'
            disabled={busy}
            onClick={props.onUpgrade}
          >
            <ZapIcon data-icon='inline-start' />
            Upgrade to API
          </Button>
        )}
        {!isBrowser && props.onCheck && (
          <Button
            type='button'
            variant='ghost'
            size='xs'
            disabled={busy}
            onClick={() => props.onCheck?.(item.id, item.projectId)}
          >
            Check
          </Button>
        )}
        {props.onRemove && (
          <Button
            type='button'
            variant='ghost'
            size='xs'
            disabled={busy}
            aria-label={`Remove ${handle} from ${props.platformLabel}`}
            onClick={() => props.onRemove?.(item.id)}
          >
            <Trash2Icon data-icon='inline-start' />
            Remove
          </Button>
        )}
      </div>
    </li>
  )
}
