import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '../../../../schemas/agentModel.schema'
import { revalidateProviderUsage } from '../../../../modules/providers/lib/useProviderUsage/useProviderUsage'
import { apiPost } from '../../../../utils/api/api/api'
import {
  type DiscoveredModel,
  type ModelForm,
  type Provider,
  type Runtime,
  emptyForm,
  formForModel,
  providerPresets,
} from '../../agentModelsForm'
import type { useAgentModelsState } from '../useAgentModelsState/useAgentModelsState'

/** Why the form cannot be saved yet, or null when it can. */
function formProblem(props: { form: ModelForm }): string | null {
  const { form } = props
  if (!form.label.trim() || !form.model.trim() || !form.providerName.trim())
    return 'Name, provider and model id are required.'
  if (form.authType === 'api-key' && !/^[A-Z][A-Z0-9_]*$/.test(form.envKey))
    return 'Use an environment variable name such as DEEPSEEK_API_KEY.'
  return null
}

/**
 * Saves the form as a new model, an edit of one, or, when the provider is being
 * edited, the provider's shared connection.
 */
async function saveModelForm(props: {
  form: ModelForm
  editing: AgentModelSummary | null
  editScope: 'model' | 'provider'
}): Promise<AgentModelSettingsView> {
  const { form, editing } = props
  const body = {
    label: form.label,
    description: form.description,
    provider: form.provider,
    providerName: form.providerName,
    model: form.model,
    runtime: form.runtime,
    auth:
      form.authType === 'cli'
        ? { type: 'cli' }
        : { type: 'api-key', envKey: form.envKey },
    command: form.command.trim() || null,
    apiKey:
      form.authType === 'api-key' && form.apiKey.trim() ? form.apiKey.trim() : undefined,
    clearApiKey: form.authType === 'api-key' ? form.clearApiKey : false,
    enabled: form.enabled,
  }
  if (editing && props.editScope === 'provider')
    return apiPost<AgentModelSettingsView>({
      path: '/api/agent-models/provider-connection',
      body: {
        providerName: editing.providerName,
        runtime: body.runtime,
        auth: body.auth,
        command: body.command,
        apiKey: body.apiKey,
        clearApiKey: body.clearApiKey,
      },
    })
  return apiPost<AgentModelSettingsView>({
    path: editing ? `/api/agent-models/${editing.id}` : '/api/agent-models',
    body,
  })
}

export function useAgentModelForm(previous: ReturnType<typeof useAgentModelsState>) {
  const {
    form,
    setEditScope,
    setEditing,
    setForm,
    setFormError,
    setDiscoveredModels,
    setDiscoverError,
    setDialogOpen,
    setDiscovering,
    editing,
    discoveredModels,
    setSaving,
    setSettings,
    editScope,
    loadAvailable,
  } = previous
  const openCreate = (
    provider?: Provider,
    providerName?: string,
    runtime?: Runtime,
  ): void => {
    const form = emptyForm()
    if (provider) {
      const preset = providerPresets[provider]
      form.provider = provider
      form.providerName = providerName?.trim() || preset.providerName
      form.runtime = runtime ?? preset.runtime
      form.envKey = form.runtime === 'dsh' ? 'DEEPSEEK_API_KEY' : 'OPENAI_API_KEY'
    }
    setEditScope('model')
    setEditing(null)
    setForm(form)
    setFormError(null)
    setDiscoveredModels([])
    setDiscoverError(null)
    setDialogOpen(true)
  }
  const openEdit = (
    model: AgentModelSummary,
    scope: 'model' | 'provider' = 'model',
  ): void => {
    setEditScope(scope)
    setEditing(model)
    setForm(formForModel(model))
    setFormError(null)
    setDiscoveredModels([])
    setDiscoverError(null)
    setDialogOpen(true)
  }
  const updateProvider = (provider: Provider): void => {
    const defaults = providerPresets[provider]
    setForm({
      ...form,
      provider,
      providerName: defaults.providerName,
      runtime: defaults.runtime,
      authType: defaults.runtime === 'antigravity' ? 'cli' : form.authType,
      envKey: defaults.runtime === 'dsh' ? 'DEEPSEEK_API_KEY' : 'OPENAI_API_KEY',
    })
    setDiscoveredModels([])
    setDiscoverError(null)
  }
  const updateRuntime = (runtime: Runtime): void => {
    setForm({
      ...form,
      runtime,
      authType: runtime === 'antigravity' ? 'cli' : form.authType,
      envKey: runtime === 'dsh' ? 'DEEPSEEK_API_KEY' : 'OPENAI_API_KEY',
    })
    setDiscoveredModels([])
    setDiscoverError(null)
  }
  const discoverModels = async (): Promise<void> => {
    setDiscovering(true)
    setDiscoverError(null)
    try {
      const result = await apiPost<{ models: DiscoveredModel[] }>({
        path: '/api/agent-models/discover',
        body: {
          provider: form.provider,
          runtime: form.runtime,
          command: form.command.trim() || undefined,
          auth:
            form.authType === 'cli'
              ? { type: 'cli' }
              : { type: 'api-key', envKey: form.envKey },
          apiKey:
            form.authType === 'api-key' && form.apiKey.trim()
              ? form.apiKey.trim()
              : undefined,
          modelId: editing?.id,
        },
      })
      setDiscoveredModels(result.models)
      if (result.models.length === 0) setDiscoverError('The provider returned no models.')
    } catch (failure) {
      setDiscoveredModels([])
      setDiscoverError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setDiscovering(false)
    }
  }
  const selectDiscoveredModel = (id: string): void => {
    const model = discoveredModels.find((candidate) => candidate.id === id)
    if (!model) return
    setForm((current) => ({
      ...current,
      model: model.id,
      label: model.name,
      ...(model.description ? { description: model.description.slice(0, 200) } : {}),
    }))
  }
  const save = async (): Promise<void> => {
    const invalid = formProblem({ form })
    if (invalid) {
      setFormError(invalid)
      return
    }
    setSaving(true)
    setFormError(null)
    try {
      setSettings(await saveModelForm({ form, editing, editScope }))
      window.dispatchEvent(new Event('agent-models-changed'))
      revalidateProviderUsage()
      setDialogOpen(false)
      void loadAvailable()
    } catch (failure) {
      setFormError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSaving(false)
    }
  }
  return {
    ...previous,
    openCreate,
    openEdit,
    updateProvider,
    updateRuntime,
    discoverModels,
    selectDiscoveredModel,
    save,
  }
}
