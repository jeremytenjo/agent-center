import { useState } from 'react'
import useSWR from 'swr'
import { useHostCapability } from '../../../../../../utils/host/host/hostCapabilities'
import type { AgentModelSettingsView } from '../../../../../../schemas/agentModel.schema'
import { useAgentRequestAnswers } from '../useAgentRequestAnswers/useAgentRequestAnswers'
import { apiGet } from '../../../../../../utils/api/api/api'
import { useConversationInspection } from '../useConversationInspection/useConversationInspection'
import { type ConversationInspection } from '../../PaneThread/PaneThread'
import { useSetupProviderCta } from '../../../../../projectSetup/ui/useSetupProviderCta/useSetupProviderCta'
import { useConversationDraft } from '../useConversationDraft/useConversationDraft'

/**
 * The conversation's inspection, request answers, model settings, setup CTA and
 * composer draft, under its scoped API paths.
 */
export function usePaneConversation(props: {
  conversationId: string
  scope?: 'project' | 'global'
}) {
  const scoped = (path: string): string =>
    props.scope === 'global'
      ? `${path}${path.includes('?') ? '&' : '?'}scope=global`
      : path
  /** A path under this conversation's API route, such as `/messages`. */
  const conversationPath = (suffix = ''): string =>
    scoped(
      `/api/agent-conversations/${encodeURIComponent(props.conversationId)}${suffix}`,
    )
  const [pendingSince, setPendingSince] = useState<string | null>(null)
  const inspection = useConversationInspection<ConversationInspection>({
    path: conversationPath(),
    pending: pendingSince !== null,
  })
  const requests = useAgentRequestAnswers({
    conversationId: props.conversationId,
    questionId: inspection.data?.question?.id,
    approvalId: inspection.data?.approval?.id,
    refresh: () => inspection.mutate(),
  })
  const modelSettings = useSWR<AgentModelSettingsView>(
    scoped('/api/agent-models'),
    (path: string) => apiGet<AgentModelSettingsView>({ path }),
  )
  const conversation = inspection.data?.conversation
  const canChangeModel = useHostCapability('conversations.model')
  const isProjectSetup =
    conversation?.title === 'Project setup' &&
    (conversation.typeId === 'setup-assistant' || conversation.typeId === 'task')
  const setupCta = useSetupProviderCta({
    conversationId: props.conversationId,
    isSetupConversation: isProjectSetup,
  })
  const busy = Boolean(inspection.data?.busy)
  const composerDraft = useConversationDraft({ conversationId: props.conversationId })
  return {
    conversationId: props.conversationId,
    scope: props.scope,
    setupCta,
    busy,
    composerDraft,
    scoped,
    conversationPath,
    pendingSince,
    setPendingSince,
    inspection,
    requests,
    modelSettings,
    conversation,
    canChangeModel,
    isProjectSetup,
  }
}
