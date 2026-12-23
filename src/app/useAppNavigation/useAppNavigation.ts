import type { PreviewTarget } from '../../modules/workspace/ui/PreviewWorkspace/PreviewWorkspace'
import { useEffect, useState } from 'react'
import type { WorkspaceTabPanelId } from '../shells/CommandBar/CommandBar'
import { useGlobalShortcuts } from '../../utils/navigation/useGlobalShortcuts/useGlobalShortcuts'
import { useHashRoute, isGlobalRoute } from '../routing/useHashRoute/useHashRoute'
import {
  withAgentCenterParams,
  writeAgentCenterParams,
  writeAgentConversationParam,
  writeStoredAgentConversation,
} from '../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import {
  openAgentRail,
  toggleAgentRail,
} from '../../modules/conversations/lib/useAgentRailOpen/useAgentRailOpen'
import { requestComposerFocus } from '../../modules/conversations/lib/composerFocus/composerFocus'
import { resolveMainAppUrl } from '../../utils/navigation/mainAppUrl/mainAppUrl'
import { NEW_FEATURE_EVENT } from '../../utils/features/newFeatureEvent/newFeatureEvent'
import { apiPost } from '../../utils/api/api/api'
import { desktopBridge } from '../../utils/host/host/host'
import { gatewayRedirect } from '../../utils/host/host/gatewayScope'
import {
  useHostCapabilities,
  useHostCapability,
} from '../../utils/host/host/hostCapabilities'
import { usePhoneLayout } from '../../utils/host/host/usePhoneLayout'
function useRouteRedirects({
  route,
}: {
  route: ReturnType<typeof useHashRoute>['route']
}) {
  const globalRoute = isGlobalRoute(route)
  // Behind the phone gateway each page talks to one server, so a route that
  // belongs to the other one moves there.
  const gatewayMove = gatewayRedirect({ global: globalRoute, hash: window.location.hash })
  useEffect(() => {
    if (gatewayMove) window.location.replace(gatewayMove)
  }, [gatewayMove])
  // Without a feature's plan (behind the phone gateway) a feature opens its
  // agents in the chat, where its task progress shows.
  const featureDetail = useHostCapability('features.detail')
  const capabilitiesKnown = useHostCapabilities() !== undefined
  const featureFallback =
    capabilitiesKnown && !featureDetail && route.name === 'feature'
      ? `#/?agentFeature=${encodeURIComponent(route.featureId)}`
      : null
  useEffect(() => {
    if (featureFallback) window.location.replace(featureFallback)
  }, [featureFallback])
  useEffect(() => {
    if (route.name !== 'agent-settings') return
    const settingsHash = withAgentCenterParams(`#/agent-center/settings/${route.tab}`)
    if (window.location.hash !== settingsHash)
      window.history.replaceState(null, '', settingsHash)
  }, [route])

  return { gatewayMove, featureFallback, capabilitiesKnown }
}
export function useAppNavigation() {
  const { route, navigate } = useHashRoute()
  const { gatewayMove, featureFallback, capabilitiesKnown } = useRouteRedirects({ route })

  const phone = usePhoneLayout()
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null)
  const [previewRequest, setPreviewRequest] = useState(0)
  const [previewOpen, setPreviewOpen] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [agentsOpen, setAgentsOpen] = useState(true)
  const [createFeatureOpen, setCreateFeatureOpen] = useState(false)
  const [commandBarOpen, setCommandBarOpen] = useState(false)
  const mainAppUrl = resolveMainAppUrl({ configured: import.meta.env.VITE_APP_URL }).url
  useEffect(() => {
    setPreviewOpen(false)
  }, [route])

  useEffect(() => {
    const open = (): void => setCreateFeatureOpen(true)
    window.addEventListener(NEW_FEATURE_EVENT, open)
    return () => window.removeEventListener(NEW_FEATURE_EVENT, open)
  }, [])

  // The project page owns the features list in the desktop app. Keep old
  // agent-center links working by sending them to that page.
  useEffect(() => {
    if (desktopBridge() && route.name === 'features') navigate({ to: '#/' })
  }, [navigate, route.name])

  useEffect(() => {
    const open = (event: Event): void => {
      setPreviewTarget((event as CustomEvent<PreviewTarget>).detail)
      setPreviewRequest((value) => value + 1)
      setPreviewOpen(true)
    }
    window.addEventListener('agent-center:open-preview', open)
    return () => window.removeEventListener('agent-center:open-preview', open)
  }, [])

  const refresh = (): void => setRefreshKey((value) => value + 1)
  const goHome = (): void => {
    setPreviewOpen(false)
    navigate({ to: '#/' })
  }
  const toggleAgents = (): void => {
    setAgentsOpen((open) => !open)
    toggleAgentRail()
  }
  const focusWorkspaceTab = (panelId: WorkspaceTabPanelId): void => {
    setPreviewOpen(false)
    if (panelId === 'content-studio' && !desktopBridge()) {
      navigate({ to: '#/workspace?studio=active' })
      return
    }
    if (isGlobalRoute(route)) {
      navigate({ to: '#/workspace' })
      requestAnimationFrame(() => {
        window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: panelId }))
      })
      return
    }
    window.dispatchEvent(new CustomEvent('workspace-show-panel', { detail: panelId }))
  }
  useGlobalShortcuts({
    'command-bar': () => setCommandBarOpen((open) => !open),
    'focus-tab-browser': () => focusWorkspaceTab('main'),
    'focus-tab-terminal': () => focusWorkspaceTab('terminal'),
    'focus-tab-files': () => focusWorkspaceTab('files'),
    'focus-tab-source-code': () => focusWorkspaceTab('source-code'),
    'focus-tab-npm-scripts': () => focusWorkspaceTab('npm-scripts'),
    'focus-tab-settings': () => focusWorkspaceTab('settings'),
    'focus-tab-handoffs': () => focusWorkspaceTab('handoffs'),
    'toggle-agents': toggleAgents,
    'new-feature': () => setCreateFeatureOpen(true),
    'open-workspace': () => {
      if (!desktopBridge()) return
      setPreviewOpen(false)
      navigate({ to: '#/workspace' })
    },
    'project-home': goHome,
    'open-settings': () => {
      setPreviewOpen(false)
      navigate({ to: '#/agent-center/settings/general' })
    },
    refresh,
  })

  const openCreatedFeature = (featureId: string): void => {
    refresh()
    navigate({ to: `#/features/${encodeURIComponent(featureId)}/summary` })
    writeAgentCenterParams({ featureId, agentId: null })
  }

  const createAgentConversation = (props: { typeId: string }): void => {
    void (async () => {
      try {
        const result = await apiPost<{ conversation: { id: string } }>({
          path: '/api/agent-conversations',
          body: { typeId: props.typeId },
        })
        const conversationId = result.conversation.id
        setAgentsOpen(true)
        openAgentRail()
        requestComposerFocus()
        writeStoredAgentConversation({ conversationId })
        writeAgentCenterParams({ featureId: null, agentId: null }, { replace: true })
        writeAgentConversationParam({ conversationId })
      } catch (error) {
        console.error('Could not create agent conversation.', error)
      }
    })()
  }

  return {
    project: {
      route,
      navigate,
      phone,
      previewTarget,
      previewRequest,
      previewOpen,
      setPreviewOpen,
      refreshKey,
      agentsOpen,
      setAgentsOpen,
      createFeatureOpen,
      setCreateFeatureOpen,
      mainAppUrl,
      refresh,
      goHome,
      openCreatedFeature,
    },
    commandBarOpen,
    setCommandBarOpen,
    toggleAgents,
    focusWorkspaceTab,
    createAgentConversation,
    redirecting: Boolean(
      gatewayMove || featureFallback || (route.name === 'feature' && !capabilitiesKnown),
    ),
  }
}
