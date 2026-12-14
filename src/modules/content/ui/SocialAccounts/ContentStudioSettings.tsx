import {
  SubTabs,
  SubTabsContent,
  SubTabsList,
  SubTabsTrigger,
} from '../../../../components/ui/sub-tabs'
import type { ContentStudioSection } from '../../../../hooks/useHashRoute'
import { withAgentCenterParams } from '../../../../lib/agentFeatureUrl'
import { SocialAccountsSettings } from './SocialAccountsSettings'

const CONTENT_STUDIO_SECTIONS: { id: ContentStudioSection; label: string }[] = [
  { id: 'social-accounts', label: 'Social accounts' },
]

/** Agent Center settings for Content Studio that apply across projects. */
export function ContentStudioSettings(props: { section?: ContentStudioSection }) {
  const section = props.section ?? 'social-accounts'
  return (
    <SubTabs
      value={section}
      onValueChange={(value) => {
        if (!CONTENT_STUDIO_SECTIONS.some((item) => item.id === value)) return
        window.location.hash = withAgentCenterParams(`#/settings/content-studio/${value}`)
      }}
      className='gap-4'
    >
      <SubTabsList className='h-auto w-full justify-start sm:w-fit'>
        {CONTENT_STUDIO_SECTIONS.map((item) => (
          <SubTabsTrigger key={item.id} value={item.id} className='px-3'>
            {item.label}
          </SubTabsTrigger>
        ))}
      </SubTabsList>
      <SubTabsContent value='social-accounts' className='flex flex-col gap-4'>
        <SocialAccountsSettings />
      </SubTabsContent>
    </SubTabs>
  )
}
