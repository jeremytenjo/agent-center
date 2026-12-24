import { sidebarNavigation } from './sidebarNavigation/sidebarNavigation'
import { sidebarInboxActions } from './sidebarInboxActions/sidebarInboxActions'
import { featureAgentActions } from './featureAgentActions/featureAgentActions'
import { sidebarConversationActions } from './sidebarConversationActions/sidebarConversationActions'
import {
  useAutoOpenConversation,
  useSetupStart,
  useSidebarNotifications,
} from './useSidebarHooks/useSidebarHooks'
import type { useAgentSidebarSelection } from '../useAgentSidebarSelection/useAgentSidebarSelection'

export function useAgentSidebarActions(
  previous: ReturnType<typeof useAgentSidebarSelection>,
) {
  const navigation = sidebarNavigation({ previous })
  const { openConversation } = navigation
  const setupStart = useSetupStart({ previous, openConversation })
  const autoOpenedConversation = useAutoOpenConversation({ previous, openConversation })
  const inbox = sidebarInboxActions({ previous })
  const featureAgent = featureAgentActions({
    previous,
    toggleSettled: inbox.toggleSettled,
  })
  const conversationActions = sidebarConversationActions({ previous, navigation, inbox })
  const notifications = useSidebarNotifications({ previous, openConversation })
  return {
    ...previous,
    ...navigation,
    ...setupStart,
    autoOpenedConversation,
    ...inbox,
    ...featureAgent,
    ...conversationActions,
    ...notifications,
  }
}
