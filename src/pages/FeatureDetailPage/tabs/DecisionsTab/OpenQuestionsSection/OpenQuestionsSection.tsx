import type { Dispatch, SetStateAction } from 'react'

import type { FeatureDetailView } from '../../../../../core/presentation/buildFeatureViews/buildFeatureViews'
import { Badge, Section } from '../../../../../components/ui/Ui'
import { Alert, AlertDescription, AlertTitle } from '../../../../../components/ui/alert'
import { Button } from '../../../../../components/ui/button'
import { Input } from '../../../../../components/ui/input'

type OpenQuestion = FeatureDetailView['feature']['discovery']['openQuestions'][number]
type QuestionProposal = FeatureDetailView['questionProposals'][number]

export type OpenQuestionsSectionProps = {
  featureId: string
  questions: OpenQuestion[]
  unresolvedCount: number
  proposals: QuestionProposal[]
  answers: Record<string, string>
  setAnswers: Dispatch<SetStateAction<Record<string, string>>>
  busyQuestion: string | null
  reviewer: string
  error: string | null
  onAskAgent: (message: string) => void
  onAnswer: (questionId: string) => void
  onRemove: (questionId: string) => void
}

/** The feature's open questions, each answered or removed before a decision is approved. */
export function OpenQuestionsSection(props: OpenQuestionsSectionProps) {
  const setAnswer = (questionId: string, answer: string): void =>
    props.setAnswers((current) => ({ ...current, [questionId]: answer }))

  return (
    <Section
      title='Open questions'
      action={
        <Badge tone={props.unresolvedCount === 0 ? 'good' : 'warn'}>
          {props.unresolvedCount === 0
            ? 'all resolved'
            : `${props.unresolvedCount} blocking`}
        </Badge>
      }
    >
      <p className='mb-3 text-sm text-muted-foreground'>
        Answer or remove every question before approving a decision. Answers update the
        feature plan, invalidate approvals, and require re-approval.
      </p>
      {props.error ? (
        <Alert variant='destructive' className='mb-3'>
          <AlertTitle>Question update failed</AlertTitle>
          <AlertDescription>{props.error}</AlertDescription>
        </Alert>
      ) : null}
      {props.questions.length === 0 ? (
        <p className='text-sm text-muted-foreground'>No open questions remain.</p>
      ) : (
        <ul className='flex flex-col gap-2'>
          {props.questions.map((question) => (
            <OpenQuestionItem
              key={question.id}
              question={question}
              proposal={props.proposals.find(
                (candidate) => candidate.questionId === question.id,
              )}
              answer={props.answers[question.id] ?? ''}
              busy={props.busyQuestion === question.id}
              reviewer={props.reviewer}
              onAnswerChange={(answer) => setAnswer(question.id, answer)}
              onAskAgent={() =>
                props.onAskAgent(
                  `Question ${question.id} for feature ${props.featureId}: ${question.question}. Research it and record a proposed answer with sources using the Agent Center CLI. Do not resolve it; a human answers it.`,
                )
              }
              onSave={() => props.onAnswer(question.id)}
              onRemove={() => props.onRemove(question.id)}
            />
          ))}
        </ul>
      )}
      {props.unresolvedCount > 0 ? (
        <p className='mt-3 text-xs text-warning'>
          Decision approval is disabled until all open questions are answered or removed.
        </p>
      ) : null}
    </Section>
  )
}

function OpenQuestionItem(props: {
  question: OpenQuestion
  proposal: QuestionProposal | undefined
  answer: string
  busy: boolean
  reviewer: string
  onAnswerChange: (answer: string) => void
  onAskAgent: () => void
  onSave: () => void
  onRemove: () => void
}) {
  const question = props.question
  const resolved = question.status === 'resolved'
  return (
    <li className='flex flex-col gap-2 border border-border bg-muted/20 px-3 py-2'>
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
              onClick={props.onAskAgent}
            >
              Ask agent
            </Button>
          ) : null}
          <Button
            variant='outline'
            size='xs'
            className='h-5 px-2 text-xs'
            onClick={props.onRemove}
          >
            Remove
          </Button>
        </div>
      </div>
      {!resolved && props.proposal ? (
        <ProposedAnswer
          proposal={props.proposal}
          onUse={() => props.onAnswerChange(props.proposal?.answer ?? '')}
        />
      ) : null}
      {!resolved ? (
        <div className='flex flex-col gap-2 sm:flex-row'>
          <Input
            value={props.answer}
            onChange={(event) => props.onAnswerChange(event.target.value)}
            placeholder='Log the answer'
            aria-label={`Answer ${question.id}`}
          />
          <Button
            size='default'
            disabled={props.busy || !props.answer.trim() || !props.reviewer.trim()}
            onClick={props.onSave}
          >
            {props.busy ? 'Saving…' : 'Save answer'}
          </Button>
        </div>
      ) : null}
    </li>
  )
}

function ProposedAnswer(props: { proposal: QuestionProposal; onUse: () => void }) {
  const proposal = props.proposal
  return (
    <div className='rounded-md border border-border bg-background/40 px-3 py-2 text-xs'>
      <p className='mb-1 font-medium'>
        {proposal.author.type === 'agent' ? proposal.author.id : 'Human'} suggested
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
        onClick={props.onUse}
      >
        Use suggestion
      </Button>
    </div>
  )
}
