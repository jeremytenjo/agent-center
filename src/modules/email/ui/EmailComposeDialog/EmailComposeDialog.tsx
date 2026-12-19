import { useState } from 'react'
import { Loader2Icon, SendIcon } from 'lucide-react'

import { Button } from '../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../components/ui/dialog'
import { Input } from '../../../../components/ui/input'
import { Textarea } from '../../../../components/ui/textarea'
import { sendEmail } from '../utils/emailApi/emailApi'

/** Modal composer for sending a new email from the selected account. */
export function EmailComposeDialog(props: {
  open: boolean
  onOpenChange: (open: boolean) => void
  accountId: string
  accountLabel: string
  onSent: () => void
}) {
  const [to, setTo] = useState('')
  const [subject, setSubject] = useState('')
  const [body, setBody] = useState('')
  const [sending, setSending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (): Promise<void> => {
    if (!to.trim() || !subject.trim() || !body.trim() || sending) return
    setSending(true)
    setError(null)
    try {
      await sendEmail({
        accountId: props.accountId,
        to: to.trim(),
        subject: subject.trim(),
        body: body.trim(),
      })
      setTo('')
      setSubject('')
      setBody('')
      props.onSent()
      props.onOpenChange(false)
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSending(false)
    }
  }

  return (
    <Dialog open={props.open} onOpenChange={props.onOpenChange}>
      <DialogContent className='max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-xl'>
        <DialogHeader>
          <DialogTitle>New email</DialogTitle>
          <DialogDescription>From {props.accountLabel}</DialogDescription>
        </DialogHeader>
        <form
          className='flex flex-col gap-3'
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <Input
            autoFocus
            inputMode='email'
            autoCapitalize='none'
            autoCorrect='off'
            value={to}
            onChange={(event) => setTo(event.target.value)}
            placeholder='To (e.g. alex@example.com)'
            aria-label='To'
            disabled={sending}
          />
          <Input
            value={subject}
            onChange={(event) => setSubject(event.target.value)}
            placeholder='Subject'
            aria-label='Subject'
            disabled={sending}
          />
          <Textarea
            value={body}
            onChange={(event) => setBody(event.target.value)}
            placeholder='Write your message…'
            aria-label='Message body'
            rows={8}
            disabled={sending}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault()
                void submit()
              }
            }}
          />
          {error && (
            <p role='alert' className='text-xs text-destructive'>
              {error}
            </p>
          )}
          <DialogFooter>
            <Button
              type='submit'
              disabled={sending || !to.trim() || !subject.trim() || !body.trim()}
            >
              {sending ? (
                <Loader2Icon className='size-3.5 animate-spin' />
              ) : (
                <SendIcon data-icon='inline-start' />
              )}
              Send
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
