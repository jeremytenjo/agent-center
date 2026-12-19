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
    <div className='border-b border-border/60 bg-background/95 px-3 py-2 backdrop-blur-md'>
      <GlassTabs
        aria-label='Project sections'
        options={TABS}
        value={props.tab}
        size='lg'
        className='w-full [&_[role=radio]]:h-10 [&_[role=radio]]:flex-1 [&_[role=radio]]:px-2 [&_[role=radio]]:text-[13px] [&_[role=radio]]:touch-manipulation'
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
