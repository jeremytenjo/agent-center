import { useState } from 'react'
import { BackTitleButton } from '../../../../../components/ui/BackTitleButton/BackTitleButton'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../../../../../components/ui/tabs'
import type { StudioProject } from '../studioApi'
import { ContentConversations } from '../ContentConversations'
import { PublishingAccounts } from '../Publishing/PublishingAccounts'
import { VideoStyleSettings } from '../../SocialAccounts/VideoStyleSettings'
import { SchedulingSettings } from '../../SocialAccounts/SchedulingSettings'
import { WritingStyleSettings } from '../../SocialAccounts/WritingStyleSettings'

const sections = [
  { id: 'publishing', label: 'Publishing Accounts' },
  { id: 'sources', label: 'Sources' },
  { id: 'writing', label: 'Writing Style' },
  { id: 'video', label: 'Video Style' },
  { id: 'scheduling', label: 'Scheduling' },
]

/** Content Studio Settings: publishing accounts, sources, writing and video styles, and scheduling. */
export function StudioSettings(props: {
  active: boolean
  projectId?: string
  projects: StudioProject[]
  onBack: () => void
}) {
  const [section, setSection] = useState('publishing')
  const shown = (value: string) => props.active && section === value
  return (
    <div className='flex h-full min-h-0 flex-col'>
      <div className='flex shrink-0 items-center gap-2 border-b px-4 py-2 @xl:px-6'>
        <BackTitleButton
          heading='h2'
          backLabel='Back to posts'
          title='Content Studio Settings'
          titleClassName='text-base font-semibold'
          onBack={props.onBack}
        />
      </div>
      <Tabs value={section} onValueChange={setSection} className='min-h-0 flex-1 gap-0'>
        <div className='shrink-0 overflow-x-auto border-b px-4 py-2 @xl:px-6'>
          <TabsList variant='pill' aria-label='Content Studio Settings sections'>
            {sections.map((item) => (
              <TabsTrigger key={item.id} value={item.id} className='px-3'>
                {item.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        <TabsContent value='sources' className='min-h-0 overflow-auto'>
          <ContentConversations
            active={shown('sources')}
            currentProjectId={props.projectId}
            projects={props.projects}
          />
        </TabsContent>
        <TabsContent value='writing' className='min-h-0 overflow-auto p-4 @xl:p-6'>
          <div className='mx-auto max-w-3xl'>
            <WritingStyleSettings
              scope='project'
              projectId={props.projectId}
              active={shown('writing')}
            />
          </div>
        </TabsContent>
        <TabsContent value='video' className='min-h-0 overflow-auto p-4 @xl:p-6'>
          <div className='mx-auto max-w-3xl'>
            <VideoStyleSettings
              scope='project'
              projectId={props.projectId}
              active={shown('video')}
            />
          </div>
        </TabsContent>
        <TabsContent value='scheduling' className='min-h-0 overflow-auto p-4 @xl:p-6'>
          <div className='mx-auto max-w-3xl'>
            {shown('scheduling') ? (
              <SchedulingSettings projectId={props.projectId} />
            ) : null}
          </div>
        </TabsContent>
        <TabsContent value='publishing' className='min-h-0 overflow-auto'>
          <div className='mx-auto flex w-full max-w-4xl flex-col gap-4 p-4 @xl:p-6'>
            <PublishingAccounts
              active={shown('publishing')}
              projectId={props.projectId}
            />
          </div>
        </TabsContent>
      </Tabs>
    </div>
  )
}
