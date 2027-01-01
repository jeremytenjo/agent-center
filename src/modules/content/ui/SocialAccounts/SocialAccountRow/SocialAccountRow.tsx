import { useState } from 'react'
import { ExternalLinkIcon, HashIcon, Trash2Icon, ZapIcon } from 'lucide-react'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import { Input } from '../../../../../components/ui/input'
import type { PublishingCatalog } from '../../ContentStudio/Publishing/publishingApi'
import { parseChannelList } from '../useSocialAccounts/useSocialAccounts'

/**
 * One connected account on a platform, with its profile link, optional target
 * channels (such as Reddit subreddits), and actions.
 */
export function SocialAccountRow(props: {
  account: PublishingCatalog['accounts'][number]
  platformLabel: string
  busy: boolean
  supportsChannels?: boolean
  channelPrefix?: string
  channelsPlaceholder?: string
  onSaveChannels?: (channels: string[]) => Promise<void>
  onRemove?: (accountId: string) => void
  onUpgrade?: () => void
  onCheck?: (accountId: string, projectId?: string) => void
  scopeLabel?: string
}) {
  const { account: item, busy } = props
  const handle = item.username ? '@' + item.username : item.displayName
  const showDisplayName = item.displayName && item.displayName !== handle
  const isBrowser = item.mode === 'browser'
  const prefix = props.channelPrefix ?? ''
  const channels = item.channels ?? []
  const [editingChannels, setEditingChannels] = useState(false)
  const [draft, setDraft] = useState('')

  const openEditor = () => {
    setDraft(channels.map((ch) => prefix + ch).join(', '))
    setEditingChannels(true)
  }

  return (
    <li className='flex flex-col gap-2 py-2 first:pt-0 last:pb-0'>
      <div className='flex flex-wrap items-center justify-between gap-2'>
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
          {props.supportsChannels && props.onSaveChannels && !editingChannels && (
            <Button
              type='button'
              variant='ghost'
              size='xs'
              disabled={busy}
              onClick={openEditor}
            >
              <HashIcon data-icon='inline-start' />
              Channels
            </Button>
          )}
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
      </div>
      {props.supportsChannels && !editingChannels && (
        <div className='flex flex-wrap items-center gap-1.5 text-xs'>
          {channels.length > 0 ? (
            channels.map((ch) => (
              <Badge key={ch} variant='secondary'>
                {prefix}
                {ch}
              </Badge>
            ))
          ) : (
            <span className='text-muted-foreground'>No channels configured yet.</span>
          )}
        </div>
      )}
      {editingChannels && props.onSaveChannels && (
        <form
          className='flex flex-wrap items-center gap-2'
          onSubmit={(event) => {
            event.preventDefault()
            void props.onSaveChannels?.(parseChannelList(draft)).then(() => {
              setEditingChannels(false)
            })
          }}
        >
          <Input
            aria-label={`${props.platformLabel} channels`}
            autoFocus
            value={draft}
            placeholder={props.channelsPlaceholder}
            disabled={busy}
            className='h-8 min-w-48 flex-1 text-xs'
            onChange={(event) => setDraft(event.target.value)}
          />
          <Button type='submit' size='xs' disabled={busy}>
            Save
          </Button>
          <Button
            type='button'
            size='xs'
            variant='ghost'
            disabled={busy}
            onClick={() => setEditingChannels(false)}
          >
            Cancel
          </Button>
        </form>
      )}
    </li>
  )
}
