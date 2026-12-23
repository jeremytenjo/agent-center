import { Button } from '../../../../../components/ui/button'
import { Badge } from '../../../../../components/ui/badge'
import { FileTextIcon } from 'lucide-react'
import { WritingStudioListSkeleton } from '../WritingStudioSkeleton/WritingStudioSkeleton'
import { EmptyState } from '../../../../../components/ui/Ui'
import { TabsContent } from '../../../../../components/ui/tabs'
import { StudioError, StudioSelect } from '../StudioControls'
import type { WritingStudioModel } from '../WritingStudioModel/useWritingStudio/useWritingStudio'

/** A profile's writing examples. */
export function WritingExamplesTab(props: { writingStudio: WritingStudioModel }) {
  const {
    setOffset,
    busy,
    pageNavigation,
    setConfirmation,
    change,
    open,
    profileId,
    setProfileId,
    profileOptions,
    chosenProfile,
    exampleProfiles,
    examples,
    editExample,
  } = props.writingStudio
  return (
    <TabsContent value='examples' className='flex flex-col gap-3'>
      <div className='flex flex-wrap items-end gap-2'>
        <div className='w-60'>
          <StudioSelect
            label='Writing profile'
            value={profileId}
            onChange={(value) => {
              setProfileId(value)
              setOffset(0)
            }}
            options={profileOptions}
          />
        </div>
        <Button
          size='sm'
          disabled={!chosenProfile || busy}
          onClick={() =>
            chosenProfile &&
            open({
              kind: 'example',
              profile: chosenProfile,
              value: {
                title: '',
                text: '',
                format: 'article',
                classification: 'user-authored',
                audience: [],
                tags: [],
                notes: '',
                likes: [],
                dislikes: [],
              },
            })
          }
        >
          Add writing example
        </Button>
      </div>
      <StudioError error={exampleProfiles.error ?? examples.error} />
      {examples.isLoading && <WritingStudioListSkeleton kind='examples' />}
      {(!chosenProfile || (examples.data && !examples.data.examples.length)) && (
        <EmptyState
          icon={<FileTextIcon />}
          title={chosenProfile ? 'No writing examples' : 'Select a writing profile'}
          body='Paste your writing or import a text file. Add attribution for external inspiration.'
        />
      )}
      {examples.data?.examples.map((item) => (
        <div key={item.id} className='flex flex-wrap items-center gap-2 border-b pb-2'>
          <Button size='sm' variant='ghost' onClick={() => editExample(item.id)}>
            {item.title}
          </Button>
          <Badge variant='outline'>
            {item.classification === 'user-authored'
              ? 'My writing'
              : 'External inspiration'}
          </Badge>
          <span className='text-xs text-muted-foreground'>
            {item.originalAuthor} {item.format}
          </span>
          <Button
            size='xs'
            variant='outline'
            className='ml-auto'
            disabled={busy}
            onClick={() =>
              setConfirmation({
                title: 'Delete writing example?',
                message:
                  'This example will be removed from the writing profile and its historical versions.',
                action: 'Delete example',
                confirm: () =>
                  change(
                    'example.delete',
                    { profileId, id: item.id, confirm: true },
                    'Example deleted.',
                  ),
              })
            }
          >
            Delete example
          </Button>
        </div>
      ))}
      {pageNavigation(examples.data?.examples.length ?? 0)}
    </TabsContent>
  )
}
