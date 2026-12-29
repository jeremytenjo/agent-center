import { projectStorageKey } from '../../../../utils/project/projectStorage/projectStorage'
import { saveDraftAttachments } from '../../../conversations/lib/useDraftAttachments/useDraftAttachments'
import { useEffect, useState } from 'react'
import useSWR from 'swr'
import { z } from 'zod'
import { Button } from '../../../../components/ui/button'
import { SwipeableToast } from '../../../../components/ui/SwipeableToast/SwipeableToast'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import {
  outboxListSchema,
  outboxDraftSchema,
  type OutboxItem,
  type OutboxDraft,
  type outboxActionSchema,
} from '../../../../schemas/email.schema'
import { apiGet, apiPost } from '../../../../utils/api/api/api'
import { EmailComposeDialog } from '../EmailComposeDialog/EmailComposeDialog'
import { OUTBOX_CHANGED } from '../utils/emailApi/emailApi'
import { notifyEmailChanged } from '../emailData/emailData'

const path = '/api/email/outbox'
function forgetDraft(id: string) {
  const key = projectStorageKey({ key: 'email-outbox:' + id })
  try {
    ;['to', 'cc', 'bcc', 'subject', 'body', 'restored'].forEach((field) =>
      localStorage.removeItem(key + ':' + field),
    )
  } catch {
    /* Storage may be unavailable. */
  }
  void saveDraftAttachments({ key, files: [] }).catch(() => undefined)
}
type Action = z.infer<typeof outboxActionSchema>['action']
const descriptions = {
  pending: 'Sending email…',
  sending: 'Sending email…',
  sent: 'Email sent',
  draft: 'Sending canceled',
  failed: 'Email failed. Review your draft.',
  overdue: 'Sending paused after restart.',
  uncertain: 'Delivery uncertain. Check Sent before resending.',
}
function Notice(props: {
  item: OutboxItem
  act: (action: Action) => Promise<void>
  onDismiss: () => void
}) {
  const { item } = props
  const [now, setNow] = useState(Date.now)
  const [busy, setBusy] = useState(false)
  const [confirm, setConfirm] = useState(false)
  useEffect(() => {
    if (item.status !== 'pending') return
    const timer = setInterval(() => setNow(Date.now()), 200)
    return () => clearInterval(timer)
  }, [item.status])
  const remaining = Math.max(0, item.due - now)
  const pending = item.status === 'pending' && remaining > 0
  const editable = ['failed', 'draft', 'uncertain', 'overdue'].includes(item.status)
  const run = async (action: Action) => {
    setBusy(true)
    try {
      await props.act(action)
    } finally {
      setBusy(false)
    }
  }
  return (
    <SwipeableToast
      onDismiss={props.onDismiss}
      className='w-full max-w-none shrink-0 p-3'
    >
      <div className='flex items-center gap-2'>
        <div className='min-w-0 flex-1'>
          <div className='text-sm font-medium'>{descriptions[item.status]}</div>
          <div className='truncate text-xs text-muted-foreground'>{item.label}</div>
        </div>
        {pending && (
          <>
            <span className='text-xs tabular-nums'>{Math.ceil(remaining / 1000)}s</span>
            <Button size='sm' disabled={busy} onClick={() => void run('undo')}>
              Undo
            </Button>
            <Button
              size='sm'
              variant='outline'
              disabled={busy}
              onClick={() => void run('send')}
            >
              Send now
            </Button>
          </>
        )}
        {editable && (
          <>
            <Button
              size='sm'
              disabled={busy}
              onClick={() => (confirm ? setConfirm(false) : void run('open'))}
            >
              {confirm ? 'Keep' : 'Open draft'}
            </Button>
            <Button
              size='sm'
              variant='ghost'
              disabled={busy}
              onClick={() => (confirm ? void run('discard') : setConfirm(true))}
            >
              {confirm ? 'Confirm discard' : 'Discard'}
            </Button>
          </>
        )}
      </div>
    </SwipeableToast>
  )
}

export function EmailOutbox() {
  const [editing, setEditing] = useState<{ id: string; draft: OutboxDraft } | null>(null)
  const [error, setError] = useState('')
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set())
  const {
    data,
    mutate,
    error: loadError,
  } = useSWR('email-outbox-live', () => apiGet({ path, schema: outboxListSchema }), {
    refreshInterval: (result) =>
      result?.items.some((item) => ['pending', 'sending', 'sent'].includes(item.status))
        ? 750
        : 0,
    dedupingInterval: 300,
  })
  useEffect(() => {
    const refresh = (event: Event) => {
      const queued: OutboxItem | undefined = (event as CustomEvent).detail?.queued
      if (!queued) {
        void mutate().catch(() => undefined)
        return
      }
      void mutate((current) => ({
        items: [
          queued,
          ...(current?.items ?? []).filter((item) => item.id !== queued.id),
        ],
      })).catch(() => undefined)
    }
    window.addEventListener(OUTBOX_CHANGED, refresh)
    return () => window.removeEventListener(OUTBOX_CHANGED, refresh)
  }, [mutate])
  const sent = data?.items
    .filter((item) => item.status === 'sent')
    .map((item) => item.id)
    .join(',')
  useEffect(() => {
    if (sent) notifyEmailChanged({ scope: 'desktop-email' })
  }, [sent])
  const act = async (id: string, action: Action) => {
    setError('')
    try {
      const { draft } = await apiPost({
        path,
        body: { id, action },
        schema: z.object({ draft: outboxDraftSchema.optional() }),
      })
      if (action === 'discard') forgetDraft(id)
      if (draft) setEditing({ id, draft })
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      void mutate().catch(() => undefined)
    }
  }
  const reply = editing?.draft.kind === 'reply'
  return (
    <>
      <div className='pointer-events-none fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom,0px)+1rem)] z-[100] mx-auto flex max-h-[45dvh] max-w-md flex-col gap-2 overflow-y-auto'>
        {(error || loadError) && (
          <div className='pointer-events-auto rounded-lg bg-popover p-2'>
            <ErrorMessage
              message={
                error || 'Cannot refresh outgoing email. Check Sent before resending.'
              }
            />
            <Button
              size='sm'
              variant='ghost'
              onClick={() => {
                setError('')
                void mutate().catch(() => undefined)
              }}
            >
              Refresh
            </Button>
          </div>
        )}
        {data?.items
          .filter((item) => item.id !== editing?.id && !dismissed.has(item.id))
          .sort((a, b) => Number(b.status === 'pending') - Number(a.status === 'pending'))
          .map((item) => (
            <Notice
              key={item.id}
              item={item}
              act={(action) => act(item.id, action)}
              onDismiss={() => setDismissed((current) => new Set(current).add(item.id))}
            />
          ))}
      </div>
      {editing && (
        <EmailComposeDialog
          key={editing.id}
          open
          accountId={editing.draft.input.accountId}
          accountLabel={editing.draft.input.accountId}
          draftScope={'email-outbox:' + editing.id}
          recovered={editing.draft}
          initialSubject={editing.draft.input.subject ?? ''}
          initialBody={editing.draft.input.body}
          title={reply ? 'Reply' : 'New email'}
          onOpenChange={(open) => {
            if (!open) setEditing(null)
          }}
          onSent={() => void act(editing.id, 'discard')}
        />
      )}
    </>
  )
}
