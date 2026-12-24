import { ExternalLinkIcon } from 'lucide-react'
import { Badge } from '../../../../../../components/ui/badge'
import type { PublishingCatalog } from '../../../ContentStudio/Publishing/publishingApi'

/** Matches the Discord adapter id in core/publishing/publishingAdapters/discord. */
export const DISCORD_DESTINATION = 'discord'

export type DiscordChannel = PublishingCatalog['accounts'][number]

/** A connected Discord webhook: its name, ownership and a link to its channel. */
export function DiscordChannelSummary(props: {
  channel: DiscordChannel
  /** Shown instead of "This project" when channels from several projects are listed. */
  projectName?: string
}) {
  const { channel } = props
  return (
    <div className='flex min-w-0 flex-wrap items-center gap-2'>
      <span className='font-medium'>{channel.displayName}</span>
      <Badge variant='outline'>
        {channel.projectId ? (props.projectName ?? 'This project') : 'Personal'}
      </Badge>
      {channel.profileUrl && (
        <a
          href={channel.profileUrl}
          target='_blank'
          rel='noreferrer'
          className='inline-flex items-center gap-1 text-xs text-muted-foreground underline hover:text-foreground'
        >
          Open channel
          <ExternalLinkIcon aria-hidden='true' className='size-3' />
        </a>
      )}
    </div>
  )
}
