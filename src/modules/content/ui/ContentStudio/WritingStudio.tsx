import { WritingStudioDialogs } from './WritingStudioModel/WritingStudioDialogs/WritingStudioDialogs'
import { Tabs, TabsList, TabsTrigger } from '../../../../components/ui/tabs'
import { StudioError, StudioSelect } from './StudioControls'
import { type StudioProject } from './studioApi'
import { sections } from './WritingStudioModel/writingStudioTypes'
import { useWritingStudio } from './WritingStudioModel/useWritingStudio/useWritingStudio'
import { WritingProfilesTab } from './WritingProfilesTab/WritingProfilesTab'
import { WritingExamplesTab } from './WritingExamplesTab/WritingExamplesTab'
import { WritingPreferencesTab } from './WritingPreferencesTab/WritingPreferencesTab'
import { WritingFeedbackTab } from './WritingFeedbackTab/WritingFeedbackTab'
import { ContentStrategiesTab } from './ContentStrategiesTab/ContentStrategiesTab'

export type WritingStudioProps = {
  mode: 'profiles' | 'strategies'
  active: boolean
  projectId?: string
  projects: StudioProject[]
}

export function WritingStudio(props: WritingStudioProps) {
  const writingStudio = useWritingStudio(props)
  const {
    isStrategies,
    editor,
    error,
    notice,
    section,
    setSection,
    setOffset,
    setSelected,
    setError,
    archived,
    setArchived,
  } = writingStudio

  return (
    <div className='flex flex-col gap-3 p-3'>
      <h2 className='font-medium'>
        {isStrategies ? 'Content Strategies' : 'Writing Profiles'}
      </h2>
      <StudioError error={editor ? undefined : error} />
      {notice && (
        <p className='text-xs text-muted-foreground' role='status'>
          {notice}
        </p>
      )}
      <Tabs
        value={isStrategies ? 'strategies' : section}
        onValueChange={(value) => {
          setSection(value)
          setOffset(0)
          setSelected(undefined)
          setError(undefined)
        }}
      >
        {!isStrategies && (
          <div className='overflow-x-auto'>
            <TabsList variant='line' aria-label='Writing management'>
              {sections.map((item) => (
                <TabsTrigger key={item.id} value={item.id}>
                  {item.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
        )}
        {(isStrategies || section === 'profiles' || section === 'preferences') && (
          <div className='w-44'>
            <StudioSelect
              label='Visibility'
              value={archived ? 'all' : 'active'}
              onChange={(value) => {
                setArchived(value === 'all')
                setOffset(0)
              }}
              options={[
                { value: 'active', label: 'Active' },
                { value: 'all', label: 'Include archived' },
              ]}
            />
          </div>
        )}
        <WritingProfilesTab writingStudio={writingStudio} projectId={props.projectId} />
        <WritingExamplesTab writingStudio={writingStudio} />
        <WritingPreferencesTab
          writingStudio={writingStudio}
          projectId={props.projectId}
        />
        <WritingFeedbackTab writingStudio={writingStudio} />
        <ContentStrategiesTab writingStudio={writingStudio} />
      </Tabs>
      <WritingStudioDialogs projects={props.projects} model={writingStudio} />
    </div>
  )
}
