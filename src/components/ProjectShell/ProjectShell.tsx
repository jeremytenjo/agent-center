import type { ReactNode } from 'react'
import { BotIcon } from 'lucide-react'

import { AgentSidebar } from '../../pages/AgentCenterPage/AgentCenterPage'
import { useAgentRailOpen } from '../../hooks/useAgentRailOpen/useAgentRailOpen'
import { useSetupAssistantVisibility } from '../../hooks/useSetupAssistantVisibility/useSetupAssistantVisibility'
import { useSetupConversationBootstrap } from '../../hooks/useSetupConversationBootstrap/useSetupConversationBootstrap'
import { useActiveWorkspaceId } from '../../lib/workspaceScope/workspaceScope'
import { useWorkspaces } from '../../lib/workspaceServers'
import { cn } from '../../lib/utils'

/**
 * The project-wide shell: the agents rail (including the built-in setup
 * assistant conversation) on the left, full height, and the page content to its
 * right. Every desktop project page uses it so agents stay reachable without
 * opening the workspace.
 */
export function ProjectShell(props: {
  header?: ReactNode
  children: ReactNode
  scroll?: boolean
  onCreateFeature?: () => void
}) {
  const agents = useAgentRailOpen()
  const visibility = useSetupAssistantVisibility()
  const setup = useSetupConversationBootstrap()
  const workspaceId = useActiveWorkspaceId()
  const { data: workspaces } = useWorkspaces()
  const activeWorkspace = (workspaces?.workspaces ?? []).find((workspace) =>
    workspaceId === 'main' ? workspace.main : workspace.id === workspaceId,
  )
  const workspaceFeatureId = activeWorkspace?.branch?.match(
    /^fm\/([a-z0-9-]+)\/feature$/,
  )?.[1]
  const autoOpenConversationId =
    visibility.visible &&
    setup.conversationId &&
    (setup.needsSetup || setup.needsProvider)
      ? setup.conversationId
      : null
  return (
    <div className='flex h-screen min-h-0 overflow-hidden bg-background text-foreground'>
      {agents.open ? (
        <AgentSidebar
          autoOpenConversationId={autoOpenConversationId}
          hideSetupBanner
          onCreateFeature={props.onCreateFeature}
          workspace={
            activeWorkspace
              ? {
                  projectName: workspaces?.name ?? 'Project',
                  name: activeWorkspace.name,
                  id: workspaceId,
                  branch: activeWorkspace.branch ?? null,
                  featureId: workspaceFeatureId ?? null,
                  onProjects: () => {
                    window.location.hash = '#/projects'
                  },
                  onProject: () => {
                    window.location.hash = '#/'
                  },
                }
              : undefined
          }
        />
      ) : (
        <button
          type='button'
          onClick={agents.toggle}
          aria-label='Show agents'
          title='Show agents (⌘B)'
          className='flex w-7 shrink-0 items-center justify-center border-r border-border bg-muted/20 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none'
        >
          <BotIcon aria-hidden='true' className='size-4' />
        </button>
      )}
      <div className='flex min-h-0 min-w-0 flex-1 flex-col'>
        {props.header}
        <div
          {...(props.scroll ? { 'data-project-scroll': '' } : {})}
          className={cn(
            'flex min-h-0 min-w-0 flex-1 flex-col',
            props.scroll ? 'overflow-y-auto overscroll-contain' : undefined,
          )}
        >
          {props.children}
        </div>
      </div>
    </div>
  )
}
