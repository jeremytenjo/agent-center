import { useState } from 'react'
import { Trash2Icon } from 'lucide-react'
import { Button } from '../../../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '../../../../../../components/ui/dialog'
import {
  Field,
  FieldDescription,
  FieldLabel,
} from '../../../../../../components/ui/field'
import { Input } from '../../../../../../components/ui/input'
import { desktopBridge } from '../../../../../../utils/host/host/host'
import { StudioError, StudioSelect } from '../../../ContentStudio/StudioControls'
import { confirmPublishing } from '../../../ContentStudio/Publishing/publishingApi'
import {
  DISCORD_DESTINATION,
  DiscordChannelSummary,
  type DiscordChannel,
} from '../DiscordChannelSummary/DiscordChannelSummary'

const WEBHOOK_URL =
  /^https:\/\/(?:(?:ptb|canary)\.)?discord(?:app)?\.com\/api\/(?:v\d+\/)?webhooks\/\d+\/\S+$/

/**
 * Connects this project's Discord channel with a channel webhook URL, which
 * the server keeps in macOS Keychain, and removes connected channels.
 */
export function DiscordSettingsDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** The project to connect; when missing, the person picks one of `projects`. */
  projectId?: string
  projects: { projectId: string; name: string }[]
  defaultProjectId?: string
  projectName: (projectId?: string) => string | undefined
  channels: DiscordChannel[]
  refresh: () => Promise<unknown>
}) {
  const [webhookUrl, setWebhookUrl] = useState('')
  const [chosenProject, setChosenProject] = useState<string>()
  const targetProject =
    props.projectId ??
    chosenProject ??
    (props.projects.some((item) => item.projectId === props.defaultProjectId)
      ? props.defaultProjectId
      : props.projects[0]?.projectId)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<unknown>()
  const native = Boolean(desktopBridge()?.confirmPublishing)
  const trimmed = webhookUrl.trim()
  const valid = WEBHOOK_URL.test(trimmed)

  async function run(request: Parameters<typeof confirmPublishing>[0]['request']) {
    setBusy(true)
    setFailure(undefined)
    try {
      const { result } = await confirmPublishing({ request })
      if (!result.cancelled) {
        setWebhookUrl('')
        await props.refresh()
      }
    } catch (error) {
      setFailure(error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      open={props.open}
      onOpenChange={(open) => {
        if (!open) {
          setWebhookUrl('')
          setFailure(undefined)
        }
        props.onOpenChange(open)
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Discord settings</DialogTitle>
          <DialogDescription className='text-pretty'>
            Posts go to the channel the webhook belongs to, as the webhook’s name and
            avatar. Mentions never ping anyone.
          </DialogDescription>
        </DialogHeader>
        <DiscordChannelList
          channels={props.channels}
          disabled={busy || !native}
          projectName={props.projectName}
          onRemove={(channel) =>
            void run({
              operation: 'disconnect',
              projectId: channel.projectId ?? props.projectId,
              accountId: channel.id,
            })
          }
        />
        <form
          className='flex flex-col gap-3'
          onSubmit={(event) => {
            event.preventDefault()
            if (!valid || busy || !native) return
            void run({
              operation: 'connect-key',
              projectId: targetProject,
              destination: DISCORD_DESTINATION,
              secret: trimmed,
              ownership: 'project',
            })
          }}
        >
          {!props.projectId && (
            <StudioSelect
              label='Project'
              value={targetProject ?? ''}
              options={props.projects.map((item) => ({
                value: item.projectId,
                label: item.name,
              }))}
              disabled={busy}
              onChange={setChosenProject}
            />
          )}
          <Field>
            <FieldLabel htmlFor='discord-webhook-url'>Channel webhook URL</FieldLabel>
            <Input
              id='discord-webhook-url'
              type='password'
              autoComplete='off'
              spellCheck={false}
              value={webhookUrl}
              placeholder='https://discord.com/api/webhooks/…'
              disabled={busy}
              aria-invalid={Boolean(trimmed) && !valid}
              onChange={(event) => setWebhookUrl(event.target.value)}
            />
            <FieldDescription className='text-pretty'>
              In Discord, open Server Settings › Integrations › Webhooks, create a
              webhook, pick the channel to post to, then copy its URL. You need the Manage
              Webhooks permission.
            </FieldDescription>
          </Field>
          <StudioError error={failure} />
          {!native && (
            <p className='text-xs text-muted-foreground'>
              Connect Discord from the Agent Center desktop app.
            </p>
          )}
          <Button
            type='submit'
            size='sm'
            className='self-start'
            disabled={busy || !native || !valid || !targetProject}
          >
            {busy ? 'Connecting…' : 'Connect channel'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/** The connected channels, each with a remove action. */
function DiscordChannelList(props: {
  channels: DiscordChannel[]
  disabled: boolean
  projectName: (projectId?: string) => string | undefined
  onRemove: (channel: DiscordChannel) => void
}) {
  if (!props.channels.length) return null
  return (
    <ul className='flex flex-col divide-y text-sm'>
      {props.channels.map((channel) => (
        <li
          key={channel.id}
          className='flex items-center justify-between gap-2 py-2 first:pt-0 last:pb-0'
        >
          <DiscordChannelSummary
            channel={channel}
            projectName={props.projectName(channel.projectId)}
          />
          <Button
            type='button'
            variant='ghost'
            size='xs'
            disabled={props.disabled}
            aria-label={`Remove ${channel.displayName} from Discord`}
            onClick={() => props.onRemove(channel)}
          >
            <Trash2Icon data-icon='inline-start' />
            Remove
          </Button>
        </li>
      ))}
    </ul>
  )
}
