import { CheckIcon } from 'lucide-react'
import { cn } from 'cn'

import type { FeatureDetailView } from '../../../core/presentation/buildFeatureViews/buildFeatureViews'
import { Badge, Section } from '../../../components/ui/Ui'
import { Alert, AlertDescription, AlertTitle } from '../../../components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../../components/ui/alert-dialog'
import { Button } from '../../../components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardFooterActions,
  CardHeader,
} from '../../../components/ui/card'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '../../../components/ui/field'
import { Input } from '../../../components/ui/input'
import { Separator } from '../../../components/ui/separator'
import { Textarea } from '../../../components/ui/textarea'

import { useDecisionReview } from './DecisionsTab/useDecisionReview/useDecisionReview'

export type DecisionsTabProps = {
  detail: FeatureDetailView
  onRefresh: () => void
  onNext: () => void
}

export function DecisionsTab(props: DecisionsTabProps) {
  const decisionReview = useDecisionReview(props)
  const {
    unresolvedQuestions,
    questionError,
    questions,
    askAgent,
    featureId,
    setRemoveQuestionId,
    setAnswers,
    answers,
    busyQuestion,
    effectiveReviewer,
    answerQuestion,
    openDrafts,
    draftError,
    agentNotice,
    detail,
    setDraftOpen,
    draftOpen,
    draftForm,
    setDraftForm,
    draftBusy,
    proposeDraft,
    decideDraft,
    setReviewer,
    note,
    setNote,
    error,
    busyDecision,
    approve,
    removeQuestionId,
    removeQuestion,
  } = decisionReview

  return (
    <div className='flex flex-col gap-4'>
      <Section
        title='Open questions'
        action={
          <Badge tone={unresolvedQuestions.length === 0 ? 'good' : 'warn'}>
            {unresolvedQuestions.length === 0
              ? 'all resolved'
              : `${unresolvedQuestions.length} blocking`}
          </Badge>
        }
      >
        <p className='mb-3 text-sm text-muted-foreground'>
          Answer or remove every question before approving a decision. Answers update the
          feature plan, invalidate approvals, and require re-approval.
        </p>
        {questionError ? (
          <Alert variant='destructive' className='mb-3'>
            <AlertTitle>Question update failed</AlertTitle>
            <AlertDescription>{questionError}</AlertDescription>
          </Alert>
        ) : null}
        {questions.length === 0 ? (
          <p className='text-sm text-muted-foreground'>No open questions remain.</p>
        ) : (
          <ul className='flex flex-col gap-2'>
            {questions.map((question) => {
              const resolved = question.status === 'resolved'
              return (
                <li
                  key={question.id}
                  className='flex flex-col gap-2 border border-border bg-muted/20 px-3 py-2'
                >
                  <div className='flex flex-wrap items-start justify-between gap-2'>
                    <div>
                      <div className='text-sm font-medium'>
                        {question.id} · {question.question}
                      </div>
                      <div className='text-xs text-muted-foreground'>
                        {resolved
                          ? `${question.answer ?? ''} · resolved by ${question.resolvedBy ?? 'human'}`
                          : 'Unresolved and blocking decision approval'}
                      </div>
                    </div>
                    <div className='flex items-center gap-1.5'>
                      <Badge tone={resolved ? 'good' : 'warn'}>{question.status}</Badge>
                      {!resolved ? (
                        <Button
                          variant='ghost'
                          size='xs'
                          className='h-5 px-2 text-xs'
                          onClick={() =>
                            void askAgent(
                              `Question ${question.id} for feature ${featureId}: ${question.question}. Research it and record a proposed answer with sources using the Agent Center CLI. Do not resolve it; a human answers it.`,
                            )
                          }
                        >
                          Ask agent
                        </Button>
                      ) : null}
                      <Button
                        variant='outline'
                        size='xs'
                        className='h-5 px-2 text-xs'
                        onClick={() => setRemoveQuestionId(question.id)}
                      >
                        Remove
                      </Button>
                    </div>
                  </div>
                  {!resolved
                    ? (() => {
                        const proposal = props.detail.questionProposals.find(
                          (candidate) => candidate.questionId === question.id,
                        )
                        return proposal ? (
                          <div className='rounded-md border border-border bg-background/40 px-3 py-2 text-xs'>
                            <p className='mb-1 font-medium'>
                              {proposal.author.type === 'agent'
                                ? proposal.author.id
                                : 'Human'}{' '}
                              suggested
                            </p>
                            <p className='text-muted-foreground'>{proposal.answer}</p>
                            {proposal.evidence.length > 0 ? (
                              <p className='mt-1 text-muted-foreground'>
                                Evidence: {proposal.evidence.join(', ')}
                              </p>
                            ) : null}
                            <Button
                              variant='outline'
                              size='xs'
                              className='mt-2 h-5 px-2 text-xs'
                              onClick={() =>
                                setAnswers((current) => ({
                                  ...current,
                                  [question.id]: proposal.answer,
                                }))
                              }
                            >
                              Use suggestion
                            </Button>
                          </div>
                        ) : null
                      })()
                    : null}
                  {!resolved ? (
                    <div className='flex flex-col gap-2 sm:flex-row'>
                      <Input
                        value={answers[question.id] ?? ''}
                        onChange={(event) =>
                          setAnswers((current) => ({
                            ...current,
                            [question.id]: event.target.value,
                          }))
                        }
                        placeholder='Log the answer'
                        aria-label={`Answer ${question.id}`}
                      />
                      <Button
                        size='default'
                        disabled={
                          busyQuestion === question.id ||
                          !(answers[question.id] ?? '').trim() ||
                          !effectiveReviewer.trim()
                        }
                        onClick={() => void answerQuestion(question.id)}
                      >
                        {busyQuestion === question.id ? 'Saving…' : 'Save answer'}
                      </Button>
                    </div>
                  ) : null}
                </li>
              )
            })}
          </ul>
        )}
        {unresolvedQuestions.length > 0 ? (
          <p className='mt-3 text-xs text-warning'>
            Decision approval is disabled until all open questions are answered or
            removed.
          </p>
        ) : null}
      </Section>

      <Section
        title='Decision drafts'
        action={
          <Badge tone={openDrafts.length === 0 ? 'neutral' : 'warn'}>
            {openDrafts.length === 0
              ? 'none pending'
              : `${openDrafts.length} awaiting review`}
          </Badge>
        }
      >
        <p className='mb-3 text-sm text-muted-foreground'>
          A draft is a proposal, not a plan change. Accepting a draft writes it into the
          plan and requires fresh approval; approving records the human sign-off. Agents
          can propose drafts; only a human can accept or approve them.
        </p>
        {draftError ? (
          <Alert variant='destructive' className='mb-3'>
            <AlertTitle>Decision draft update failed</AlertTitle>
            <AlertDescription>{draftError}</AlertDescription>
          </Alert>
        ) : null}
        {agentNotice ? (
          <Alert className='mb-3'>
            <AlertTitle>Agent notified</AlertTitle>
            <AlertDescription>{agentNotice}</AlertDescription>
          </Alert>
        ) : null}
        <div className='mb-3 flex flex-wrap gap-2'>
          <Button
            size='sm'
            variant='outline'
            onClick={() =>
              void askAgent(
                `Feature ${featureId} (plan ${detail.planVersion}). Inspect the decision dossier and propose a decision draft that closes the gap in the current plan. Do not approve or accept it.`,
              )
            }
          >
            Ask agent to draft a decision
          </Button>
          <Button
            size='sm'
            variant='outline'
            onClick={() => setDraftOpen((open) => !open)}
          >
            {draftOpen ? 'Close form' : 'Draft a decision'}
          </Button>
        </div>
        {draftOpen ? (
          <Card className='mb-4 gap-3'>
            <CardHeader>
              <CardDescription>
                A human-authored draft. Keep the decision to one selected approach, and
                name the alternatives you rejected.
              </CardDescription>
            </CardHeader>
            <CardContent className='flex flex-col gap-3'>
              <FieldGroup className='grid gap-3 md:grid-cols-2'>
                <Field>
                  <FieldLabel htmlFor='draft-title'>Title</FieldLabel>
                  <Input
                    id='draft-title'
                    value={draftForm.title}
                    onChange={(event) =>
                      setDraftForm((current) => ({
                        ...current,
                        title: event.target.value,
                      }))
                    }
                    placeholder='Short imperative title'
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor='draft-supersedes'>
                    Supersedes (optional)
                  </FieldLabel>
                  <Input
                    id='draft-supersedes'
                    value={draftForm.supersedes}
                    onChange={(event) =>
                      setDraftForm((current) => ({
                        ...current,
                        supersedes: event.target.value,
                      }))
                    }
                    placeholder='D-02'
                  />
                </Field>
              </FieldGroup>
              <Field>
                <FieldLabel htmlFor='draft-context'>Context</FieldLabel>
                <Textarea
                  id='draft-context'
                  value={draftForm.context}
                  onChange={(event) =>
                    setDraftForm((current) => ({
                      ...current,
                      context: event.target.value,
                    }))
                  }
                  placeholder='Why a choice is needed now.'
                />
              </Field>
              <Field>
                <FieldLabel htmlFor='draft-decision'>Selected approach</FieldLabel>
                <Textarea
                  id='draft-decision'
                  value={draftForm.decision}
                  onChange={(event) =>
                    setDraftForm((current) => ({
                      ...current,
                      decision: event.target.value,
                    }))
                  }
                  placeholder='The approach this feature will follow.'
                />
              </Field>
              <Field>
                <FieldLabel htmlFor='draft-rationale'>Rationale</FieldLabel>
                <Textarea
                  id='draft-rationale'
                  value={draftForm.rationale}
                  onChange={(event) =>
                    setDraftForm((current) => ({
                      ...current,
                      rationale: event.target.value,
                    }))
                  }
                  placeholder='Why this approach wins.'
                />
              </Field>
              <Field>
                <FieldLabel htmlFor='draft-tradeoffs'>
                  Trade-offs (one per line)
                </FieldLabel>
                <Textarea
                  id='draft-tradeoffs'
                  value={draftForm.tradeoffs}
                  onChange={(event) =>
                    setDraftForm((current) => ({
                      ...current,
                      tradeoffs: event.target.value,
                    }))
                  }
                  placeholder={'What it costs.\nWhat it defers.'}
                />
              </Field>
              <FieldGroup className='grid gap-3 md:grid-cols-2'>
                <Field>
                  <FieldLabel htmlFor='draft-requirements'>
                    Affected requirements
                  </FieldLabel>
                  <Input
                    id='draft-requirements'
                    value={draftForm.affectedRequirementIds}
                    onChange={(event) =>
                      setDraftForm((current) => ({
                        ...current,
                        affectedRequirementIds: event.target.value,
                      }))
                    }
                    placeholder='REQ-01, REQ-02'
                  />
                </Field>
                <Field>
                  <FieldLabel htmlFor='draft-tasks'>Affected tasks</FieldLabel>
                  <Input
                    id='draft-tasks'
                    value={draftForm.affectedTaskIds}
                    onChange={(event) =>
                      setDraftForm((current) => ({
                        ...current,
                        affectedTaskIds: event.target.value,
                      }))
                    }
                    placeholder='T-01'
                  />
                </Field>
              </FieldGroup>
            </CardContent>
            <CardFooter>
              <CardFooterActions>
                <Button
                  size='sm'
                  disabled={
                    draftBusy === 'create' ||
                    !effectiveReviewer.trim() ||
                    !draftForm.title.trim() ||
                    !draftForm.context.trim() ||
                    !draftForm.decision.trim() ||
                    !draftForm.rationale.trim()
                  }
                  onClick={() => void proposeDraft()}
                >
                  {draftBusy === 'create' ? 'Saving…' : 'Save draft'}
                </Button>
              </CardFooterActions>
            </CardFooter>
          </Card>
        ) : null}
        {openDrafts.length === 0 ? (
          <p className='text-sm text-muted-foreground'>
            No drafts are waiting for review.
          </p>
        ) : (
          <ul className='flex flex-col gap-3'>
            {openDrafts.map((draft) => {
              const stale = draft.basedOnPlanVersion !== detail.planVersion
              return (
                <li key={draft.id}>
                  <Card className='gap-3'>
                    <CardHeader>
                      <div className='flex flex-col justify-between gap-2 sm:flex-row sm:items-start'>
                        <div>
                          <p className='mb-1 flex flex-wrap items-center gap-2 font-mono text-xs text-muted-foreground'>
                            <span>{draft.id}</span>
                            <Badge
                              tone={draft.author.type === 'agent' ? 'info' : 'neutral'}
                            >
                              {draft.author.type === 'agent'
                                ? draft.author.id
                                : 'human draft'}
                            </Badge>
                            {draft.supersedes ? (
                              <span>supersedes {draft.supersedes}</span>
                            ) : null}
                            {stale ? (
                              <Badge tone='warn'>based on an older plan</Badge>
                            ) : null}
                          </p>
                          <h2
                            data-slot='card-title'
                            className='font-heading text-lg leading-snug font-medium tracking-tight text-balance'
                          >
                            {draft.content.title}
                          </h2>
                          <CardDescription>{draft.content.context}</CardDescription>
                        </div>
                        <div className='flex flex-wrap gap-2'>
                          <Button
                            size='sm'
                            variant='success'
                            disabled={
                              !effectiveReviewer.trim() ||
                              draftBusy !== null ||
                              unresolvedQuestions.length > 0
                            }
                            title={
                              unresolvedQuestions.length > 0
                                ? 'Answer or remove all open questions first'
                                : undefined
                            }
                            onClick={() => void decideDraft(draft.id, 'accept', true)}
                          >
                            {draftBusy === `accept:${draft.id}`
                              ? 'Saving…'
                              : 'Accept and approve'}
                          </Button>
                          <Button
                            size='sm'
                            variant='outline'
                            disabled={!effectiveReviewer.trim() || draftBusy !== null}
                            onClick={() => void decideDraft(draft.id, 'accept', false)}
                          >
                            Accept only
                          </Button>
                          <Button
                            size='sm'
                            variant='ghost'
                            disabled={!effectiveReviewer.trim() || draftBusy !== null}
                            onClick={() => void decideDraft(draft.id, 'reject')}
                          >
                            Reject
                          </Button>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent className='flex flex-col gap-3'>
                      <div>
                        <h3 className='mb-1 text-xs font-medium text-muted-foreground'>
                          Selected approach
                        </h3>
                        <p className='text-sm'>{draft.content.decision}</p>
                      </div>
                      <div>
                        <h3 className='mb-1 text-xs font-medium text-muted-foreground'>
                          Rationale
                        </h3>
                        <p className='text-sm text-muted-foreground'>
                          {draft.content.rationale}
                        </p>
                      </div>
                      {draft.content.tradeoffs.length > 0 ? (
                        <div>
                          <h3 className='mb-1 text-xs font-medium text-muted-foreground'>
                            Trade-offs
                          </h3>
                          <ul className='list-disc pl-5 text-sm text-muted-foreground'>
                            {draft.content.tradeoffs.map((tradeoff) => (
                              <li key={tradeoff}>{tradeoff}</li>
                            ))}
                          </ul>
                        </div>
                      ) : null}
                      <div className='grid gap-2 text-xs text-muted-foreground sm:grid-cols-3'>
                        <div>
                          Affected requirements:{' '}
                          {draft.content.affectedRequirementIds.join(', ') || '—'}
                        </div>
                        <div>
                          Affected tasks:{' '}
                          {draft.content.affectedTaskIds.join(', ') || '—'}
                        </div>
                        <div>
                          Proposed {new Date(draft.createdAt).toLocaleString()} · base{' '}
                          {draft.basedOnPlanVersion}
                        </div>
                      </div>
                      {draft.sources.length > 0 ? (
                        <p className='text-xs text-muted-foreground'>
                          Sources: {draft.sources.join(', ')}
                        </p>
                      ) : null}
                    </CardContent>
                  </Card>
                </li>
              )
            })}
          </ul>
        )}
      </Section>

      <Section title='Human decision approval'>
        <FieldGroup className='grid gap-3 md:grid-cols-2'>
          <Field>
            <FieldLabel htmlFor='decision-reviewer'>Human reviewer</FieldLabel>
            <Input
              id='decision-reviewer'
              value={effectiveReviewer}
              onChange={(event) => setReviewer(event.target.value)}
              placeholder='Your name'
            />
            <FieldDescription>Required to approve a proposed decision.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor='decision-note'>Approval note (optional)</FieldLabel>
            <Input
              id='decision-note'
              value={note}
              onChange={(event) => setNote(event.target.value)}
              placeholder='What did you review?'
            />
          </Field>
        </FieldGroup>
        <p className='mt-3 text-xs text-muted-foreground'>
          Agents may propose decisions, but approved decisions cannot be silently
          overridden. Changing an approved decision changes the plan version and requires
          human re-approval.
        </p>
        {error ? (
          <Alert variant='destructive' className='mt-3'>
            <AlertTitle>Decision approval failed</AlertTitle>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
      </Section>

      {props.detail.decisions.map((resolved) => (
        <Card
          key={resolved.decision.id}
          className={cn(
            'gap-4',
            resolved.effectiveStatus === 'superseded' && 'opacity-70',
          )}
        >
          <CardHeader>
            <div className='flex flex-col justify-between gap-2 sm:flex-row sm:items-start'>
              <div>
                <p className='mb-1 font-mono text-xs text-muted-foreground'>
                  {resolved.decision.id}
                </p>
                <h2
                  data-slot='card-title'
                  className='font-heading text-xl leading-snug font-medium tracking-tight text-balance'
                >
                  {resolved.decision.title}
                </h2>
              </div>
              <div className='flex flex-wrap items-center gap-2'>
                <Badge
                  tone={
                    resolved.effectiveStatus === 'approved'
                      ? 'good'
                      : resolved.effectiveStatus === 'superseded'
                        ? 'neutral'
                        : 'warn'
                  }
                  className='h-7 px-2.5 text-[0.8rem]'
                >
                  {resolved.effectiveStatus}
                </Badge>
                {resolved.authoredStatus !== resolved.effectiveStatus ? (
                  <Badge tone='neutral' className='h-7 px-2.5 text-[0.8rem]'>
                    authored {resolved.authoredStatus}
                  </Badge>
                ) : null}
                {resolved.effectiveStatus !== 'superseded' ? (
                  <Button
                    size='sm'
                    variant='ghost'
                    onClick={() =>
                      void askAgent(
                        `Decision ${resolved.decision.id} (${resolved.effectiveStatus}) in feature ${featureId}: ${resolved.decision.title}. Review it against the repository and propose a superseding draft only if the approved choice is wrong or incomplete. Do not modify the decision directly and do not approve anything.`,
                      )
                    }
                  >
                    Ask agent
                  </Button>
                ) : null}
                {resolved.effectiveStatus === 'proposed' ? (
                  <Button
                    size='sm'
                    variant='success'
                    disabled={
                      !effectiveReviewer.trim() ||
                      unresolvedQuestions.length > 0 ||
                      busyDecision === resolved.decision.id
                    }
                    title={
                      unresolvedQuestions.length > 0
                        ? 'Answer or remove all open questions first'
                        : undefined
                    }
                    onClick={() => void approve(resolved.decision.id)}
                  >
                    <CheckIcon data-icon='inline-start' />
                    {busyDecision === resolved.decision.id
                      ? 'Approving…'
                      : 'Approve decision'}
                  </Button>
                ) : null}
              </div>
            </div>
            <CardDescription>Context · {resolved.decision.context}</CardDescription>
          </CardHeader>
          <CardContent className='flex flex-col gap-4'>
            <div className='grid gap-4 lg:grid-cols-2'>
              <div className='flex flex-col gap-3'>
                <div>
                  <h3 className='mb-1 text-xs font-medium text-muted-foreground'>
                    Selected approach
                  </h3>
                  <p className='text-sm'>{resolved.decision.decision}</p>
                </div>
                <div>
                  <h3 className='mb-1 text-xs font-medium text-muted-foreground'>
                    Rationale
                  </h3>
                  <p className='text-sm text-muted-foreground'>
                    {resolved.decision.rationale}
                  </p>
                </div>
              </div>
              <div className='flex flex-col gap-3'>
                <div>
                  <h3 className='mb-1 text-xs font-medium text-muted-foreground'>
                    Alternatives and trade-offs
                  </h3>
                  <ul className='flex flex-col gap-2'>
                    {resolved.decision.alternatives.map((alternative) => (
                      <li
                        key={alternative.option}
                        className='rounded-lg border border-border bg-muted/20 px-3 py-2'
                      >
                        <div className='text-sm font-medium'>{alternative.option}</div>
                        <div className='text-xs text-muted-foreground'>
                          {alternative.rationale}
                        </div>
                        {alternative.tradeoffs ? (
                          <div className='mt-1 text-xs text-muted-foreground'>
                            Trade-offs: {alternative.tradeoffs}
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                </div>
                <div>
                  <h3 className='mb-1 text-xs font-medium text-muted-foreground'>
                    Trade-offs
                  </h3>
                  <ul className='flex flex-col gap-1 text-sm text-muted-foreground'>
                    {resolved.decision.tradeoffs.map((tradeoff) => (
                      <li key={tradeoff}>• {tradeoff}</li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            <Separator />
            <div className='grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-4'>
              <div>
                <div className='text-muted-foreground'>Affected requirements</div>
                <div className='font-mono'>
                  {resolved.decision.affectedRequirementIds.join(', ') || '—'}
                </div>
              </div>
              <div>
                <div className='text-muted-foreground'>Affected tasks</div>
                <div className='font-mono'>
                  {resolved.decision.affectedTaskIds.join(', ') || '—'}
                </div>
              </div>
              <div>
                <div className='text-muted-foreground'>Superseded by</div>
                <div className='font-mono'>{resolved.decision.supersededBy ?? '—'}</div>
              </div>
              <div>
                <div className='text-muted-foreground'>Approval</div>
                <div>
                  {resolved.approval
                    ? `${resolved.approval.approvedBy} · ${new Date(resolved.approval.approvedAt).toLocaleString()}`
                    : 'Not approved by a human'}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      ))}

      <AlertDialog
        open={removeQuestionId !== null}
        onOpenChange={(open) => {
          if (!open) setRemoveQuestionId(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removeQuestionId}?</AlertDialogTitle>
            <AlertDialogDescription>
              This removes the question from the feature plan and from the decision
              blocker. The plan version changes and requires fresh approval.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busyQuestion !== null}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant='destructive'
              disabled={busyQuestion !== null}
              onClick={(event) => {
                event.preventDefault()
                void removeQuestion()
              }}
            >
              {busyQuestion ? 'Removing…' : 'Remove question'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
