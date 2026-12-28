import {
  PanelTabList,
  PanelTabTrigger,
} from '../../../../components/ui/PanelTab/PanelTab'
import { Tabs, TabsContent } from '../../../../components/ui/tabs'
import type { ContentStudioSection } from '../../../../app/routing/useHashRoute/useHashRoute'
import { withAgentCenterParams } from '../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { PortfolioSettings } from './PortfolioSettings'
import { SchedulingSettings } from './SchedulingSettings'
import { SocialAccountsSettings } from './SocialAccountsSettings'
import { VideoStyleSettings } from './VideoStyleSettings'
import { WritingStyleSettings } from './WritingStyleSettings'

const CONTENT_STUDIO_SECTIONS: { id: ContentStudioSection; label: string }[] = [
  { id: 'social-accounts', label: 'Social Accounts' },
  { id: 'portfolio', label: 'Portfolio' },
  { id: 'scheduling', label: 'Scheduling' },
  { id: 'writing-style', label: 'Writing Style' },
  { id: 'video-style', label: 'Video Style' },
]

/** Agent Center settings for Content Studio that apply across projects. */
export function ContentStudioSettings(props: {
  section?: ContentStudioSection
  onSectionChange?: (section: ContentStudioSection) => void
}) {
  const section = props.section ?? 'social-accounts'
  return (
    <Tabs
      value={section}
      onValueChange={(value) => {
        if (!CONTENT_STUDIO_SECTIONS.some((item) => item.id === value)) return
        if (props.onSectionChange) {
          props.onSectionChange(value as ContentStudioSection)
          return
        }
        window.location.hash = withAgentCenterParams(`#/settings/content-studio/${value}`)
      }}
      className='gap-4'
    >
      <PanelTabList animated aria-label='Content Studio settings'>
        {CONTENT_STUDIO_SECTIONS.map((item) => (
          <PanelTabTrigger key={item.id} value={item.id} className='px-2.5'>
            {item.label}
          </PanelTabTrigger>
        ))}
      </PanelTabList>
      <TabsContent value='social-accounts' className='flex flex-col gap-4'>
        <SocialAccountsSettings />
      </TabsContent>
      <TabsContent value='portfolio' className='flex flex-col gap-4'>
        <PortfolioSettings />
      </TabsContent>
      <TabsContent value='scheduling' className='flex flex-col gap-4'>
        <SchedulingSettings />
      </TabsContent>
      <TabsContent value='writing-style' className='flex flex-col gap-4'>
        <WritingStyleSettings scope='global' />
      </TabsContent>
      <TabsContent value='video-style' className='flex flex-col gap-4'>
        <VideoStyleSettings scope='global' />
      </TabsContent>
    </Tabs>
  )
}
