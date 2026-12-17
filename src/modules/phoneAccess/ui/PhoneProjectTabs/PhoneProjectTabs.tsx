import { Tabs, TabsList, TabsTrigger } from '../../../../components/ui/tabs'
import { phoneHref, type ProjectTab } from '../phoneRoute/phoneRoute'

/** Switches a project between its conversations and its features. */
export function PhoneProjectTabs(props: { projectId: string; tab: ProjectTab }) {
  return (
    <Tabs
      value={props.tab}
      onValueChange={(value) => {
        window.location.hash = phoneHref({
          name: 'project',
          projectId: props.projectId,
          tab: value === 'features' ? 'features' : 'conversations',
        })
      }}
      className='px-3 pt-3'
    >
      <TabsList className='w-full'>
        <TabsTrigger value='conversations' className='flex-1'>
          Conversations
        </TabsTrigger>
        <TabsTrigger value='features' className='flex-1'>
          Features
        </TabsTrigger>
      </TabsList>
    </Tabs>
  )
}
