import type { AgentModelSettingsView } from '../../../../schemas/agentModel.schema'
import { revalidateProviderUsage } from '../../../../modules/providers/lib/useProviderUsage/useProviderUsage'
import { apiDelete, apiPost } from '../../../../utils/api/api/api'
import type { useAgentModelForm } from '../useAgentModelForm/useAgentModelForm'

/** Posts a settings change: marks it busy, stores the settings it returns and tells the app. */
async function saveModelSettings<T>(props: {
  setActionError: (error: string | null) => void
  setSettings: (settings: AgentModelSettingsView) => void
  busy: (value: T) => void
  on: T
  off: T
  path: string
  body: unknown
}): Promise<void> {
  props.setActionError(null)
  props.busy(props.on)
  try {
    props.setSettings(
      await apiPost<AgentModelSettingsView>({ path: props.path, body: props.body }),
    )
    window.dispatchEvent(new Event('agent-models-changed'))
  } catch (failure) {
    props.setActionError(failure instanceof Error ? failure.message : String(failure))
  } finally {
    props.busy(props.off)
  }
}

/** The default model and effort settings for new agents, commit messages, planning and Ask Agent Center. */
function useModelDefaultsActions(previous: ModelForm) {
  const {
    setActionError,
    setSettings,
    setSavingGlobalEffort,
    setSavingCommitModel,
    setSavingCommitEffort,
    setSavingGuideModel,
    setSavingGuideEffort,
    setSavingGlobalDefault,
    setApplyingDefault,
    setSavingPlanningModel,
    setSavingPlanningEffort,
  } = previous
  const save = <T,>(input: {
    busy: (value: T) => void
    on: T
    off: T
    path: string
    body: unknown
  }) => saveModelSettings({ ...input, setActionError, setSettings })
  const setGlobalEffort = (effort: string) =>
    save({
      busy: setSavingGlobalEffort,
      on: true,
      off: false,
      path: '/api/agent-models/default-effort',
      body: { effort },
    })
  const setCommitMessageModel = (modelId: string) =>
    save({
      busy: setSavingCommitModel,
      on: true,
      off: false,
      path: '/api/agent-models/commit-message-model',
      body: { id: modelId },
    })
  const setCommitMessageEffort = (effort: string) =>
    save({
      busy: setSavingCommitEffort,
      on: true,
      off: false,
      path: '/api/agent-models/commit-message-effort',
      body: { effort },
    })
  const setGuideModel = (modelId: string) =>
    save({
      busy: setSavingGuideModel,
      on: true,
      off: false,
      path: '/api/agent-models/guide-model',
      body: { id: modelId },
    })
  const setGuideEffort = (effort: string) =>
    save({
      busy: setSavingGuideEffort,
      on: true,
      off: false,
      path: '/api/agent-models/guide-effort',
      body: { effort },
    })
  const setGlobalDefault = (modelId: string) =>
    save({
      busy: setSavingGlobalDefault,
      on: true,
      off: false,
      path: `/api/agent-models/${modelId}/default`,
      body: {},
    })
  const applyDefaultEverywhere = () =>
    save({
      busy: setApplyingDefault,
      on: true,
      off: false,
      path: '/api/agent-models/apply-default',
      body: {},
    })
  const setPlanningModel = (modelId: string) =>
    save({
      busy: setSavingPlanningModel,
      on: true,
      off: false,
      path: '/api/agent-models/planning-model',
      body: { id: modelId },
    })
  const setPlanningEffort = (effort: string) =>
    save({
      busy: setSavingPlanningEffort,
      on: true,
      off: false,
      path: '/api/agent-models/planning-effort',
      body: { effort },
    })
  return {
    setGlobalEffort,
    setCommitMessageModel,
    setCommitMessageEffort,
    setGuideModel,
    setGuideEffort,
    setGlobalDefault,
    applyDefaultEverywhere,
    setPlanningModel,
    setPlanningEffort,
  }
}

/** Per-provider settings, API keys, and adding or removing models and providers. */
function useProviderModelActions(previous: ModelForm) {
  const {
    setActionError,
    setSavingProviderEffort,
    setSettings,
    setSavingProviderDefault,
    setSavingModelOrder,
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
  const save = <T,>(input: {
    busy: (value: T) => void
    on: T
    off: T
    path: string
    body: unknown
  }) => saveModelSettings({ ...input, setActionError, setSettings })
  const setProviderEffort = (modelId: string, effort: string) =>
    save({
      busy: setSavingProviderEffort,
      on: modelId,
      off: null,
      path: `/api/agent-models/${modelId}/effort`,
      body: { effort },
    })
  const setProviderDefault = (providerName: string, modelId: string) =>
    save({
      busy: setSavingProviderDefault,
      on: providerName,
      off: null,
      path: `/api/agent-models/${modelId}/provider-default`,
      body: {},
    })
  const reorderModels = (props: { providerName: string; modelIds: string[] }) =>
    save({
      busy: setSavingModelOrder,
      on: true,
      off: false,
      path: '/api/agent-models/provider/reorder',
      body: props,
    })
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
  const importModel = (props: {
    providerName: string
    modelId: string
    label: string
    description?: string
    efforts?: string[]
    defaultEffort?: string
    makeDefault?: boolean
  }) =>
    save({
      busy: setImportingModelKey,
      on: `${props.providerName}:${props.modelId}`,
      off: null,
      path: '/api/agent-models/import',
      body: { ...props, description: props.description?.slice(0, 200) },
    })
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
  const removingLastProvider = isLastProvider({ settings, target: removeProviderTarget })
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
    setProviderEffort,
    setProviderDefault,
    reorderModels,
    saveProviderKey,
    importModel,
    remove,
    removingLastProvider,
    removeProvider,
  }
}

type ModelForm = ReturnType<typeof useAgentModelForm>

/** Whether removing this provider leaves the project with none of its own. */
function isLastProvider(props: {
  settings: AgentModelSettingsView | null | undefined
  target: string | null
}) {
  return (
    Boolean(props.target) &&
    (props.settings?.configuredProviders ?? []).every(
      (providerName) => providerName === props.target,
    )
  )
}

export function useAgentModelsActions(previous: ModelForm) {
  return {
    ...previous,
    ...useModelDefaultsActions(previous),
    ...useProviderModelActions(previous),
  }
}
