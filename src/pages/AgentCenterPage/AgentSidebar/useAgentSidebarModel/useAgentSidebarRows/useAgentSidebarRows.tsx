import { useState } from 'react'

import { useHostCapability } from '../../../../../utils/host/host/hostCapabilities'
import { titleBarOwnsNotifications } from '../../../../../utils/navigation/openNotificationEvent/openNotificationEvent'
import { type SidebarConversationEntry } from '../../../../../modules/conversations/lib/sidebarConversations/sidebarConversations'
import {
  type ListedAgentConversation,
  type ListedFeature,
} from '../../../agentCenterTypes'
import {
  SidebarAgentRow,
  SidebarConversationRow,
  SidebarFeatureRow,
  statusLabel,
  type SidebarAgent,
  type SidebarRowsInput,
} from './SidebarRows/SidebarRows'

export function useAgentSidebarRows(previous: SidebarRowsInput) {
  const {
    currentFeature,
    selectedFeature,
    newAgentOpen,
    selectedAgentId,
    selectedConversationId,
    error,
    features,
    agentConversations,
  } = previous
  // Archiving records a human author, like approvals, so it follows the same capability.
  const canArchiveFeatures = useHostCapability('featureApprovals')
  const [pendingArchiveFeature, setPendingArchiveFeature] =
    useState<ListedFeature | null>(null)
  const showNotificationBell = !titleBarOwnsNotifications()
  const renderAgentRow = (agent: SidebarAgent) =>
    currentFeature ? (
      <SidebarAgentRow
        key={agent.id}
        model={previous}
        feature={currentFeature}
        agent={agent}
      />
    ) : null
  const renderConversationRow = (conversation: ListedAgentConversation) => (
    <SidebarConversationRow
      key={conversation.id}
      model={previous}
      conversation={conversation}
    />
  )
  const renderFeatureRow = (feature: ListedFeature) => (
    <SidebarFeatureRow
      key={feature.id}
      model={previous}
      feature={feature}
      canArchive={canArchiveFeatures}
      onArchive={setPendingArchiveFeature}
    />
  )
  const renderConversationEntry = (
    entry: SidebarConversationEntry<ListedFeature, ListedAgentConversation>,
  ) =>
    entry.kind === 'feature'
      ? renderFeatureRow(entry.feature)
      : renderConversationRow(entry.conversation)
  const activeFeatureId = (currentFeature ?? selectedFeature)?.id ?? null
  // With nothing to list, the rail shows the new-agent composer instead.
  const showNewAgent =
    newAgentOpen && !selectedFeature && !selectedAgentId && !selectedConversationId
  const railIsEmpty =
    !error &&
    features?.length === 0 &&
    !agentConversations?.groups.some((group) => group.conversations.length > 0)
  return {
    ...previous,
    showNotificationBell,
    statusLabel,
    renderAgentRow,
    renderConversationRow,
    renderFeatureRow,
    renderConversationEntry,
    pendingArchiveFeature,
    setPendingArchiveFeature,
    activeFeatureId,
    showNewAgent,
    railIsEmpty,
  }
}
