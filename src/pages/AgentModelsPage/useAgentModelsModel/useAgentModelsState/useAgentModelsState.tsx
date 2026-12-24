import { useCallback, useEffect, useState } from 'react'
import useSWR from 'swr'
import { Badge } from '../../../../components/ui/Ui'
import type { SetupProviderChoice } from '../../../../modules/projectSetup/ui/ProjectSetup/SetupProviderConnect/SetupProviderConnect'
import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '../../../../schemas/agentModel.schema'
import type { AgentType } from '../../../../schemas/agentType.schema'
import { apiGet, apiPost } from '../../../../utils/api/api/api'
import { useProviderScope } from '../../../../modules/providers/lib/useProviderScope/useProviderScope'
import { useProviderSource } from '../../../AgentSettingsPage/ProviderSourceSettings/ProviderSourceSettings'
import {
  type AvailableModelsResponse,
  type DiscoveredModel,
  type ModelForm,
  emptyForm,
} from '../../agentModelsForm'

/** The busy flags of the settings page's individual saves. */
function useSavingFlags() {
  const [savingProviderDefault, setSavingProviderDefault] = useState<string | null>(null)
  const [savingModelOrder, setSavingModelOrder] = useState(false)
  const [savingProviderEffort, setSavingProviderEffort] = useState<string | null>(null)
  const [savingGlobalDefault, setSavingGlobalDefault] = useState(false)
  const [savingGlobalEffort, setSavingGlobalEffort] = useState(false)
  const [savingPlanningModel, setSavingPlanningModel] = useState(false)
  const [savingPlanningEffort, setSavingPlanningEffort] = useState(false)
  const [savingCommitModel, setSavingCommitModel] = useState(false)
  const [savingCommitEffort, setSavingCommitEffort] = useState(false)
  const [savingGuideModel, setSavingGuideModel] = useState(false)
  const [savingGuideEffort, setSavingGuideEffort] = useState(false)
  const [applyingDefault, setApplyingDefault] = useState(false)
  return {
    savingProviderDefault,
    setSavingProviderDefault,
    savingModelOrder,
    setSavingModelOrder,
    savingProviderEffort,
    setSavingProviderEffort,
    savingGlobalDefault,
    setSavingGlobalDefault,
    savingGlobalEffort,
    setSavingGlobalEffort,
    savingPlanningModel,
    setSavingPlanningModel,
    savingPlanningEffort,
    setSavingPlanningEffort,
    savingCommitModel,
    setSavingCommitModel,
    savingCommitEffort,
    setSavingCommitEffort,
    savingGuideModel,
    setSavingGuideModel,
    savingGuideEffort,
    setSavingGuideEffort,
    applyingDefault,
    setApplyingDefault,
  }
}

/** The models each connected provider offers, loaded on demand. */
function useAvailableModels() {
  const [availableModels, setAvailableModels] = useState<
    Record<string, DiscoveredModel[]>
  >({})
  const [availableErrors, setAvailableErrors] = useState<Record<string, string>>({})
  const [availableLoading, setAvailableLoading] = useState(false)
  const loadAvailable = useCallback(async (): Promise<void> => {
    setAvailableLoading(true)
    try {
      const result = await apiGet<AvailableModelsResponse>({
        path: '/api/agent-models/available',
      })
      setAvailableModels(result.providers)
      setAvailableErrors(result.errors ?? {})
    } catch (failure) {
      setAvailableModels({})
      setAvailableErrors({
        all: failure instanceof Error ? failure.message : String(failure),
      })
    } finally {
      setAvailableLoading(false)
    }
  }, [])
  return {
    availableModels,
    setAvailableModels,
    availableErrors,
    setAvailableErrors,
    availableLoading,
    setAvailableLoading,
    loadAvailable,
  }
}

/**
 * The saved models whose effort levels no longer match what their provider
 * offers, with the default effort kept when it is still offered.
 */
function effortUpdates(props: {
  settings: AgentModelSettingsView
  availableModels: Record<string, DiscoveredModel[]>
}) {
  const updates = props.settings.models.flatMap((model) => {
    const available = props.availableModels[model.providerName]?.find(
      (candidate) => candidate.id === model.model || candidate.id === model.id,
    )
    if (!available?.efforts?.length) return []
    const sameEfforts =
      JSON.stringify(model.efforts ?? ['low', 'medium', 'high']) ===
      JSON.stringify(available.efforts)
    const keptDefault =
      model.defaultEffort && available.efforts.includes(model.defaultEffort)
        ? model.defaultEffort
        : available.defaultEffort
    const sameDefault = (model.defaultEffort ?? available.defaultEffort) === keptDefault
    if (sameEfforts && sameDefault) return []
    return [
      {
        id: model.id,
        efforts: available.efforts,
        ...(keptDefault ? { defaultEffort: keptDefault } : {}),
      },
    ]
  })
  return { updates }
}

/** The add or edit model dialog: what is edited, the form and model discovery. */
function useModelDialogState() {
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<AgentModelSummary | null>(null)
  const [editScope, setEditScope] = useState<'model' | 'provider'>('model')
  const [form, setForm] = useState<ModelForm>(emptyForm)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [discoveredModels, setDiscoveredModels] = useState<DiscoveredModel[]>([])
  const [discovering, setDiscovering] = useState(false)
  const [discoverError, setDiscoverError] = useState<string | null>(null)
  return {
    dialogOpen,
    setDialogOpen,
    editing,
    setEditing,
    editScope,
    setEditScope,
    form,
    setForm,
    formError,
    setFormError,
    saving,
    setSaving,
    discoveredModels,
    setDiscoveredModels,
    discovering,
    setDiscovering,
    discoverError,
    setDiscoverError,
  }
}

