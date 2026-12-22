import type { FeatureDetailView } from '../../../core/presentation/buildFeatureViews/buildFeatureViews'
import { ConfirmDialog } from '../../../components/ConfirmDialog/ConfirmDialog'

import { DecisionApprovalSection } from './DecisionsTab/DecisionApprovalSection/DecisionApprovalSection'
import { DecisionCard } from './DecisionsTab/DecisionCard/DecisionCard'
import { DecisionDraftsSection } from './DecisionsTab/DecisionDraftsSection/DecisionDraftsSection'
import { OpenQuestionsSection } from './DecisionsTab/OpenQuestionsSection/OpenQuestionsSection'
import { useDecisionReview } from './DecisionsTab/useDecisionReview/useDecisionReview'

export type DecisionsTabProps = {
  detail: FeatureDetailView
  onRefresh: () => void
  onNext: () => void
}

export function DecisionsTab(props: DecisionsTabProps) {
  const review = useDecisionReview(props)
  const questionsBlocking = review.unresolvedQuestions.length > 0
  const askAgent = (message: string): void => void review.askAgent(message)

  return (
    <div className='flex flex-col gap-4'>
      <OpenQuestionsSection
        featureId={review.featureId}
        questions={review.questions}
        unresolvedCount={review.unresolvedQuestions.length}
        proposals={props.detail.questionProposals}
        answers={review.answers}
        setAnswers={review.setAnswers}
        busyQuestion={review.busyQuestion}
        reviewer={review.effectiveReviewer}
        error={review.questionError}
        onAskAgent={askAgent}
        onAnswer={(questionId) => void review.answerQuestion(questionId)}
        onRemove={review.setRemoveQuestionId}
      />

      <DecisionDraftsSection
        featureId={review.featureId}
        planVersion={review.detail.planVersion}
        drafts={review.openDrafts}
        reviewer={review.effectiveReviewer}
        questionsBlocking={questionsBlocking}
        error={review.draftError}
        agentNotice={review.agentNotice}
        formOpen={review.draftOpen}
        setFormOpen={review.setDraftOpen}
        form={review.draftForm}
        setForm={review.setDraftForm}
        draftBusy={review.draftBusy}
        onAskAgent={askAgent}
        onPropose={() => void review.proposeDraft()}
        onDecide={(draftId, action, approve) =>
          void review.decideDraft(draftId, action, approve)
        }
      />

      <DecisionApprovalSection
        reviewer={review.effectiveReviewer}
        onReviewerChange={review.setReviewer}
        note={review.note}
        onNoteChange={review.setNote}
        error={review.error}
      />

      {props.detail.decisions.map((resolved) => (
        <DecisionCard
          key={resolved.decision.id}
          resolved={resolved}
          featureId={review.featureId}
          reviewer={review.effectiveReviewer}
          questionsBlocking={questionsBlocking}
          approving={review.busyDecision === resolved.decision.id}
          onAskAgent={askAgent}
          onApprove={() => void review.approve(resolved.decision.id)}
        />
      ))}

      <ConfirmDialog
        open={review.removeQuestionId !== null}
        onOpenChange={(open) => {
          if (!open) review.setRemoveQuestionId(null)
        }}
        title={`Remove ${review.removeQuestionId ?? ''}?`}
        description='This removes the question from the feature plan and from the decision blocker. The plan version changes and requires fresh approval.'
        confirmLabel={review.busyQuestion ? 'Removing…' : 'Remove question'}
        busy={review.busyQuestion !== null}
        destructive
        keepOpenOnConfirm
        onConfirm={() => void review.removeQuestion()}
      />
    </div>
  )
}
