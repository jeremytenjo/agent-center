import { Button } from '../../../../../components/ui/button'
import { Textarea } from '../../../../../components/ui/textarea'
import type { StudioEntry } from '../studioApi'
import { StudioError, StudioSection, type StudioConfirmation } from '../StudioControls'

/** A failed write, a load error or a newer revision on disk, with the ways to resolve it. */
export function ContentConflictNotice(props: {
  /** The failure to show; without one the notice explains the revision conflict. */
  error: unknown
  busy: boolean
  conflict: boolean
  latest: StudioEntry | undefined
  onReload: () => void
  onKeepEdits: () => void
  onConfirm: (confirmation: StudioConfirmation) => void
}) {
  return (
    <div className='flex shrink-0 flex-col gap-2 border-b p-3'>
      <StudioError
        error={
          props.error ??
          'This entry changed on disk. Compare the current Markdown and review your changes before saving.'
        }
      />
      <div className='flex flex-wrap gap-2'>
        <Button
          size='sm'
          variant='outline'
          disabled={props.busy}
          onClick={props.onReload}
        >
          Reload from disk
        </Button>
        {props.conflict && props.latest && (
          <Button
            size='sm'
            variant='outline'
            onClick={() =>
              props.onConfirm({
                title: 'Apply your edits over the newer revision?',
                message:
                  'Your changed fields and any edited Markdown will override the same fields on disk when you next save. Review both versions first.',
                action: 'Keep my edits',
                confirm: props.onKeepEdits,
              })
            }
          >
            Keep my edits for review
          </Button>
        )}
      </div>
      {props.conflict && props.latest && (
        <StudioSection title='Current file on disk'>
          <p>
            {props.latest.metadata.title} · {props.latest.metadata.status}
          </p>
          <Textarea
            readOnly
            aria-label='Current Markdown on disk'
            value={props.latest.body}
          />
        </StudioSection>
      )}
    </div>
  )
}
