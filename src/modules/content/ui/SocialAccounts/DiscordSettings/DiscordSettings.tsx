import { useState } from 'react'
import useSWR from 'swr'
import { Settings2Icon } from 'lucide-react'
import { Badge } from '../../../../../components/ui/badge'
import { Button } from '../../../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '../../../../../components/ui/card'
import {
  publishingApi,
  type PublishingCatalog,
} from '../../ContentStudio/Publishing/publishingApi'
import { DiscordSettingsDialog } from './DiscordSettingsDialog/DiscordSettingsDialog'
import { ConnectedCheck } from '../ConnectedCheck/ConnectedCheck'
import {
  DISCORD_DESTINATION,
  DiscordChannelSummary,
} from './DiscordChannelSummary/DiscordChannelSummary'

/**
 * The Discord channels projects post to. Each project connects its own
 * server's channel through a webhook in the settings dialog. Inside a project
 * the card shows that project's channels; in app settings it shows every
 * project's channels and the dialog asks which project to connect.
 */
export function DiscordSettings(props: { projectId?: string }) {
  const { projectId } = props
  const catalog = useSWR<PublishingCatalog>(
    ['publishing-accounts', projectId ?? 'all'],
    () =>
      publishingApi({
        body: projectId
          ? { operation: 'catalog', projectId }
          : { operation: 'catalog', all: true },
      }),
  )
  const [open, setOpen] = useState(false)
  const projects = catalog.data?.projects ?? []
  const projectName = (id?: string) =>
    projectId || !id
      ? undefined
      : (projects.find((item) => item.projectId === id)?.name ?? id)
  // Personal accounts are listed by every project, so one account can repeat.
  const channels = [
    ...new Map((catalog.data?.accounts ?? []).map((item) => [item.id, item])).values(),
  ].filter(
    (item) =>
      item.destination === DISCORD_DESTINATION &&
      item.connected &&
      (!projectId || !item.projectId || item.projectId === projectId),
  )

  return (
    <Card size='sm'>
      <CardHeader>
        <div className='flex flex-wrap items-center justify-between gap-2'>
          <CardTitle className='flex items-center gap-2'>
            Discord
            <Badge variant='secondary'>API</Badge>
            {channels.length > 0 && <ConnectedCheck />}
          </CardTitle>
          <Button
            type='button'
            variant='outline'
            size='xs'
            disabled={!catalog.data}
            onClick={() => setOpen(true)}
          >
            <Settings2Icon data-icon='inline-start' />
            Settings
          </Button>
        </div>
        <CardDescription className='text-pretty'>
          Post to a channel in each project’s Discord server through a channel webhook.
        </CardDescription>
      </CardHeader>
      <CardContent className='text-sm'>
        {channels.length ? (
          <ul className='flex flex-col gap-2'>
            {channels.map((channel) => (
              <li key={channel.id}>
                <DiscordChannelSummary
                  channel={channel}
                  projectName={projectName(channel.projectId)}
                />
              </li>
            ))}
          </ul>
        ) : (
          <p className='text-muted-foreground'>
            {catalog.data ? 'No channel connected.' : 'Loading…'}
          </p>
        )}
      </CardContent>
      <DiscordSettingsDialog
        open={open}
        onOpenChange={setOpen}
        projectId={projectId}
        projects={projectId ? [] : projects}
        defaultProjectId={catalog.data?.currentProjectId}
        projectName={projectName}
        channels={channels}
        refresh={() => catalog.mutate()}
      />
    </Card>
  )
}
