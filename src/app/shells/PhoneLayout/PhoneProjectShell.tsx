import { Suspense, useEffect, useState, type ReactNode } from 'react'
import useSWR from 'swr'
import {
  BarChart3Icon,
  CalendarClockIcon,
  BookOpenIcon,
  FolderIcon,
  GitBranchIcon,
  GlobeIcon,
  HandshakeIcon,
  ListChecksIcon,
  MessageCircleMoreIcon,
  PenLineIcon,
  SettingsIcon,
  TerminalIcon,
} from 'lucide-react'

import {
  readAgentChatParam,
  readAgentConversationParam,
} from '../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { gatewayScope } from '../../../utils/host/host/gatewayScope'
import { useHostCapabilities } from '../../../utils/host/host/hostCapabilities'
import { listHostProjects } from '../../../utils/host/host/hostProjects'
import { apiGet } from '../../../utils/api/api/api'
import type { ProjectPanelId, Route } from '../../routing/useHashRoute/useHashRoute'
import type { HostCapability } from '../../../schemas/hostCapabilities.schema'
import { MacOnlyNotice } from '../../../components/ui/Ui'
import { Skeleton } from '../../../components/ui/skeleton'
import { cn } from 'cn'
import { phoneScrollUnder } from './phoneInsets'
import { PhoneHeader, PhoneLayout, PhoneSections } from './PhoneLayout'

export type PhoneProjectSection = 'chat' | 'hq' | 'settings' | ProjectPanelId

const SECTIONS: {
  value: PhoneProjectSection
  label: string
  href: string
  icon: ReactNode
  capability?: HostCapability
}[] = [
  { value: 'chat', label: 'Chat', href: '#/', icon: <MessageCircleMoreIcon /> },
  {
    value: 'hq',
    label: 'HQ',
    href: '#/hq',
    icon: <BookOpenIcon />,
    capability: 'hq.read',
  },
  {
    value: 'browser',
    label: 'Browser',
    href: '#/panel/browser',
    icon: <GlobeIcon />,
  },
  {
    value: 'source-control',
    label: 'Source Control',
    href: '#/panel/source-control',
    icon: <GitBranchIcon />,
    capability: 'sourceControl.read',
  },
  {
    value: 'files',
    label: 'Files',
    href: '#/panel/files',
    icon: <FolderIcon />,
    capability: 'files.read',
  },
  {
    value: 'terminal',
    label: 'Terminal',
    href: '#/panel/terminal',
    icon: <TerminalIcon />,
  },
  {
    value: 'npm-scripts',
    label: 'Scripts',
    href: '#/panel/npm-scripts',
    icon: <ListChecksIcon />,
  },
  {
    value: 'analytics',
    label: 'Analytics',
    href: '#/panel/analytics',
    icon: <BarChart3Icon />,
    capability: 'hq.analytics',
  },
  {
    value: 'handoffs',
    label: 'Handoffs',
    href: '#/panel/handoffs',
    icon: <HandshakeIcon />,
  },
  {
    value: 'scheduled',
    label: 'Scheduled',
    href: '#/panel/scheduled',
    icon: <CalendarClockIcon />,
  },
  {
    value: 'content-studio',
    label: 'Content',
    href: '#/panel/content-studio',
    icon: <PenLineIcon />,
  },
  {
    value: 'settings',
    label: 'Settings',
    href: '#/agent-center/settings/general',
    icon: <SettingsIcon />,
    capability: 'projectConfig.read',
  },
]

/**
 * The project section a route belongs to on a phone, or null for other project
 * pages (a feature's detail). Features have no section of their own: as on
 * desktop, they are rows in the chat list (D-06).
 */
export function phoneProjectSection(route: Route): PhoneProjectSection | null {
  if (route.name === 'home' || route.name === 'workspace' || route.name === 'features')
    return 'chat'
  if (route.name === 'hq') return 'hq'
  if (route.name === 'project-panel') return route.panel
  if (route.name === 'agent-settings') return 'settings'
  return null
}

