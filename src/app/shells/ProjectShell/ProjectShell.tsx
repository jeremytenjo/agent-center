import { createContext, useContext, useEffect, type ReactNode } from 'react'

import { AgentRailRevealHandle } from '../../../modules/conversations/ui/AgentRailRevealHandle/AgentRailRevealHandle'
import { AgentSidebar } from '../../../pages/AgentCenterPage/AgentSidebar/AgentSidebar'
import { ProjectRightSidebar } from '../ProjectRightSidebar/ProjectRightSidebar'
import { useAgentRailOpen } from '../../../modules/conversations/lib/useAgentRailOpen/useAgentRailOpen'
import {
  chatViewWindowWidth,
  useChatView,
} from '../../../utils/host/useChatView/useChatView'
import { useSetupConversationBootstrap } from '../../../modules/projectSetup/lib/useSetupConversationBootstrap/useSetupConversationBootstrap'
import { useActiveWorkspaceId } from '../../../modules/workspace/lib/workspaceScope/workspaceScope'
import { useWorkspaces } from '../../../modules/workspace/lib/workspaceServers/workspaceServers'
import { cn } from 'cn'
import { desktopBridge } from '../../../utils/host/host/host'
import { useAgentCenterBrowserLinks } from '../../../utils/navigation/useAgentCenterBrowserLinks/useAgentCenterBrowserLinks'
import { openWorkspaceBrowser } from '../../../modules/workspace/lib/workspaceBrowser/workspaceBrowser'

const SetupConversation = createContext<string | null>(null)

export function useProjectSetupConversation() {
  return useContext(SetupConversation)
}

/**
 * The project-wide shell: the agents rail (including the built-in setup
 * assistant conversation) on the left, full height, and the page content to its
 * right. Every desktop project page uses it so agents stay reachable without
 * opening the workspace. In Chat View the rail fills the window and the
 * header and page content stay mounted but hidden.
 */
export function ProjectShell(props: {
  header?: ReactNode
  children: ReactNode
  scroll?: boolean
  onCreateFeature?: () => void
}) {
  const agents = useAgentRailOpen()
  const chatView = useChatView()
  useAgentCenterBrowserLinks({ open: openWorkspaceBrowser })
  useEffect(() => {
    // The window narrows to the rail's width, so the rail fills it. Leaving the
    // view restores the window's previous frame.
    const bridge = desktopBridge()
    void bridge
      ?.setChatView?.(
        chatView.enabled
          ? { enabled: true, width: chatViewWindowWidth() }
          : { enabled: false },
      )
      .catch(() => undefined)
  }, [chatView.enabled])
  const setup = useSetupConversationBootstrap()
  const workspaceId = useActiveWorkspaceId()
  const { data: workspaces } = useWorkspaces()
  const activeWorkspace = (workspaces?.workspaces ?? []).find((workspace) =>
    workspaceId === 'main' ? workspace.main : workspace.id === workspaceId,
  )
  const workspaceFeatureId = activeWorkspace?.branch?.match(
    /^ac\/([a-z0-9-]+)\/feature$/,
  )?.[1]
  const autoOpenConversationId =
    setup.conversationId && (setup.needsSetup || setup.needsProvider)
      ? setup.conversationId
      : null
  return (
    <div className='flex h-screen min-h-0 overflow-hidden bg-background text-foreground'>
      {agents.open || chatView.enabled ? (
        <AgentSidebar
          docked={chatView.enabled}
          chatView={chatView}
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
        <AgentRailRevealHandle />
      )}
      <div
        // The hidden attribute keeps the workspace mounted, so its panels and
        // previews survive while Chat View is on.
        hidden={chatView.enabled}
        className='flex min-h-0 min-w-0 flex-1 flex-col'
      >
        {props.header}
        <main
          {...(props.scroll ? { 'data-project-scroll': '' } : {})}
          className={cn(
            'flex min-h-0 min-w-0 flex-1 flex-col',
            props.scroll ? 'overflow-y-auto overscroll-contain' : undefined,
          )}
        >
          <h1 className='sr-only'>{workspaces?.name ?? 'Project'}</h1>
          <SetupConversation.Provider value={setup.conversationId}>
            {props.children}
          </SetupConversation.Provider>
        </main>
      </div>
      {chatView.enabled ? null : <ProjectRightSidebar />}
    </div>
  )
}
