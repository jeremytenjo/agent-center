import { Button } from '../../../../../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../../../../components/ui/dialog'
import { StudioConfirm, StudioError } from '../../StudioControls'
import { PreferenceForm, ProfileForm, StrategyForm } from '../../WritingForms'
import { ExampleForm } from '../../ExampleForm/ExampleForm'
import type { WritingStudioProps } from '../../WritingStudio'
import type { useWritingStudio } from '../useWritingStudio/useWritingStudio'

type DialogModel = Pick<
  ReturnType<typeof useWritingStudio>,
  'editor' | 'busy' | 'setConfirmation' | 'setEditor' | 'save' | 'error' | 'confirmation'
>

export function WritingStudioDialogs(props: {
  projects: WritingStudioProps['projects']
  model: DialogModel
}) {
  const { editor, busy, setConfirmation, setEditor, save, error, confirmation } =
    props.model
  return (
    <>
      <Dialog
        open={Boolean(editor)}
        onOpenChange={(openDialog) => {
          if (!openDialog && !busy)
            setConfirmation({
              title: 'Discard form changes?',
              message: 'Changes in this form will be lost.',
              action: 'Discard form',
              confirm: () => setEditor(undefined),
            })
        }}
      >
        <DialogContent className='max-h-[85vh] overflow-auto sm:max-w-xl'>
          <DialogHeader>
            <DialogTitle>
              {editor?.form.id ? 'Edit' : 'Create'}{' '}
              {editor?.form.kind === 'example'
                ? 'writing example'
                : editor?.form.kind === 'preference'
                  ? 'editorial preference'
                  : editor?.form.kind === 'strategy'
                    ? 'content strategy'
                    : editor?.form.scope === 'project-brand'
                      ? 'project brand profile'
                      : 'personal writing profile'}
            </DialogTitle>
            <DialogDescription>
              {editor?.target
                ? (props.projects.find((item) => item.projectId === editor.target)
                    ?.name ?? 'Selected project')
                : 'Current project'}
            </DialogDescription>
          </DialogHeader>
          {editor && (
            <form
              className='flex flex-col gap-3'
              onSubmit={(event) => {
                event.preventDefault()
                save()
              }}
            >
              {editor.form.kind === 'profile' && (
                <ProfileForm
                  value={editor.form.value}
                  brand={editor.form.scope === 'project-brand'}
                  onChange={(value) =>
                    setEditor({
                      ...editor,
                      form: {
                        ...editor.form,
                        kind: 'profile',
                        scope:
                          editor.form.kind === 'profile' ? editor.form.scope : 'personal',
                        value,
                      },
                    })
                  }
                />
              )}
              {editor.form.kind === 'strategy' && (
                <StrategyForm
                  value={editor.form.value}
                  onChange={(value) =>
                    setEditor({
                      ...editor,
                      form: { ...editor.form, kind: 'strategy', value },
                    })
                  }
                />
              )}
              {editor.form.kind === 'preference' && (
                <PreferenceForm
                  value={editor.form.value}
                  onChange={(value) =>
                    setEditor({
                      ...editor,
                      form: {
                        ...editor.form,
                        kind: 'preference',
                        scope:
                          editor.form.kind === 'preference'
                            ? editor.form.scope
                            : 'personal',
                        value,
                      },
                    })
                  }
                />
              )}
              {editor.form.kind === 'example' && (
                <ExampleForm
                  value={editor.form.value}
                  projects={props.projects}
                  personal={editor.form.profile.scope === 'personal'}
                  onChange={(value) => {
                    if (editor.form.kind === 'example')
                      setEditor({ ...editor, form: { ...editor.form, value } })
                  }}
                />
              )}
              <StudioError error={error} />
              <DialogFooter>
                <Button type='submit' disabled={busy}>
                  Save
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <StudioConfirm confirmation={confirmation} onClose={() => setConfirmation(null)} />
    </>
  )
}