/** Whether the agents rail shows a chat (a conversation or a feature agent). */
function useRailChatOpen(): boolean {
  const read = (): boolean =>
    Boolean(readAgentConversationParam() ?? readAgentChatParam())
  const [open, setOpen] = useState(read)
  useEffect(() => {
    const sync = (): void => setOpen(read())
    window.addEventListener('hashchange', sync)
    window.addEventListener('popstate', sync)
    // The rail mounts first and may already have put a restored chat in the URL.
    sync()
    return () => {
      window.removeEventListener('hashchange', sync)
      window.removeEventListener('popstate', sync)
    }
  }, [])
  return open
}

/**
 * The open project's name: from the gateway's project list behind the phone
 * gateway, otherwise from the folder the project server reports.
 */
function useProjectName(): string | null {
  const scope = gatewayScope()
  const projectId = scope?.kind === 'project' ? scope.projectId : null
  const { data } = useSWR(['phone:project-name', projectId], () =>
    projectId
      ? listHostProjects().then(
          ({ projects }) => projects.find((project) => project.key === projectId)?.name,
        )
      : apiGet<{ root: string }>({ path: '/api/health' }).then(({ root }) =>
          root.split('/').filter(Boolean).at(-1),
        ),
  )
  return typeof data === 'string' ? data : null
}

/**
 * A project on a phone: its chat (the agents rail, full width, with features
 * among its rows) and HQ as sections, one at a time. An open chat fills the
 * screen.
 */
export function PhoneProjectShell(props: {
  section: PhoneProjectSection | null
  rail: ReactNode
  children: ReactNode
}) {
  const chatOpen = useRailChatOpen()
  const fullScreenChat = props.section === 'chat' && chatOpen
  const name = useProjectName()
  const capabilities = useHostCapabilities()
  const paired = gatewayScope()?.kind === 'project'
  const sections = paired
    ? SECTIONS.filter(
        (section) =>
          !section.capability || capabilities?.project.includes(section.capability),
      )
    : SECTIONS
  // The chat list scrolls itself under the bars (`phoneListColumn`).
  const scrollUnder = phoneScrollUnder(props.section !== 'chat')
  const unavailable =
    paired &&
    props.section !== null &&
    !sections.some((section) => section.value === props.section)
  return (
    <PhoneLayout tab='projects' hideNavigation={fullScreenChat}>
      {fullScreenChat ? null : (
        <PhoneHeader title={name ?? 'Project'}>
          <PhoneSections
            label='Project sections'
            value={props.section ?? ''}
            sections={sections}
            onValueChange={(value) => {
              window.location.hash =
                sections.find((section) => section.value === value)?.href ?? '#/'
            }}
          />
        </PhoneHeader>
      )}
      {props.section === 'chat' ? (
        <div className='flex min-h-0 flex-1 flex-col'>{props.rail}</div>
      ) : (
        <main
          {...scrollUnder}
          className={cn(
            'flex min-h-0 flex-1 flex-col overflow-y-auto overscroll-contain',
            scrollUnder.className,
          )}
        >
          <Suspense
            fallback={
              <div
                role='status'
                aria-label='Loading section'
                className='flex min-h-0 flex-1 flex-col gap-3 p-4'
              >
                <Skeleton className='h-10 w-full rounded-lg' />
                <Skeleton className='h-24 w-full rounded-xl' />
              </div>
            }
          >
            {unavailable ? (
              capabilities ? (
                <MacOnlyNotice className='m-4' />
              ) : (
                <div
                  role='status'
                  aria-label='Loading project access'
                  className='flex min-h-0 flex-1 flex-col gap-3 p-4'
                >
                  <Skeleton className='h-10 w-full rounded-lg' />
                  <Skeleton className='h-24 w-full rounded-xl' />
                </div>
              )
            ) : (
              props.children
            )}
          </Suspense>
        </main>
      )}
    </PhoneLayout>
  )
}
