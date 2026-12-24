import { useEffect } from 'react'
import { requestComposerFocus } from '../../../../modules/conversations/lib/composerFocus/composerFocus'
import { writeAgentCenterParams } from '../../../../utils/navigation/agentFeatureUrl/agentFeatureUrl'
import { apiDelete, apiPost } from '../../../../utils/api/api/api'
import { type FeatureAgentsResponse } from '../../agentCenterTypes'
import type { useFeatureAgentSession } from '../../useFeatureAgentSession/useFeatureAgentSession'

type Session = ReturnType<typeof useFeatureAgentSession>

/** Creating, managing, tuning and removing the feature's agents. */
export function useAgentManagement({ session }: { session: Session }) {
  const {
    setMessage,
    selected,
    setMentionedFiles,
    selectedAgentId,
    setAttachments,
    setDelivery,
    mutateFeatureAgents,
    featureAgents,
    creatingAgent,
    setCreatingAgent,
    setAgentActionError,
    setSelectedAgentId,
    setAgentDialogMode,
    setAgentFormError,
    setSavingAgent,
    setDeleteAgentOpen,
  } = session
  const selectedAgent = featureAgents?.agents.find(
    (agent) => agent.id === selectedAgentId,
  )

  const agentPath = (suffix = ''): string =>
    `/api/features/${encodeURIComponent(selected?.featureId ?? '')}/chat-agents${suffix}`

  const createAgent = async (): Promise<void> => {
    if (!selected || selected.id !== 'feature' || creatingAgent) return
    setCreatingAgent(true)
    setAgentActionError(null)
    try {
      const result = await apiPost<FeatureAgentsResponse>({
        path: agentPath(),
        body: { name: 'New agent' },
      })
      await mutateFeatureAgents(result, { revalidate: false })
      setSelectedAgentId(result.activeAgentId)
      requestComposerFocus()
      setMessage('')
      setMentionedFiles([])
      setDelivery('')
    } catch (failure) {
      setAgentActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setCreatingAgent(false)
    }
  }

  const openManageAgent = (): void => {
    if (!selectedAgent) return
    setAgentDialogMode('manage')
    setAgentFormError(null)
  }

  useEffect(() => {
    const manage = (): void => openManageAgent()
    window.addEventListener('ac:manage-agent', manage)
    return () => window.removeEventListener('ac:manage-agent', manage)
  }, [openManageAgent])

  const changeEffort = async (effort: string): Promise<void> => {
    if (!selected || selected.id !== 'feature' || !selectedAgentId) return
    setAgentActionError(null)
    try {
      await mutateFeatureAgents(
        await apiPost<FeatureAgentsResponse>({
          path: agentPath(`/${selectedAgentId}/effort`),
          body: { effort },
        }),
        { revalidate: false },
      )
    } catch (failure) {
      setAgentActionError(failure instanceof Error ? failure.message : String(failure))
    }
  }

  const removeAgent = async (): Promise<void> => {
    if (!selected || selected.id !== 'feature' || !selectedAgentId) return
    setSavingAgent(true)
    setAgentFormError(null)
    try {
      const result = await apiDelete<FeatureAgentsResponse>({
        path: agentPath(`/${selectedAgentId}`),
        body: {},
      })
      await mutateFeatureAgents(result, { revalidate: false })
      setDeleteAgentOpen(false)
      setSelectedAgentId(null)
      writeAgentCenterParams({ agentId: null }, { replace: true })
      window.dispatchEvent(new HashChangeEvent('hashchange'))
      setMessage('')
      setAttachments([])
      setMentionedFiles([])
      setDelivery('')
    } catch (failure) {
      setAgentFormError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSavingAgent(false)
    }
  }
  return { selectedAgent, createAgent, changeEffort, removeAgent }
}
