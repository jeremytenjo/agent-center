import type { Dispatch, SetStateAction } from 'react'

import { Badge, Section } from '../../../../../components/ui/Ui'
import { Alert, AlertDescription, AlertTitle } from '../../../../../components/ui/alert'
import { Button } from '../../../../../components/ui/button'
import {
  DecisionDraftCard,
  type DecisionDraft,
} from '../DecisionDraftCard/DecisionDraftCard'
import { DecisionDraftForm } from '../DecisionDraftForm/DecisionDraftForm'
import type { DecisionDraftFormValues } from '../useDecisionReview/useDecisionReview'

export type DecisionDraftsSectionProps = {
  featureId: string
  planVersion: string
  drafts: DecisionDraft[]
  reviewer: string
  questionsBlocking: boolean
  error: string | null
  agentNotice: string | null
  formOpen: boolean
  setFormOpen: Dispatch<SetStateAction<boolean>>
  form: DecisionDraftFormValues
  setForm: Dispatch<SetStateAction<DecisionDraftFormValues>>
  draftBusy: string | null
  onAskAgent: (message: string) => void
  onPropose: () => void
  onDecide: (draftId: string, action: 'accept' | 'reject', approve?: boolean) => void
}

/** Decision proposals awaiting review; accepting one writes it into the plan. */
export function DecisionDraftsSection(props: DecisionDraftsSectionProps) {
  return (
    <Section
      title='Decision drafts'
      action={
        <Badge tone={props.drafts.length === 0 ? 'neutral' : 'warn'}>
          {props.drafts.length === 0
            ? 'none pending'
            : `${props.drafts.length} awaiting review`}
        </Badge>
      }
    >
      <p className='mb-3 text-sm text-muted-foreground'>
        A draft is a proposal, not a plan change. Accepting a draft writes it into the
        plan and requires fresh approval; approving records the human sign-off. Agents can
        propose drafts; only a human can accept or approve them.
      </p>
      {props.error ? (
        <Alert variant='destructive' className='mb-3'>
          <AlertTitle>Decision draft update failed</AlertTitle>
          <AlertDescription>{props.error}</AlertDescription>
        </Alert>
      ) : null}
      {props.agentNotice ? (
        <Alert className='mb-3'>
          <AlertTitle>Agent notified</AlertTitle>
          <AlertDescription>{props.agentNotice}</AlertDescription>
        </Alert>
      ) : null}
      <div className='mb-3 flex flex-wrap gap-2'>
        <Button
          size='sm'
          variant='outline'
          onClick={() =>
            props.onAskAgent(
              `Feature ${props.featureId} (plan ${props.planVersion}). Inspect the decision dossier and propose a decision draft that closes the gap in the current plan. Do not approve or accept it.`,
            )
          }
        >
          Ask agent to draft a decision
        </Button>
        <Button
          size='sm'
          variant='outline'
          onClick={() => props.setFormOpen((open) => !open)}
        >
          {props.formOpen ? 'Close form' : 'Draft a decision'}
        </Button>
      </div>
      {props.formOpen ? (
        <DecisionDraftForm
          values={props.form}
          setValues={props.setForm}
          reviewer={props.reviewer}
          saving={props.draftBusy === 'create'}
          onSave={props.onPropose}
        />
      ) : null}
      {props.drafts.length === 0 ? (
        <p className='text-sm text-muted-foreground'>No drafts are waiting for review.</p>
      ) : (
        <ul className='flex flex-col gap-3'>
          {props.drafts.map((draft) => (
            <li key={draft.id}>
              <DecisionDraftCard
                draft={draft}
                planVersion={props.planVersion}
                reviewer={props.reviewer}
                draftBusy={props.draftBusy}
                questionsBlocking={props.questionsBlocking}
                onDecide={(action, approve) => props.onDecide(draft.id, action, approve)}
              />
            </li>
          ))}
        </ul>
      )}
    </Section>
  )
}