/** Which model or provider an action targets, and that action's progress. */
function useProviderActionState() {
  const [deleteTarget, setDeleteTarget] = useState<AgentModelSummary | null>(null)
  const [removeProviderTarget, setRemoveProviderTarget] = useState<string | null>(null)
  const [removingProvider, setRemovingProvider] = useState(false)
  const [removeProviderError, setRemoveProviderError] = useState('')
  const [importingModelKey, setImportingModelKey] = useState<string | null>(null)
  const [providerKeyDrafts, setProviderKeyDrafts] = useState<Record<string, string>>({})
  const [savingProviderKey, setSavingProviderKey] = useState<string | null>(null)
  const [connectProvider, setConnectProvider] = useState<SetupProviderChoice | null>(null)
  return {
    deleteTarget,
    setDeleteTarget,
    removeProviderTarget,
    setRemoveProviderTarget,
    removingProvider,
    setRemovingProvider,
    removeProviderError,
    setRemoveProviderError,
    importingModelKey,
    setImportingModelKey,
    providerKeyDrafts,
    setProviderKeyDrafts,
    savingProviderKey,
    setSavingProviderKey,
    connectProvider,
    setConnectProvider,
  }
}

export function useAgentModelsState(props: AgentModelsPageProps) {
  const { owner, scope } = useProviderScope()
  const { data: providerSource, mutate: mutateProviderSource } = useProviderSource()
  const [settings, setSettings] = useState<AgentModelSettingsView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const flags = useSavingFlags()
  const dialog = useModelDialogState()
  const targets = useProviderActionState()
  const available = useAvailableModels()
  const { availableModels, loadAvailable } = available
  const view = props.view ?? 'ai-providers'
  const { data: agentTypes } = useSWR<{ types: AgentType[] }>(
    '/api/agent-types',
    (path: string) => apiGet<{ types: AgentType[] }>({ path }),
    { revalidateOnFocus: true },
  )
  // A project on Agent Center or shared accounts inherits each default it does not set.
  const inheritsDefaults =
    scope === 'project' &&
    Boolean(providerSource) &&
    providerSource?.source.type !== 'own'
  const inheritedFrom =
    providerSource?.source.type === 'global' ? 'Agent Center' : 'shared'
  const overriddenDefaults = new Set(providerSource?.overriddenDefaults ?? [])
  const overrideBadge = (keys: string[]) =>
    inheritsDefaults && keys.some((key) => overriddenDefaults.has(key)) ? (
      <Badge>Overridden</Badge>
    ) : null
  const [resettingDefaults, setResettingDefaults] = useState(false)
  const resetDefaults = async (): Promise<void> => {
    setResettingDefaults(true)
    setActionError(null)
    try {
      setSettings(
        await apiPost<AgentModelSettingsView>({
          path: '/api/provider-source/reset-defaults',
          body: {},
        }),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setResettingDefaults(false)
    }
  }
  // Custom agent types belong to one project; Agent Center defaults cover the built-in ones.
  const scopedTypes = (agentTypes?.types ?? []).filter(
    (type) => scope === 'project' || type.builtIn,
  )
  const load = useCallback(async (): Promise<void> => {
    try {
      setSettings(await apiGet<AgentModelSettingsView>({ path: '/api/agent-models' }))
      setError(null)
      void loadAvailable()
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
    }
  }, [loadAvailable])
  useEffect(() => {
    let cancelled = false
    void apiGet<AgentModelSettingsView>({ path: '/api/agent-models' })
      .then((result) => {
        if (!cancelled) {
          setSettings(result)
          setError(null)
          void loadAvailable()
        }
      })
      .catch((failure) => {
        if (!cancelled)
          setError(failure instanceof Error ? failure.message : String(failure))
      })
    return () => {
      cancelled = true
    }
  }, [loadAvailable])
  // The General page renders providers and defaults together; keep both in sync.
  useEffect(() => {
    const refresh = (): void => void load()
    window.addEventListener('agent-models-changed', refresh)
    return () => window.removeEventListener('agent-models-changed', refresh)
  }, [load])
  useEffect(() => {
    if (!settings || Object.keys(availableModels).length === 0) return
    const { updates } = effortUpdates({ settings, availableModels })
    if (updates.length === 0) return
    void apiPost<AgentModelSettingsView>({
      path: '/api/agent-models/sync-efforts',
      body: { models: updates },
    })
      .then((next) => {
        setSettings(next)
        window.dispatchEvent(new Event('agent-models-changed'))
      })
      .catch((failure) =>
        setActionError(failure instanceof Error ? failure.message : String(failure)),
      )
  }, [availableModels, settings])
  return {
    props,
    ...flags,
    ...dialog,
    ...targets,
    ...available,
    owner,
    scope,
    providerSource,
    mutateProviderSource,
    settings,
    setSettings,
    error,
    setError,
    actionError,
    setActionError,
    view,
    agentTypes,
    inheritsDefaults,
    inheritedFrom,
    overriddenDefaults,
    overrideBadge,
    resettingDefaults,
    setResettingDefaults,
    resetDefaults,
    scopedTypes,
    load,
  }
}

export type AgentModelsPageProps = {
  view?: 'ai-providers' | 'defaults'
  headerActionsTarget?: HTMLElement | null
}
