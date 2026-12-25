import { useRef, useState } from 'react'

import type { HandoffClarification } from '../../../../schemas/handoffClarification.schema'
import { openHandoffsPanel } from '../../lib/handoffsPanel/handoffsPanel'
import { Alert, AlertDescription } from '../../../../components/ui/alert'
import { Badge } from '../../../../components/ui/badge'
import { Button } from '../../../../components/ui/button'
import { ErrorMessage } from '../../../../components/ui/ErrorMessage/ErrorMessage'
import { Field, FieldLabel } from '../../../../components/ui/field'
import { RadioGroup, RadioGroupItem } from '../../../../components/ui/radio-group'
import { Textarea } from '../../../../components/ui/textarea'
import { desktopBridge } from '../../../../utils/host/host/host'

/** Why the Manager escalated, with its recommendation and the trade-offs. */
function EscalationDetails(props: {
  escalation: NonNullable<HandoffClarification['escalation']>
}) {
  const { escalation } = props
  return (
    <div className='flex flex-col gap-1 text-muted-foreground'>
      <p className='text-pretty'>
        <span className='font-medium text-foreground'>Why you: </span>
        {escalation.reason}
      </p>
      {escalation.recommendation ? (
        <p className='text-pretty'>
          <span className='font-medium text-foreground'>Manager recommends: </span>
          {escalation.recommendation}
        </p>
      ) : null}
      {escalation.tradeoffs ? (
        <p className='text-pretty'>
          <span className='font-medium text-foreground'>Trade-offs: </span>
          {escalation.tradeoffs}
        </p>
      ) : null}
    </div>
  )
}

/**
 * A question the Manager escalated to the person, shown in the Manager
 * conversation above the composer. The decision goes through the desktop
 * host's `handoffs:control` channel (native confirmation, host token), back
 * to the Manager, which then answers the implementation agent. A decision
 * never authorizes new scope; that stays with the initiative's own card.
 */
export function ClarificationDecisionCard(props: {
  clarification: HandoffClarification
  onDecided?: () => void
}) {
  const { clarification } = props
  const escalation = clarification.escalation
  const [choice, setChoice] = useState<string>('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // A second click can land before `busy` renders; one decision is sent once.
  const sending = useRef(false)
  const headingId = `${clarification.id}-decision-heading`
  const questionId = `${clarification.id}-decision-question`
  const control =
    typeof window === 'undefined' ? undefined : desktopBridge()?.controlInitiative
  const alternatives = escalation?.alternatives ?? []

  const submit = async () => {
    if (!control || sending.current) return
    sending.current = true
    setBusy(true)
    setError(null)
    try {
      await control({
        action: 'decide',
        clarificationId: clarification.id,
        ...(choice ? { choice } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      })
      props.onDecided?.()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  return (
    <section
      aria-labelledby={headingId}
      aria-describedby={questionId}
      className='flex flex-col gap-2 rounded-lg border bg-card p-3 text-xs'
      data-testid='clarification-decision-card'
    >
      <div className='flex min-w-0 items-start justify-between gap-2'>
        <h3 id={headingId} className='text-sm font-medium text-balance'>
          Decision required
        </h3>
        <Badge variant='warning' className='shrink-0'>
          Waiting for you
        </Badge>
      </div>
      <p id={questionId} className='text-pretty whitespace-pre-wrap'>
        {clarification.question}
      </p>
      {escalation ? <EscalationDetails escalation={escalation} /> : null}
      {escalation?.scopeExpansion ? (
        <Alert>
          <AlertDescription className='text-pretty'>
            Some choices expand the authorized scope. If you choose one, the Manager
            proposes a new scope version for you to authorize before any of that work
            starts.
          </AlertDescription>
        </Alert>
      ) : null}
      {alternatives.length ? (
        <RadioGroup
          value={choice}
          onValueChange={setChoice}
          aria-labelledby={questionId}
          className='gap-1.5'
        >
          {alternatives.map((alternative, index) => (
            <Field key={alternative} orientation='horizontal'>
              <RadioGroupItem value={alternative} id={`${clarification.id}-${index}`} />
              <FieldLabel
                htmlFor={`${clarification.id}-${index}`}
                className='font-normal'
              >
                {alternative}
              </FieldLabel>
            </Field>
          ))}
        </RadioGroup>
      ) : null}
      <Textarea
        value={note}
        onChange={(event) => setNote(event.target.value)}
        placeholder={alternatives.length ? 'Add a note (optional)' : 'Your decision'}
        aria-label={
          alternatives.length ? 'Note for the Manager (optional)' : 'Your decision'
        }
        rows={2}
        className='text-xs'
      />
      {error ? <ErrorMessage size='sm' message={error} /> : null}
      <div className='flex flex-wrap items-center gap-1.5'>
        {control ? (
          <Button
            type='button'
            size='sm'
            aria-busy={busy}
            disabled={busy || (!choice && !note.trim())}
            onClick={() => void submit()}
          >
            {busy ? 'Sending decision…' : 'Send decision'}
          </Button>
        ) : (
          <span className='text-pretty text-muted-foreground'>
            Deciding is available in the Agent Center desktop app.
          </span>
        )}
        <Button
          type='button'
          size='sm'
          variant='ghost'
          onClick={() =>
            openHandoffsPanel({
              handoffId: clarification.handoffId,
              tab: 'exchange',
              runId: clarification.runId,
            })
          }
        >
          View handoff
        </Button>
      </div>
    </section>
  )
}
