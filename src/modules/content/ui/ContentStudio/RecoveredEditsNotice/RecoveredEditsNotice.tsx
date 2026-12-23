import { Button } from '../../../../../components/ui/button'
import { Textarea } from '../../../../../components/ui/textarea'
import { StudioSection, type StudioConfirmation } from '../StudioControls'
import type { useContentRecovery } from '../useContentRecovery/useContentRecovery'

type RecoveredDraft = NonNullable<ReturnType<typeof useContentRecovery>['recovered']>

/** Offers edits saved by an earlier session, comparing them first when the file changed since. */
export function RecoveredEditsNotice(props: {
  recovered: RecoveredDraft
  currentBody: string
  busy: boolean
  onRestore: () => void
  onDiscard: () => void
  onConfirm: (confirmation: StudioConfirmation) => void
}) {
  return (
    <div className='flex flex-col gap-2 border-b p-3'>
      <p className='font-medium'>Unsaved edits from an earlier session</p>
      {props.recovered.conflict && (
        <StudioSection title='Compare recovered Markdown'>
          <p className='text-muted-foreground'>
            The repository changed. Review these edits before applying them to the current
            version.
          </p>
          <Textarea
            readOnly
            aria-label='Recovered Markdown'
            value={props.recovered.draft.body ?? ''}
          />
          <Textarea readOnly aria-label='Current Markdown' value={props.currentBody} />
        </StudioSection>
      )}
      <div className='flex flex-wrap gap-2'>
        <Button
          size='sm'
          variant='outline'
          disabled={props.busy}
          onClick={() => {
            if (props.recovered.conflict)
              props.onConfirm({
                title: 'Apply recovered edits to the current entry?',
                message:
                  'The recovered Markdown and changed fields will replace their current values if you save.',
                action: 'Apply edits for review',
                confirm: props.onRestore,
              })
            else props.onRestore()
          }}
        >
          {props.recovered.conflict ? 'Apply edits for review' : 'Restore edits'}
        </Button>
        <Button size='sm' variant='ghost' onClick={props.onDiscard}>
          Discard recovered edits
        </Button>
      </div>
    </div>
  )
}
