import { BookOpenIcon, LayersIcon, MessageSquareIcon } from 'lucide-react'

import { phoneHref, type ProjectTab } from '../phoneRoute/phoneRoute'
import { PhoneSectionTabs } from '../PhoneSectionTabs/PhoneSectionTabs'
import { preloadPhoneEndpoint } from '../utils/phoneSwr/phoneSwr'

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
    <div
      onPointerDown={(event) => {
        const target = event.target instanceof Element ? event.target : null
        const label = target?.closest('[role=radio]')?.getAttribute('aria-label')
        if (label === 'Features')
          preloadPhoneEndpoint({ scope: props.projectId, path: '/api/features' })
        else if (label === 'HQ') {
          preloadPhoneEndpoint({ scope: props.projectId, path: '/api/hq/pages' })
          preloadPhoneEndpoint({ scope: props.projectId, path: '/api/hq/entries' })
        } else if (label === 'Conversations')
          preloadPhoneEndpoint({
            scope: props.projectId,
            path: '/api/agent-conversations',
          })
      }}
    >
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
    </div>
  )
}
