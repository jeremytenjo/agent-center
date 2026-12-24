import { useCallback, useEffect, useRef, useState } from 'react'
import { requestComposerFocus } from '../../../../../../modules/conversations/lib/composerFocus/composerFocus'
import { useProjectSetup } from '../../../../../../modules/projectSetup/lib/useProjectSetup/useProjectSetup'
import { useSetupProvider } from '../../../../../../modules/projectSetup/lib/useSetupProvider/useSetupProvider'
import { startProjectSetupChat } from '../../../../../../modules/projectSetup/lib/projectSetup/projectSetup'
import { type NotificationItem } from '../../../../../../app/shells/NotificationPopover/notificationSources/notificationSources'
import {
  OPEN_NOTIFICATION_EVENT,
  takePendingNotification,
} from '../../../../../../utils/navigation/openNotificationEvent/openNotificationEvent'
import { resolveNotificationTarget } from '../../../../../../utils/navigation/notificationTarget/notificationTarget'
import { writeAgentCenterParams } from '../../../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import type { useAgentSidebarSelection } from '../../useAgentSidebarSelection/useAgentSidebarSelection'

type Selection = ReturnType<typeof useAgentSidebarSelection>

type OpenConversation = (conversationId: string) => void

/** Starts the Project setup conversation. */
export function useSetupStart(props: {
  previous: Selection
  openConversation: OpenConversation
}) {
  const { openConversation } = props
  const { setActionError, load } = props.previous
  const setup = useProjectSetup()
  const setupProvider = useSetupProvider()
  const [startingSetup, setStartingSetup] = useState(false)
  const startSetup = async (): Promise<void> => {
    if (startingSetup) return
    setStartingSetup(true)
    setActionError(null)
    try {
      const result = await startProjectSetupChat({
        issues: setup.issues,
        needsProvider: !setupProvider.ready,
      })
      openConversation(result.conversationId)
      void load()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setStartingSetup(false)
    }
  }
  return { setup, setupProvider, startingSetup, setStartingSetup, startSetup }
}

/** Opens the conversation the page asked for once it is listed and nothing else is selected. */
export function useAutoOpenConversation(props: {
  previous: Selection
  openConversation: OpenConversation
}) {
  const { openConversation } = props
  const { selectedConversationId, agentConversations, selectedFeature, selectedAgentId } =
    props.previous
  const pageProps = props.previous.props
  const autoOpenedConversation = useRef(false)
  useEffect(() => {
    if (autoOpenedConversation.current || !pageProps.autoOpenConversationId) return
    if (selectedConversationId || selectedFeature || selectedAgentId) return
    const exists = (agentConversations?.groups ?? []).some((group) =>
      group.conversations.some(
        (conversation) => conversation.id === pageProps.autoOpenConversationId,
      ),
    )
    if (!exists) return
    autoOpenedConversation.current = true
    openConversation(pageProps.autoOpenConversationId)
  }, [
    agentConversations,
    pageProps.autoOpenConversationId,
    selectedAgentId,
    selectedConversationId,
    selectedFeature,
  ])
  return autoOpenedConversation
}

/** Opens notifications the title bar's bell hands to this rail. */
export function useSidebarNotifications(props: {
  previous: Selection
  openConversation: OpenConversation
}) {
  const { openConversation } = props
  const {
    setSearch,
    setSelectedAgentId,
    setSelectedFeature,
    setSelectedConversationId,
    mutateAgents,
    features,
  } = props.previous
  const openNotification = useCallback(
    (notification: NotificationItem): void => {
      if (notification.conversationId && !notification.featureId) {
        openConversation(notification.conversationId)
        return
      }
      void (async () => {
        const fresh = await mutateAgents().catch(() => undefined)
        const pool = fresh?.features ?? features ?? []
        const target = resolveNotificationTarget({ notification, features: pool })
        const feature = target
          ? pool.find((candidate) => candidate.id === target.featureId)
          : undefined
        if (!target || !feature) return
        setSelectedFeature(feature)
        setSelectedAgentId(target.agentId)
        setSelectedConversationId(null)
        setSearch('')
        requestComposerFocus()
        writeAgentCenterParams({ featureId: feature.id, agentId: target.agentId })
      })()
    },
    [features, mutateAgents],
  )
  const openNotificationRef = useRef(openNotification)
  openNotificationRef.current = openNotification
  // The desktop title bar owns the bell; it may open this rail to show a
  // notification, so take the request on mount and on each later event.
  useEffect(() => {
    const take = (): void => {
      const notification = takePendingNotification()
      if (notification) openNotificationRef.current(notification)
    }
    take()
    window.addEventListener(OPEN_NOTIFICATION_EVENT, take)
    return () => window.removeEventListener(OPEN_NOTIFICATION_EVENT, take)
  }, [])
  return { openNotification, openNotificationRef }
}
