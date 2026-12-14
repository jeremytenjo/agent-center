import { useState } from 'react'
import { ArrowLeftIcon } from 'lucide-react'
import { Button } from '../../../../../components/ui/button'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '../../../../../components/ui/tabs'
import type { StudioProject } from '../studioApi'
import type { GenerationTarget } from '../ContentGeneration'
import { DevelopmentContext } from '../DevelopmentContext'
import { ContentConversations } from '../ContentConversations'
import { WritingStudio } from '../WritingStudio'
import { PublishingAccounts } from '../Publishing/PublishingAccounts'
import { StudioSubsection } from '../StudioSectionBar/StudioSectionBar'

const sections = [
  { id: 'sources', label: 'Sources' },
  { id: 'writing', label: 'Writing Settings' },
  { id: 'publishing', label: 'Publishing Accounts' },
]

/** Content Studio Settings: sources, writing settings and publishing accounts. */
export function StudioSettings(props: {
  active: boolean
  projectId?: string
  projects: StudioProject[]
  onBack: () => void
  onGenerate: (target: GenerationTarget) => void
}) {
  const [section, setSection] = useState('sources')
  const [sourceView, setSourceView] = useState('knowledge')
  const [writingView, setWritingView] = useState('profiles')
  const view =
    section === 'sources' ? sourceView : section === 'writing' ? writingView : section
  const shown = (value: string) => props.active && view === value
  return (
    <div className='flex h-full min-h-0 flex-col'>
      <div className='flex shrink-0 items-center gap-2 border-b px-4 py-2 @xl:px-6'>
        <Button
          size='icon-sm'
          variant='ghost'
          onClick={props.onBack}
          aria-label='Back to posts'
        >
          <ArrowLeftIcon />
        </Button>
        <h2 className='text-base font-semibold'>Content Studio Settings</h2>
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
        <StudioSubsection
          section='sources'
          label='Source type'
          options={[
            ['knowledge', 'Development Context'],
            ['conversations', 'Conversations'],
          ]}
          active={section === 'sources'}
          value={sourceView}
          onChange={setSourceView}
        >
          <TabsContent
            value='knowledge'
            forceMount
            hidden={view !== 'knowledge'}
            className='min-h-0 overflow-auto data-[state=inactive]:hidden'
          >
            <DevelopmentContext
              active={shown('knowledge')}
              currentProjectId={props.projectId}
              projects={props.projects}
              onGenerate={(context) =>
                props.onGenerate({
                  projectId: context.projectId,
                  sources: { contextIds: [context.id] },
                })
              }
            />
          </TabsContent>
          <TabsContent value='conversations' className='min-h-0 overflow-auto'>
            <ContentConversations
              active={shown('conversations')}
              currentProjectId={props.projectId}
              projects={props.projects}
            />
          </TabsContent>
        </StudioSubsection>
        <StudioSubsection
          section='writing'
          label='Writing settings type'
          options={[
            ['profiles', 'Writing Profiles'],
            ['strategies', 'Content Strategies'],
          ]}
          active={section === 'writing'}
          value={writingView}
          onChange={setWritingView}
        >
          {(['profiles', 'strategies'] as const).map((mode) => (
            <TabsContent
              key={mode}
              value={mode}
              forceMount
              hidden={view !== mode}
              className='min-h-0 overflow-auto data-[state=inactive]:hidden'
            >
              <WritingStudio
                mode={mode}
                active={shown(mode)}
                projectId={props.projectId}
                projects={props.projects}
              />
            </TabsContent>
          ))}
        </StudioSubsection>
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
