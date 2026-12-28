import { useEffect, useState } from 'react'
import { ChevronDownIcon, SendIcon } from 'lucide-react'
import { Button } from '../../../../../components/ui/button'
import { Checkbox } from '../../../../../components/ui/checkbox'
import { ErrorMessage } from '../../../../../components/ui/ErrorMessage/ErrorMessage'
import * as Popover from '../../../../../components/ui/popover'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '../../../../../components/ui/tooltip'
import { apiPost } from '../../../../../utils/api/api/api'
import { publishingApi, type PublishingCatalog } from '../Publishing/publishingApi'
import { buildPublishMessage } from '../utils/buildPublishMessage/buildPublishMessage'
import type { ContentReference } from '../studioApi'
import { startPostConversation } from '../utils/startPostConversation/startPostConversation'

type PublishingAccount = PublishingCatalog['accounts'][number]

function connectedAccounts(props: { accounts: PublishingAccount[] }): {
  accounts: PublishingAccount[]
} {
  return {
    accounts: [...new Map(props.accounts.map((item) => [item.id, item])).values()].filter(
      (item) => item.connected,
    ),
  }
}

/**
 * Opens a checklist menu of connected publishing destinations (all checked by
 * default) and sends a publish message for the checked ones to the post's
 * Content Agent.
 */
export function PostPublishButton(props: {
  reference: ContentReference
  title: string
  path: string
  dirty: boolean
  disabled: boolean
  onError?: (error: unknown) => void
}) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [catalog, setCatalog] = useState<PublishingCatalog | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [sending, setSending] = useState(false)

  const accounts = connectedAccounts({ accounts: catalog?.accounts ?? [] }).accounts
  const destinations = new Map(
    (catalog?.destinations ?? []).map((item) => [item.id, item]),
  )
  const selectedAccounts = accounts.filter((account) => selectedIds.includes(account.id))

  useEffect(() => {
    if (!open) return
    let active = true
    setLoading(true)
    setLoadError(null)
    void publishingApi<PublishingCatalog>({
      // Only what this project may publish to: its own accounts, the global
      // ones it selected, and the global portfolio unless it unlinked it.
      body: { operation: 'catalog', projectId: props.reference.projectId },
    })
      .then((result) => {
        if (!active) return
        setCatalog(result)
        setSelectedIds(
          connectedAccounts({ accounts: result.accounts }).accounts.map(
            (account) => account.id,
          ),
        )
      })
      .catch((error: unknown) => {
        if (!active) return
        setLoadError(
          error instanceof Error ? error.message : 'Could not load publishing options.',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [open, props.reference.projectId])

  const toggleAccount = (id: string): void => {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    )
  }

  const publish = async (): Promise<void> => {
    if (sending || props.disabled || props.dirty || selectedAccounts.length === 0) return
    setSending(true)
    setOpen(false)
    try {
      const { conversationId } = await startPostConversation({
        projectId: props.reference.projectId,
        id: props.reference.id,
      })
      const { message } = buildPublishMessage({
        title: props.title,
        path: props.path,
        accounts: selectedAccounts,
      })
      await apiPost({
        path: `/api/agent-conversations/${encodeURIComponent(conversationId)}/messages`,
        body: { message },
      })
    } catch (failure) {
      props.onError?.(failure)
    } finally {
      setSending(false)
    }
  }

  const triggerDisabled = props.disabled || props.dirty || sending
  const publishDisabled = loading || sending || selectedAccounts.length === 0

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Popover.Trigger asChild>
            <Button size='sm' variant='outline' disabled={triggerDisabled}>
              <SendIcon />
              {sending ? 'Sending…' : 'Publish'}
              <ChevronDownIcon className='size-3.5 text-muted-foreground' />
            </Button>
          </Popover.Trigger>
        </TooltipTrigger>
        <TooltipContent side='bottom'>
          {props.dirty
            ? 'Save your edits before publishing'
            : 'Choose where to publish this post'}
        </TooltipContent>
      </Tooltip>
      <Popover.Portal>
        <Popover.Content
          align='end'
          sideOffset={6}
          className='z-50 w-72 overflow-hidden rounded-xl border border-border bg-popover text-popover-foreground shadow-xl'
        >
          <div className='border-b border-border/60 px-3 py-2'>
            <p className='text-xs font-medium text-foreground'>Publish to</p>
          </div>
          <div className='max-h-64 overflow-y-auto p-1.5'>
            <PublishDestinationList
              loading={loading}
              loadError={loadError}
              accounts={accounts}
              destinations={destinations}
              selectedIds={selectedIds}
              sending={sending}
              onToggle={toggleAccount}
            />
          </div>
          <div className='border-t border-border/60 bg-muted/20 p-2'>
            <Button
              type='button'
              size='sm'
              className='w-full'
              disabled={publishDisabled}
              onClick={() => void publish()}
            >
              <SendIcon />
              Publish
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function PublishDestinationList(props: {
  loading: boolean
  loadError: string | null
  accounts: PublishingAccount[]
  destinations: Map<string, PublishingCatalog['destinations'][number]>
  selectedIds: string[]
  sending: boolean
  onToggle: (id: string) => void
}) {
  if (props.loading) {
    return (
      <p className='px-2 py-2 text-xs text-muted-foreground'>Loading destinations…</p>
    )
  }
  if (props.loadError) {
    return (
      <div className='p-1'>
        <ErrorMessage size='sm' message={props.loadError} />
      </div>
    )
  }
  if (props.accounts.length === 0) {
    return (
      <p className='px-2 py-2 text-xs text-muted-foreground'>
        No connected publishing destinations.
      </p>
    )
  }
  return (
    <div className='flex flex-col gap-0.5'>
      {props.accounts.map((account) => {
        const destination = props.destinations.get(account.destination)
        const detail = account.username ? `@${account.username}` : account.displayName
        return (
          <label
            key={account.id}
            className='flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm transition-colors hover:bg-muted/60'
          >
            <Checkbox
              checked={props.selectedIds.includes(account.id)}
              disabled={props.sending}
              onCheckedChange={() => props.onToggle(account.id)}
            />
            <span className='flex min-w-0 flex-1 flex-col'>
              <span className='truncate font-medium text-foreground'>
                {destination?.label ?? account.destination}
              </span>
              {detail && detail !== destination?.label ? (
                <span className='truncate text-xs text-muted-foreground'>{detail}</span>
              ) : null}
            </span>
          </label>
        )
      })}
    </div>
  )
}
