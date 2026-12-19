import { GlassTabs } from '../../../../../vendor/liquid-glass'
import { phoneHref, type ProjectTab } from '../phoneRoute/phoneRoute'

const TABS: readonly { value: ProjectTab; label: string }[] = [
  { value: 'conversations', label: 'Conversations' },
  { value: 'features', label: 'Features' },
  { value: 'hq', label: 'HQ' },
]

/** Switches a project between its conversations, its features and its HQ. */
export function PhoneProjectTabs(props: { projectId: string; tab: ProjectTab }) {
  return (
    <div className='px-3 pt-3'>
      <GlassTabs
        aria-label='Project sections'
        options={TABS}
        value={props.tab}
        size='md'
        className='w-full [&_[role=radio]]:flex-1'
        onValueChange={(value) => {
          window.location.hash = phoneHref({
            name: 'project',
            projectId: props.projectId,
            tab: value,
          })
        }}
      />
    </div>
  )
}
