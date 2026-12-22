import type { AgentModelSettingsView } from '../../../../schemas/agentModel.schema'
import { revalidateProviderUsage } from '@agent-center/modules/providers/lib/useProviderUsage/useProviderUsage'
import { apiDelete, apiPost } from '@agent-center/utils/api/api/api'
import type { useAgentModelForm } from '../useAgentModelForm/useAgentModelForm'

export function useAgentModelsActions(previous: ReturnType<typeof useAgentModelForm>) {
  const {
    setActionError,
    setSavingProviderEffort,
    setSettings,
    setSavingProviderDefault,
    setSavingModelOrder,
    setSavingGlobalEffort,
    setSavingCommitModel,
    setSavingCommitEffort,
    setSavingGlobalDefault,
    setApplyingDefault,
    setSavingPlanningModel,
    setSavingPlanningEffort,
    providerKeyDrafts,
    setSavingProviderKey,
    setProviderKeyDrafts,
    loadAvailable,
    setImportingModelKey,
    deleteTarget,
    setDeleteTarget,
    removeProviderTarget,
    settings,
    setRemovingProvider,
    setRemoveProviderError,
    setRemoveProviderTarget,
    setDialogOpen,
    mutateProviderSource,
  } = previous
  const setProviderEffort = async (modelId: string, effort: string): Promise<void> => {
    setActionError(null)
    setSavingProviderEffort(modelId)
    try {
      setSettings(
        await apiPost<AgentModelSettingsView>({
          path: `/api/agent-models/${modelId}/effort`,
          body: { effort },
        }),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSavingProviderEffort(null)
    }
  }
  const setProviderDefault = async (
    providerName: string,
    modelId: string,
  ): Promise<void> => {
    setActionError(null)
    setSavingProviderDefault(providerName)
    try {
      setSettings(
        await apiPost<AgentModelSettingsView>({
          path: `/api/agent-models/${modelId}/provider-default`,
          body: {},
        }),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSavingProviderDefault(null)
    }
  }
  const reorderModels = async (props: {
    providerName: string
    modelIds: string[]
  }): Promise<void> => {
    setActionError(null)
    setSavingModelOrder(true)
    try {
      setSettings(
        await apiPost<AgentModelSettingsView>({
          path: '/api/agent-models/provider/reorder',
          body: props,
        }),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSavingModelOrder(false)
    }
  }
  const setGlobalEffort = async (effort: string): Promise<void> => {
    setActionError(null)
    setSavingGlobalEffort(true)
    try {
      setSettings(
        await apiPost<AgentModelSettingsView>({
          path: '/api/agent-models/default-effort',
          body: { effort },
        }),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSavingGlobalEffort(false)
    }
  }
  const setCommitMessageModel = async (modelId: string): Promise<void> => {
    setActionError(null)
    setSavingCommitModel(true)
    try {
      setSettings(
        await apiPost<AgentModelSettingsView>({
          path: '/api/agent-models/commit-message-model',
          body: { id: modelId },
        }),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSavingCommitModel(false)
    }
  }
  const setCommitMessageEffort = async (effort: string): Promise<void> => {
    setActionError(null)
    setSavingCommitEffort(true)
    try {
      setSettings(
        await apiPost<AgentModelSettingsView>({
          path: '/api/agent-models/commit-message-effort',
          body: { effort },
        }),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSavingCommitEffort(false)
    }
  }
  const setGlobalDefault = async (modelId: string): Promise<void> => {
    setActionError(null)
    setSavingGlobalDefault(true)
    try {
      setSettings(
        await apiPost<AgentModelSettingsView>({
          path: `/api/agent-models/${modelId}/default`,
          body: {},
        }),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSavingGlobalDefault(false)
    }
  }
  const applyDefaultEverywhere = async (): Promise<void> => {
    setActionError(null)
    setApplyingDefault(true)
    try {
      setSettings(
        await apiPost<AgentModelSettingsView>({
          path: '/api/agent-models/apply-default',
          body: {},
        }),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setApplyingDefault(false)
    }
  }
  const setPlanningModel = async (modelId: string): Promise<void> => {
    setActionError(null)
    setSavingPlanningModel(true)
    try {
      setSettings(
        await apiPost<AgentModelSettingsView>({
          path: '/api/agent-models/planning-model',
          body: { id: modelId },
        }),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSavingPlanningModel(false)
    }
  }
  const setPlanningEffort = async (effort: string): Promise<void> => {
    setActionError(null)
    setSavingPlanningEffort(true)
    try {
      setSettings(
        await apiPost<AgentModelSettingsView>({
          path: '/api/agent-models/planning-effort',
          body: { effort },
        }),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSavingPlanningEffort(false)
    }
  }
  const saveProviderKey = async (providerName: string): Promise<void> => {
    const apiKey = providerKeyDrafts[providerName]?.trim() ?? ''
    if (!apiKey) {
      setActionError('Enter the provider API key first.')
      return
    }
    setActionError(null)
    setSavingProviderKey(providerName)
    try {
      setSettings(
        await apiPost<AgentModelSettingsView>({
          path: '/api/agent-models/provider-key',
          body: { providerName, apiKey },
        }),
      )
      setProviderKeyDrafts((current) => {
        const next = { ...current }
        delete next[providerName]
        return next
      })
      window.dispatchEvent(new Event('agent-models-changed'))
      revalidateProviderUsage()
      await loadAvailable()
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSavingProviderKey(null)
    }
  }
  const importModel = async (props: {
    providerName: string
    modelId: string
    label: string
    description?: string
    efforts?: string[]
    defaultEffort?: string
    makeDefault?: boolean
  }): Promise<void> => {
    setActionError(null)
    setImportingModelKey(`${props.providerName}:${props.modelId}`)
    try {
      setSettings(
        await apiPost<AgentModelSettingsView>({
          path: '/api/agent-models/import',
          body: { ...props, description: props.description?.slice(0, 200) },
        }),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setImportingModelKey(null)
    }
  }
  const remove = async (): Promise<void> => {
    if (!deleteTarget) return
    setActionError(null)
    try {
      setSettings(
        await apiDelete<AgentModelSettingsView>({
          path: `/api/agent-models/${deleteTarget.id}`,
          body: {},
        }),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
      setDeleteTarget(null)
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    }
  }
  const removingLastProvider =
    Boolean(removeProviderTarget) &&
    (settings?.configuredProviders ?? []).every(
      (providerName) => providerName === removeProviderTarget,
    )
  const removeProvider = async (): Promise<void> => {
    if (!removeProviderTarget) return
    setRemovingProvider(true)
    setRemoveProviderError('')
    try {
      setSettings(
        await apiPost<AgentModelSettingsView>({
          path: '/api/agent-models/provider-remove',
          body: { providerName: removeProviderTarget },
        }),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
      setRemoveProviderTarget(null)
      setDialogOpen(false)
      void loadAvailable()
      // Removing a project's last provider switches it to the Agent Center accounts.
      void mutateProviderSource()
    } catch (failure) {
      setRemoveProviderError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setRemovingProvider(false)
    }
  }
  return {
    ...previous,
    setProviderEffort,
    setProviderDefault,
    reorderModels,
    setGlobalEffort,
    setCommitMessageModel,
    setCommitMessageEffort,
    setGlobalDefault,
    applyDefaultEverywhere,
    setPlanningModel,
    setPlanningEffort,
    saveProviderKey,
    importModel,
    remove,
    removingLastProvider,
    removeProvider,
  }
}
