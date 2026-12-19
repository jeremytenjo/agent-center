import { BookOpenIcon, LayersIcon, MessageSquareIcon } from 'lucide-react'

import { phoneHref, type ProjectTab } from '../phoneRoute/phoneRoute'
import { PhoneSectionTabs } from '../PhoneSectionTabs/PhoneSectionTabs'

const TABS = [
  {
    value: 'conversations' as const,
    label: 'Chat',
    'aria-label': 'Conversations',
    icon: <MessageSquareIcon />,
  },
  {
    value: 'features' as const,
    label: 'Features',
    'aria-label': 'Features',
    icon: <LayersIcon />,
  },
  {
    value: 'hq' as const,
    label: 'HQ',
    'aria-label': 'HQ',
    icon: <BookOpenIcon />,
  },
] as const

/** Switches a project between its conversations, its features and its HQ. */
export function PhoneProjectTabs(props: { projectId: string; tab: ProjectTab }) {
  return (
    <PhoneSectionTabs
      ariaLabel='Project sections'
      options={TABS}
      value={props.tab}
      onValueChange={(value) => {
        window.location.hash = phoneHref({
          name: 'project',
          projectId: props.projectId,
          tab: value,
        })
      }}
    />
  )
}
