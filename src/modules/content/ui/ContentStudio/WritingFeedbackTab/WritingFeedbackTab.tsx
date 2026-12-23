import { Button } from '../../../../../components/ui/button'
import { Badge } from '../../../../../components/ui/badge'
import { MessageCircleMoreIcon } from 'lucide-react'
import { EmptyState } from '../../../../../components/ui/Ui'
import { TabsContent } from '../../../../../components/ui/tabs'
import { StudioError, StudioSection } from '../StudioControls'
import type { WritingStudioModel } from '../WritingStudioModel/useWritingStudio/useWritingStudio'

/** Editorial feedback recorded against generated drafts. */
export function WritingFeedbackTab(props: { writingStudio: WritingStudioModel }) {
  const {
    busy,
    pageNavigation,
    setConfirmation,
    change,
    feedbackList,
    feedback,
    feedbackId,
    setFeedbackId,
  } = props.writingStudio
  return (
    <TabsContent value='feedback' className='flex flex-col gap-3'>
      <StudioError error={feedbackList.error ?? feedback.error} />
      {feedbackList.data && !feedbackList.data.feedback.length && (
        <EmptyState
          icon={<MessageCircleMoreIcon />}
          title='No editorial feedback'
          body='Recorded feedback and suggestions for this project will appear here.'
        />
      )}
      {feedbackList.data?.feedback.map((item) => (
        <Button
          key={item.id}
          size='sm'
          variant={feedbackId === item.id ? 'secondary' : 'ghost'}
          className='justify-start'
          onClick={() => setFeedbackId(item.id)}
        >
          {item.kind} · {item.contentId} · {new Date(item.createdAt).toLocaleDateString()}
        </Button>
      ))}
      {pageNavigation(feedbackList.data?.feedback.length ?? 0)}
      {feedback.data && (
        <div className='flex flex-col gap-3 border-t pt-3'>
          <Badge variant='outline' className='self-start'>
            {feedback.data.feedback.kind}
          </Badge>
          <p>{feedback.data.feedback.feedback}</p>
          <StudioSection title='Original and edited references'>
            <pre className='whitespace-pre-wrap break-words text-xs'>
              {JSON.stringify(
                {
                  original: feedback.data.feedback.generated,
                  edited: feedback.data.feedback.edited,
                },
                null,
                2,
              )}
            </pre>
          </StudioSection>
          {feedback.data.feedback.suggestions.map((item) => (
            <StudioSection key={item.id} title={item.config.rule.instruction} open>
              <p>
                {item.config.intent} · {item.config.formats.join(', ') || 'All formats'}
              </p>
              <Badge variant='outline' className='self-start'>
                {item.status}
              </Badge>
              {item.status === 'pending' && (
                <div className='flex gap-2'>
                  {(['approved', 'rejected'] as const).map((decision) => (
                    <Button
                      key={decision}
                      size='sm'
                      variant='outline'
                      disabled={busy}
                      onClick={() =>
                        setConfirmation({
                          title:
                            decision === 'approved'
                              ? 'Approve suggested preference?'
                              : 'Reject suggested preference?',
                          message: item.config.rule.instruction,
                          action:
                            decision === 'approved'
                              ? 'Approve preference'
                              : 'Reject suggestion',
                          confirm: () =>
                            change(
                              'suggestion.review',
                              { feedbackId, id: item.id, decision, confirm: true },
                              'Suggestion reviewed.',
                            ),
                        })
                      }
                    >
                      {decision === 'approved' ? 'Approve' : 'Reject'}
                    </Button>
                  ))}
                </div>
              )}
            </StudioSection>
          ))}
        </div>
      )}
    </TabsContent>
  )
}
