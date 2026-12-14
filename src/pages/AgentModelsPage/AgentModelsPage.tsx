import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import useSWR from 'swr'
import {
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  SettingsIcon,
  Trash2Icon,
} from 'lucide-react'
import { Popover as PopoverPrimitive } from 'radix-ui'
import { Badge, ErrorState } from '../../components/ui/Ui'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '../../components/ui/accordion'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '../../components/ui/alert-dialog'
import { Button } from '../../components/ui/button'
import { Card, CardContent } from '../../components/ui/card'
import { Checkbox } from '../../components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../components/ui/dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../components/ui/dropdown-menu'
import { Field, FieldLabel } from '../../components/ui/field'
import { Input } from '../../components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../components/ui/select'
import { Skeleton } from '../../components/ui/skeleton'
import { ProviderLogo } from '../../components/ProviderLogo/ProviderLogo'
import { CodexAccountsCard } from '../../components/CodexAccounts/CodexAccountsCard'
import { ClaudeAccountCard } from '../../components/ClaudeAccount/ClaudeAccountCard/ClaudeAccountCard'
import { SetupProviderDialog } from '../../components/ProjectSetup/SetupProviderDialog/SetupProviderDialog'
import type { SetupProviderChoice } from '../../components/ProjectSetup/SetupProviderConnect/SetupProviderConnect'
import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '../../schemas/agentModel.schema'
import type { AgentType } from '../../schemas/agentType.schema'
import { revalidateProviderUsage } from '../../hooks/useProviderUsage/useProviderUsage'
import { groupAgentModels } from '../../lib/agentModels'
import { agentTypeStartModel } from '../../lib/agentTypeStartModel/agentTypeStartModel'
import { capitalizeName } from '../../lib/formatName'
import { apiDelete, apiGet, apiPost } from '../../utils/api'
import { useProviderScope } from '../../components/ProviderScope/ProviderScope'
import { useProviderSource } from '../AgentSettingsPage/ProviderSourceSettings/ProviderSourceSettings'
import {
  type AuthType,
  type AvailableModelsResponse,
  type DiscoveredModel,
  type ModelForm,
  type ModelGroup,
  type Provider,
  type ProviderRow,
  type Runtime,
  effortDisplay,
  emptyForm,
  formForModel,
  providerPresets,
} from './agentModelsForm'
import { DefaultModelRow } from './DefaultModelRow/DefaultModelRow'
import { ModelStatus, ProviderUsageDisplay } from './ModelStatus/ModelStatus'
import { AddModelDropdown } from './AddModelDropdown/AddModelDropdown'
import { AddProviderDropdown } from './AddProviderDropdown/AddProviderDropdown'

export function AgentModelsPage(
  props: {
    view?: 'ai-providers' | 'defaults'
    headerActionsTarget?: HTMLElement | null
  } = {},
) {
  const { owner, scope } = useProviderScope()
  const { data: providerSource, mutate: mutateProviderSource } = useProviderSource()
  const [settings, setSettings] = useState<AgentModelSettingsView | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<AgentModelSummary | null>(null)
  const [editScope, setEditScope] = useState<'model' | 'provider'>('model')
  const [form, setForm] = useState<ModelForm>(emptyForm)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<AgentModelSummary | null>(null)
  const [removeProviderTarget, setRemoveProviderTarget] = useState<string | null>(null)
  const [removingProvider, setRemovingProvider] = useState(false)
  const [removeProviderError, setRemoveProviderError] = useState('')
  const [actionError, setActionError] = useState<string | null>(null)
  const [savingProviderDefault, setSavingProviderDefault] = useState<string | null>(null)
  const [savingProviderEffort, setSavingProviderEffort] = useState<string | null>(null)
  const [savingGlobalDefault, setSavingGlobalDefault] = useState(false)
  const [savingGlobalEffort, setSavingGlobalEffort] = useState(false)
  const [savingPlanningModel, setSavingPlanningModel] = useState(false)
  const [savingPlanningEffort, setSavingPlanningEffort] = useState(false)
  const [savingCommitModel, setSavingCommitModel] = useState(false)
  const [savingCommitEffort, setSavingCommitEffort] = useState(false)
  const [savingTypeDefault, setSavingTypeDefault] = useState<string | null>(null)
  const [applyingDefault, setApplyingDefault] = useState(false)
  const [discoveredModels, setDiscoveredModels] = useState<DiscoveredModel[]>([])
  const [discovering, setDiscovering] = useState(false)
  const [discoverError, setDiscoverError] = useState<string | null>(null)
  const [availableModels, setAvailableModels] = useState<
    Record<string, DiscoveredModel[]>
  >({})
  const [availableErrors, setAvailableErrors] = useState<Record<string, string>>({})
  const [availableLoading, setAvailableLoading] = useState(false)
  const [importingModelKey, setImportingModelKey] = useState<string | null>(null)
  const [providerKeyDrafts, setProviderKeyDrafts] = useState<Record<string, string>>({})
  const [savingProviderKey, setSavingProviderKey] = useState<string | null>(null)
  const [connectProvider, setConnectProvider] = useState<SetupProviderChoice | null>(null)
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
    const updates = settings.models.flatMap((model) => {
      const available = availableModels[model.providerName]?.find(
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
    if (!form.label.trim() || !form.model.trim() || !form.providerName.trim()) {
      setFormError('Name, provider and model id are required.')
      return
    }
    if (form.authType === 'api-key' && !/^[A-Z][A-Z0-9_]*$/.test(form.envKey)) {
      setFormError('Use an environment variable name such as DEEPSEEK_API_KEY.')
      return
    }
    setSaving(true)
    setFormError(null)
    try {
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
          form.authType === 'api-key' && form.apiKey.trim()
            ? form.apiKey.trim()
            : undefined,
        clearApiKey: form.authType === 'api-key' ? form.clearApiKey : false,
        enabled: form.enabled,
      }
      setSettings(
        editing && editScope === 'provider'
          ? await apiPost<AgentModelSettingsView>({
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
          : editing
            ? await apiPost<AgentModelSettingsView>({
                path: `/api/agent-models/${editing.id}`,
                body,
              })
            : await apiPost<AgentModelSettingsView>({
                path: '/api/agent-models',
                body,
              }),
      )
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
  const setTypeDefault = async (
    typeId: string,
    patch: { modelId?: string; effort?: string },
  ): Promise<void> => {
    setActionError(null)
    setSavingTypeDefault(typeId)
    try {
      setSettings(
        await apiPost<AgentModelSettingsView>({
          path: '/api/agent-models/type-default',
          body: { typeId, ...patch },
        }),
      )
      window.dispatchEvent(new Event('agent-models-changed'))
    } catch (failure) {
      setActionError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      setSavingTypeDefault(null)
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

  // Defaults only make sense once a provider supplies models to choose from.
  if (view === 'defaults' && settings && settings.configuredProviders.length === 0)
    return null
  if (!settings && error)
    return <ErrorState message={error} onRetry={() => void load()} />
  if (!settings)
    return (
      <div
        className='flex flex-col gap-4'
        role='status'
        aria-label='Loading AI providers'
      >
        <Skeleton className='h-9 w-56' />
        <Skeleton className='h-4 w-96' />
        {[0, 1, 2].map((item) => (
          <Skeleton key={item} className='h-32 w-full' />
        ))}
      </div>
    )

  const groups = groupAgentModels({ models: settings.models })
  const providerGroups = (() => {
    const byLabel = new Map(groups.map((group) => [group.label, group]))
    for (const label of Object.keys(availableModels)) {
      if (byLabel.has(label)) continue
      const provider: Provider = /deepseek/i.test(label)
        ? 'deepseek'
        : /openai/i.test(label)
          ? 'openai'
          : /claude|anthropic/i.test(label)
            ? 'anthropic'
            : label === 'Antigravity'
              ? 'google'
              : 'custom'
      byLabel.set(label, { provider, label, models: [] })
    }
    for (const [label, provider] of [
      ['OpenAI', 'openai'],
      ['Claude', 'anthropic'],
      ['DeepSeek', 'deepseek'],
      ['Antigravity', 'google'],
    ] as const) {
      if (!byLabel.has(label)) byLabel.set(label, { provider, label, models: [] })
    }
    const all = [...byLabel.values()]
    const rank = (group: ModelGroup): number =>
      group.label === 'OpenAI'
        ? 0
        : group.label === 'Claude'
          ? 1
          : group.label === 'DeepSeek'
            ? 2
            : 3
    return all.sort((left, right) => rank(left) - rank(right))
  })()
  const globalDefaultModel = settings.models.find(
    (model) => model.id === settings.defaultModelId,
  )
  const globalEfforts = globalDefaultModel?.efforts?.length
    ? globalDefaultModel.efforts
    : ['low', 'medium', 'high']
  const globalEffort = globalEfforts.includes(settings.defaultEffort)
    ? settings.defaultEffort
    : (globalDefaultModel?.defaultEffort ?? globalEfforts[0])
  const planningModel = settings.models.find(
    (model) => model.id === settings.planningModelId,
  )
  const planningEfforts = planningModel?.efforts?.length
    ? planningModel.efforts
    : ['low', 'medium', 'high']
  const planningEffort = planningEfforts.includes(settings.planningEffort)
    ? settings.planningEffort
    : (planningModel?.defaultEffort ?? planningEfforts[0])
  // Whether every other default already matches the project default.
  const defaultUsedEverywhere =
    settings.planningModelId === settings.defaultModelId &&
    settings.planningEffort === globalEffort &&
    settings.commitMessageModelId === settings.defaultModelId &&
    settings.commitMessageEffort === globalEffort &&
    scopedTypes
      .filter((type) => !type.archivedAt)
      .every((type) => {
        const { start } = agentTypeStartModel({ settings, type })
        return start.modelId === settings.defaultModelId && start.effort === globalEffort
      })
  const commitModel = settings.models.find(
    (model) => model.id === settings.commitMessageModelId,
  )
  const commitEfforts = commitModel?.efforts?.length
    ? commitModel.efforts
    : ['low', 'medium', 'high']
  const commitEffort = commitEfforts.includes(settings.commitMessageEffort)
    ? settings.commitMessageEffort
    : (commitModel?.defaultEffort ?? commitEfforts[0])
  const addProviderControl = (
    <PopoverPrimitive.Root>
      <PopoverPrimitive.Trigger asChild>
        <Button>
          <PlusIcon data-icon='inline-start' />
          Add provider
        </Button>
      </PopoverPrimitive.Trigger>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Content
          align='end'
          sideOffset={6}
          className='z-50 rounded-xl border border-border bg-popover p-0 text-popover-foreground shadow-xl ring-1 ring-foreground/10 outline-none'
        >
          <AddProviderDropdown
            groups={providerGroups}
            available={availableModels}
            errors={availableErrors}
            configuredModels={settings.models}
            configuredProviders={settings.configuredProviders}
            onConnect={setConnectProvider}
            importingKey={importingModelKey}
            onAdd={(providerName, model) =>
              void importModel({
                providerName,
                modelId: model.id,
                label: model.name,
                description: model.description,
                efforts: model.efforts,
                defaultEffort: model.defaultEffort,
                makeDefault: false,
              })
            }
          />
        </PopoverPrimitive.Content>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )

  return (
    <div className='flex flex-col gap-6'>
      {view === 'ai-providers' ? (
        <>
          {props.headerActionsTarget ? (
            createPortal(addProviderControl, props.headerActionsTarget)
          ) : (
            <header className='flex flex-wrap items-center justify-between gap-4'>
              <div className='flex flex-col gap-1'>
                <h2 className='text-lg font-semibold tracking-tight'>AI providers</h2>
                <p className='text-sm text-foreground/75'>
                  Configure provider accounts and models for {owner}.
                </p>
              </div>
              {addProviderControl}
            </header>
          )}
          <SetupProviderDialog
            provider={connectProvider}
            onOpenChange={(open) => {
              if (!open) setConnectProvider(null)
            }}
            onChanged={() => {
              void load()
              revalidateProviderUsage()
              window.dispatchEvent(new Event('agent-models-changed'))
            }}
            onConnected={() => setConnectProvider(null)}
          />
        </>
      ) : null}
      {error ? (
        <p role='alert' className='text-sm text-destructive'>
          {error}
        </p>
      ) : null}
      {actionError ? (
        <p role='alert' className='text-sm text-destructive'>
          {actionError}
        </p>
      ) : null}
      {view === 'ai-providers' && availableLoading ? (
        <p className='text-xs text-muted-foreground'>
          Loading models offered by each provider…
        </p>
      ) : null}
      {view === 'ai-providers' && availableErrors.all ? (
        <p role='alert' className='text-sm text-destructive'>
          {availableErrors.all}
        </p>
      ) : null}
      {view === 'defaults' ? (
        <>
          <div className='flex flex-col gap-1'>
            <h2 className='text-lg font-semibold tracking-tight'>Defaults</h2>
            <p className='text-sm text-foreground/75'>
              {scope === 'global'
                ? 'Defaults for projects using Agent Center accounts. Projects can override any of these.'
                : 'Defaults used by new agents, feature planning, and commit messages.'}
            </p>
          </div>
          {inheritsDefaults ? (
            <div className='flex flex-wrap items-center justify-between gap-3 rounded-xl bg-secondary/50 px-4 py-3'>
              <p className='text-xs text-pretty text-foreground/75'>
                {overriddenDefaults.size === 0
                  ? `This project uses the ${inheritedFrom} defaults. Changing one here overrides it for this project only.`
                  : `This project overrides ${overriddenDefaults.size} of the ${inheritedFrom} defaults. The rest follow the ${inheritedFrom} settings.`}
              </p>
              {overriddenDefaults.size > 0 ? (
                <Button
                  size='sm'
                  variant='outline'
                  disabled={resettingDefaults}
                  onClick={() => void resetDefaults()}
                >
                  {resettingDefaults
                    ? 'Resetting…'
                    : inheritedFrom === 'Agent Center'
                      ? 'Reset to Agent Center Defaults'
                      : 'Reset to Shared Defaults'}
                </Button>
              ) : null}
            </div>
          ) : null}
          <DefaultModelRow
            title={scope === 'global' ? 'Agent Center default' : 'Project default'}
            badges={overrideBadge(['defaultModelId', 'defaultEffort'])}
            description='Used for new agents and tasks that do not choose a provider-specific model or effort.'
            footer={
              defaultUsedEverywhere ? (
                <p className='text-xs text-foreground/70'>
                  Used for every agent type, feature planning, and commit messages.
                </p>
              ) : (
                <Button
                  type='button'
                  size='sm'
                  variant='outline'
                  disabled={applyingDefault}
                  onClick={() => void applyDefaultEverywhere()}
                >
                  {applyingDefault ? 'Applying…' : 'Use for everything'}
                </Button>
              )
            }
            modelId={settings.defaultModelId}
            models={settings.models.filter((model) => model.enabled)}
            onModelChange={(value) => void setGlobalDefault(value)}
            modelDisabled={savingGlobalDefault}
            modelAriaLabel={`${scope === 'global' ? 'Agent Center' : 'Project'} default model`}
            effort={globalEffort}
            efforts={globalEfforts}
            onEffortChange={(value) => void setGlobalEffort(value)}
            effortDisabled={savingGlobalEffort}
            effortAriaLabel={`${scope === 'global' ? 'Agent Center' : 'Project'} default effort`}
          />
          {(() => {
            const types = scopedTypes.filter((type) => !type.archivedAt)
            if (types.length === 0) return null
            const enabled = settings.models.filter((model) => model.enabled)
            return (
              <Card>
                <CardContent className='flex flex-col gap-4 p-4'>
                  <div className='min-w-0'>
                    <h2 className='text-sm font-medium'>Agent type defaults</h2>
                    <p className='text-xs text-foreground/70'>
                      Used when a conversation starts from a type. This overrides the
                      type&apos;s own default without editing the type.
                    </p>
                  </div>
                  <div className='flex flex-col gap-2.5'>
                    {types.map((type) => {
                      // What a new conversation of this type starts with, by the
                      // same rule the server applies.
                      const { modelId, effort } = agentTypeStartModel({
                        settings,
                        type,
                      }).start
                      const model = settings.models.find(
                        (candidate) => candidate.id === modelId,
                      )
                      const efforts = model?.efforts?.length
                        ? model.efforts
                        : ['low', 'medium', 'high']
                      return (
                        <DefaultModelRow
                          key={type.id}
                          title={capitalizeName(type.name)}
                          badges={
                            <>
                              {type.builtIn ? (
                                <Badge tone='neutral'>Built-in</Badge>
                              ) : null}
                              {overrideBadge([`typeDefaults:${type.id}`])}
                            </>
                          }
                          description={type.description || type.id}
                          modelId={modelId}
                          models={enabled}
                          onModelChange={(next) =>
                            void setTypeDefault(type.id, { modelId: next })
                          }
                          modelDisabled={savingTypeDefault === type.id}
                          modelAriaLabel={`${capitalizeName(type.name)} default model`}
                          effort={effort}
                          efforts={efforts}
                          onEffortChange={(next) =>
                            void setTypeDefault(type.id, { effort: next })
                          }
                          effortDisabled={savingTypeDefault === type.id}
                          effortAriaLabel={`${capitalizeName(type.name)} default effort`}
                        />
                      )
                    })}
                  </div>
                </CardContent>
              </Card>
            )
          })()}
          <DefaultModelRow
            title='Create feature model'
            badges={overrideBadge(['planningModelId', 'planningEffort'])}
            description='Used by the planning agent when you create a feature. You can still choose another model in the create dialog.'
            modelId={settings.planningModelId}
            models={settings.models.filter((model) => model.enabled)}
            onModelChange={(value) => void setPlanningModel(value)}
            modelDisabled={savingPlanningModel}
            modelAriaLabel='Create feature model'
            effort={planningEffort}
            efforts={planningEfforts}
            onEffortChange={(value) => void setPlanningEffort(value)}
            effortDisabled={savingPlanningEffort}
            effortAriaLabel='Create feature effort'
          />
          <DefaultModelRow
            title='Commit message model'
            badges={overrideBadge(['commitMessageModelId', 'commitMessageEffort'])}
            description='Model and effort used for all AI-generated commit messages.'
            modelId={settings.commitMessageModelId}
            models={settings.models.filter((model) => model.enabled)}
            onModelChange={(value) => void setCommitMessageModel(value)}
            modelDisabled={savingCommitModel}
            modelAriaLabel='Commit message model'
            effort={commitEffort}
            efforts={commitEfforts}
            onEffortChange={(value) => void setCommitMessageEffort(value)}
            effortDisabled={savingCommitEffort}
            effortAriaLabel='Commit message effort'
          />
        </>
      ) : null}
      {view === 'ai-providers' ? (
        <Accordion
          // A new provider set remounts the list so an added provider starts open.
          key={groups.map((group) => group.label).join('|')}
          type='multiple'
          defaultValue={groups.map((group) => group.label)}
          className='flex flex-col gap-4'
        >
          {groups.map((group) => {
            const visible = group.models.filter((model) => model.enabled)
            const defaultModel =
              group.models.find(
                (model) => model.id === settings.providerDefaults[group.label],
              ) ?? visible[0]
            const missingKeyModel = group.models.find(
              (model) => model.auth.type === 'api-key' && !model.hasApiKey,
            )
            const keyModel =
              missingKeyModel ??
              (availableErrors[group.label] && defaultModel?.auth.type === 'api-key'
                ? defaultModel
                : undefined)
            const statusModel = missingKeyModel ?? defaultModel
            const rows: ProviderRow[] = group.models.map((model) => ({
              key: `model:${model.id}`,
              id: model.model,
              name: model.label,
              description: model.description,
              configured: model,
            }))
            const defaultOptions = group.models.filter((model) => model.enabled)
            const defaultValue = defaultModel ? `model:${defaultModel.id}` : ''
            const providerEfforts = defaultModel?.efforts?.length
              ? defaultModel.efforts
              : ['low', 'medium', 'high']
            const providerEffort =
              defaultModel?.defaultEffort &&
              providerEfforts.includes(defaultModel.defaultEffort)
                ? defaultModel.defaultEffort
                : providerEfforts[0]
            const busyProvider =
              savingProviderDefault === group.label ||
              Boolean(importingModelKey?.startsWith(`${group.label}:`))
            return (
              <Card key={group.label} className='gap-0 overflow-hidden py-0'>
                <AccordionItem value={group.label} className='border-0'>
                  <div className='flex flex-col gap-3 px-5 py-4'>
                    <div className='flex flex-wrap items-center justify-between gap-3'>
                      <AccordionTrigger className='flex-none items-center gap-2.5 py-0 hover:no-underline'>
                        <span className='flex min-w-0 flex-wrap items-center gap-2.5'>
                          <ProviderLogo
                            provider={group.provider}
                            className='size-5 text-foreground/85'
                          />
                          <span className='text-base font-semibold text-foreground'>
                            {group.label}
                          </span>
                          <span className='text-xs font-normal text-foreground/65'>
                            {rows.length} {rows.length === 1 ? 'model' : 'models'}
                          </span>
                          {statusModel ? <ModelStatus model={statusModel} /> : null}
                        </span>
                      </AccordionTrigger>
                      {defaultModel ? (
                        <Button
                          type='button'
                          variant='ghost'
                          size='sm'
                          className='text-foreground/75 hover:text-foreground'
                          aria-label={`Configure ${group.label}`}
                          title={`Configure ${group.label}`}
                          onClick={() => openEdit(defaultModel, 'provider')}
                        >
                          <SettingsIcon data-icon='inline-start' />
                          Settings
                        </Button>
                      ) : null}
                    </div>
                    {group.provider === 'openai' ? (
                      <CodexAccountsCard
                        onChanged={() => {
                          revalidateProviderUsage()
                          void load()
                        }}
                      />
                    ) : null}
                    {group.provider === 'anthropic' ? (
                      <ClaudeAccountCard
                        onChanged={() => {
                          revalidateProviderUsage()
                          void load()
                        }}
                      />
                    ) : null}
                  </div>
                  <AccordionContent className='px-5 pt-0 pb-5'>
                    <div className='flex flex-col gap-4'>
                      <div className='rounded-xl bg-secondary/50 px-4 py-3.5'>
                        <h3 className='text-xs font-medium text-foreground/75'>
                          Default configuration
                        </h3>
                        <div className='mt-2.5 flex flex-wrap items-end gap-4'>
                          <div className='flex min-w-0 flex-col gap-1.5'>
                            <span className='text-xs font-medium text-foreground/70'>
                              Default model
                            </span>
                            <Select
                              value={defaultValue}
                              onValueChange={(value) => {
                                if (value.startsWith('model:'))
                                  void setProviderDefault(
                                    group.label,
                                    value.slice('model:'.length),
                                  )
                              }}
                              disabled={defaultOptions.length === 0 || busyProvider}
                            >
                              <SelectTrigger
                                size='sm'
                                className='w-fit min-w-52 max-w-72 bg-background/80'
                                aria-label={`Default model for ${group.label}`}
                              >
                                <SelectValue
                                  placeholder={
                                    defaultOptions.length ? 'Choose a model' : 'No models'
                                  }
                                />
                              </SelectTrigger>
                              <SelectContent>
                                {defaultOptions.map((model) => (
                                  <SelectItem
                                    key={`model:${model.id}`}
                                    value={`model:${model.id}`}
                                  >
                                    {model.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                          {defaultModel ? (
                            <div className='flex flex-col gap-1.5'>
                              <span className='text-xs font-medium text-foreground/70'>
                                Effort
                              </span>
                              <Select
                                value={providerEffort}
                                onValueChange={(value) =>
                                  void setProviderEffort(defaultModel.id, value)
                                }
                                disabled={
                                  busyProvider || savingProviderEffort === defaultModel.id
                                }
                              >
                                <SelectTrigger
                                  size='sm'
                                  className='w-32 bg-background/80'
                                  aria-label={`Default effort for ${group.label}`}
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  {providerEfforts.map((effort) => (
                                    <SelectItem key={effort} value={effort}>
                                      {effortDisplay(effort)}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>
                          ) : null}
                        </div>
                      </div>
                      {defaultModel ? (
                        <ProviderUsageDisplay model={defaultModel} />
                      ) : null}
                      {keyModel ? (
                        <form
                          className='flex flex-col gap-3 rounded-xl bg-secondary/50 p-4 sm:flex-row sm:items-end'
                          onSubmit={(event) => {
                            event.preventDefault()
                            void saveProviderKey(group.label)
                          }}
                        >
                          <Field className='min-w-0 flex-1'>
                            <FieldLabel htmlFor={`provider-api-key-${group.provider}`}>
                              API key
                            </FieldLabel>
                            <Input
                              id={`provider-api-key-${group.provider}`}
                              className='border-input bg-background'
                              type='password'
                              autoComplete='off'
                              placeholder={`Paste your ${group.label} API key`}
                              value={providerKeyDrafts[group.label] ?? ''}
                              onChange={(event) =>
                                setProviderKeyDrafts({
                                  ...providerKeyDrafts,
                                  [group.label]: event.target.value,
                                })
                              }
                              disabled={savingProviderKey === group.label}
                            />
                            <span className='text-xs text-foreground/70'>
                              Saved locally for {owner} and never returned to the browser.
                            </span>
                          </Field>
                          <Button
                            type='submit'
                            size='sm'
                            disabled={
                              savingProviderKey === group.label ||
                              !(providerKeyDrafts[group.label] ?? '').trim()
                            }
                          >
                            {savingProviderKey === group.label ? 'Saving…' : 'Save key'}
                          </Button>
                        </form>
                      ) : null}
                      {availableErrors[group.label] ? (
                        <p className='text-xs text-foreground/70'>
                          Could not load all provider models:{' '}
                          {availableErrors[group.label]}
                        </p>
                      ) : null}
                      <div className='flex flex-col gap-2.5'>
                        <div className='flex items-center justify-between gap-3'>
                          <h3 className='text-sm font-semibold text-foreground'>
                            Models
                          </h3>
                          <PopoverPrimitive.Root>
                            <PopoverPrimitive.Trigger asChild>
                              <Button variant='outline' size='sm'>
                                <PlusIcon data-icon='inline-start' />
                                Add model
                              </Button>
                            </PopoverPrimitive.Trigger>
                            <PopoverPrimitive.Portal>
                              <PopoverPrimitive.Content
                                align='end'
                                sideOffset={6}
                                className='z-50 rounded-xl border border-border bg-popover p-0 text-popover-foreground shadow-xl ring-1 ring-foreground/10 outline-none'
                              >
                                <AddModelDropdown
                                  groups={[group]}
                                  available={availableModels}
                                  errors={availableErrors}
                                  configuredModels={settings.models}
                                  importingKey={importingModelKey}
                                  onAdd={(providerName, model) =>
                                    void importModel({
                                      providerName,
                                      modelId: model.id,
                                      label: model.name,
                                      description: model.description,
                                      efforts: model.efforts,
                                      defaultEffort: model.defaultEffort,
                                      makeDefault: false,
                                    })
                                  }
                                  onCustom={() =>
                                    openCreate(
                                      group.provider,
                                      group.label,
                                      defaultModel?.runtime,
                                    )
                                  }
                                />
                              </PopoverPrimitive.Content>
                            </PopoverPrimitive.Portal>
                          </PopoverPrimitive.Root>
                        </div>
                        <div className='flex flex-col divide-y divide-border/50 rounded-xl bg-secondary/30 px-4'>
                          {rows.map((row) => {
                            const configured = row.configured
                            const isDefault = configured?.id === defaultModel?.id
                            return (
                              <div
                                key={row.key}
                                className='flex items-center justify-between gap-4 py-3'
                              >
                                <div className='flex min-w-0 flex-col gap-0.5'>
                                  <div className='flex flex-wrap items-center gap-2'>
                                    <span className='text-sm font-medium text-foreground'>
                                      {row.name}
                                    </span>
                                    {isDefault ? (
                                      <Badge tone='good'>Default</Badge>
                                    ) : null}
                                    {configured ? null : (
                                      <Badge tone='neutral'>Available</Badge>
                                    )}
                                  </div>
                                  {row.description ? (
                                    <p className='text-xs text-foreground/70'>
                                      {row.description}
                                    </p>
                                  ) : null}
                                </div>
                                {configured ? (
                                  <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                      <Button
                                        type='button'
                                        variant='ghost'
                                        size='icon-sm'
                                        className='shrink-0 text-foreground/70 hover:text-foreground'
                                        aria-label={`Actions for ${row.name}`}
                                      >
                                        <MoreHorizontalIcon className='size-4' />
                                      </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align='end'>
                                      <DropdownMenuItem
                                        onSelect={() => openEdit(configured)}
                                      >
                                        <PencilIcon className='size-3.5' />
                                        Edit
                                      </DropdownMenuItem>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem
                                        variant='destructive'
                                        disabled={settings.models.length <= 1}
                                        onSelect={() => setDeleteTarget(configured)}
                                      >
                                        <Trash2Icon className='size-3.5' />
                                        Delete
                                      </DropdownMenuItem>
                                    </DropdownMenuContent>
                                  </DropdownMenu>
                                ) : null}
                              </div>
                            )
                          })}
                        </div>
                      </div>
                    </div>
                  </AccordionContent>
                </AccordionItem>
              </Card>
            )
          })}
        </Accordion>
      ) : null}

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className='max-h-[calc(100vh-2rem)] overflow-y-auto sm:max-w-lg'>
          <DialogHeader>
            <DialogTitle>
              {editing && editScope === 'provider'
                ? `${editing.providerName} settings`
                : editing
                  ? 'Edit model'
                  : 'Add model'}
            </DialogTitle>
            <DialogDescription>
              {editing && editScope === 'provider'
                ? 'Configure the connection used by all models from this provider.'
                : editing
                  ? 'Update the model name and ID.'
                  : 'Choose a model and configure its connection.'}
            </DialogDescription>
          </DialogHeader>
          <div className='flex flex-col gap-3'>
            {editScope === 'model' ? (
              <>
                <Field>
                  <div className='flex items-center justify-between gap-2'>
                    <FieldLabel htmlFor='model-label'>Name</FieldLabel>
                    <Button
                      type='button'
                      variant='ghost'
                      size='sm'
                      className='h-7 px-2 text-xs'
                      onClick={() => void discoverModels()}
                      disabled={discovering || form.provider === 'custom'}
                    >
                      {discovering ? 'Loading…' : 'Load models'}
                    </Button>
                  </div>
                  <Input
                    className='border-input bg-background'
                    id='model-label'
                    value={form.label}
                    placeholder='GPT-6.1 Terra'
                    onChange={(event) => setForm({ ...form, label: event.target.value })}
                  />
                  {discoverError ? (
                    <p role='alert' className='text-xs text-destructive'>
                      {discoverError}
                    </p>
                  ) : null}
                  {discoveredModels.length ? (
                    <Select value={form.model} onValueChange={selectDiscoveredModel}>
                      <SelectTrigger className='w-full'>
                        <SelectValue placeholder='Choose a model from the provider' />
                      </SelectTrigger>
                      <SelectContent>
                        {discoveredModels.map((model) => (
                          <SelectItem key={model.id} value={model.id}>
                            <span>{model.name}</span>
                            {model.name !== model.id ? (
                              <span className='ml-auto text-xs text-muted-foreground'>
                                {model.id}
                              </span>
                            ) : null}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : null}
                  <span className='text-xs text-muted-foreground'>
                    Choose a loaded model to fill the name and model id from the provider.
                  </span>
                </Field>
                {!editing ? (
                  <div className='grid gap-3 sm:grid-cols-2'>
                    <Field>
                      <FieldLabel htmlFor='model-provider'>Provider</FieldLabel>
                      <Select
                        value={form.provider}
                        onValueChange={(value) => updateProvider(value as Provider)}
                      >
                        <SelectTrigger id='model-provider' className='w-full'>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value='openai'>OpenAI</SelectItem>
                          <SelectItem value='deepseek'>DeepSeek</SelectItem>
                          <SelectItem value='anthropic'>Claude</SelectItem>
                          <SelectItem value='google'>Antigravity</SelectItem>
                          <SelectItem value='custom'>Custom</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor='model-runtime'>Runtime</FieldLabel>
                      <Select
                        value={form.runtime}
                        onValueChange={(value) => updateRuntime(value as Runtime)}
                      >
                        <SelectTrigger id='model-runtime' className='w-full'>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value='codex'>Codex CLI</SelectItem>
                          <SelectItem value='dsh'>DeepSeek harness</SelectItem>
                          <SelectItem value='claude'>Claude Code</SelectItem>
                          <SelectItem value='antigravity'>Antigravity ACP</SelectItem>
                        </SelectContent>
                      </Select>
                    </Field>
                  </div>
                ) : null}
                {!editing && form.provider === 'custom' ? (
                  <Field>
                    <FieldLabel htmlFor='model-provider-name'>Provider name</FieldLabel>
                    <Input
                      className='border-input bg-background'
                      id='model-provider-name'
                      value={form.providerName}
                      placeholder='My gateway'
                      onChange={(event) =>
                        setForm({ ...form, providerName: event.target.value })
                      }
                    />
                  </Field>
                ) : null}
                <Field>
                  <FieldLabel htmlFor='model-id'>Model id</FieldLabel>
                  <Input
                    className='border-input bg-background'
                    id='model-id'
                    value={form.model}
                    placeholder={
                      form.runtime === 'dsh' ? 'deepseek-flash' : 'gpt-6.1-terra'
                    }
                    onChange={(event) => setForm({ ...form, model: event.target.value })}
                  />
                  <span className='text-xs text-muted-foreground'>
                    The id passed to the runtime.
                  </span>
                </Field>
              </>
            ) : null}
            {!editing || editScope === 'provider' ? (
              <>
                {editing ? (
                  <Field>
                    <FieldLabel htmlFor='provider-runtime'>Runtime</FieldLabel>
                    <Select
                      value={form.runtime}
                      onValueChange={(value) => updateRuntime(value as Runtime)}
                    >
                      <SelectTrigger id='provider-runtime' className='w-full'>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value='codex'>Codex CLI</SelectItem>
                        <SelectItem value='dsh'>DeepSeek harness</SelectItem>
                        <SelectItem value='claude'>Claude Code</SelectItem>
                        <SelectItem value='antigravity'>Antigravity ACP</SelectItem>
                      </SelectContent>
                    </Select>
                  </Field>
                ) : null}
                <Field>
                  <FieldLabel htmlFor='model-auth'>Authentication</FieldLabel>
                  <Select
                    value={form.authType}
                    onValueChange={(value) => {
                      setForm({
                        ...form,
                        authType: value as AuthType,
                        clearApiKey: false,
                      })
                      setDiscoveredModels([])
                      setDiscoverError(null)
                    }}
                  >
                    <SelectTrigger id='model-auth' className='w-full'>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value='cli'>CLI sign-in</SelectItem>
                      {form.runtime === 'antigravity' ? null : (
                        <SelectItem value='api-key'>API key</SelectItem>
                      )}
                    </SelectContent>
                  </Select>
                </Field>
                {form.authType === 'api-key' ? (
                  <>
                    <Field>
                      <FieldLabel htmlFor='model-env'>Environment variable</FieldLabel>
                      <Input
                        className='border-input bg-background'
                        id='model-env'
                        value={form.envKey}
                        placeholder='DEEPSEEK_API_KEY'
                        onChange={(event) =>
                          setForm({
                            ...form,
                            envKey: event.target.value.toUpperCase(),
                          })
                        }
                      />
                      <span className='text-xs text-muted-foreground'>
                        The key is passed to the CLI under this variable.
                      </span>
                    </Field>
                    <Field>
                      <FieldLabel htmlFor='model-key'>API key</FieldLabel>
                      <Input
                        className='border-input bg-background'
                        id='model-key'
                        type='password'
                        value={form.apiKey}
                        placeholder={
                          editing?.hasApiKey ? 'Saved key — leave blank to keep' : 'sk-…'
                        }
                        autoComplete='off'
                        onChange={(event) =>
                          setForm({
                            ...form,
                            apiKey: event.target.value,
                            clearApiKey: false,
                          })
                        }
                      />
                    </Field>
                    {editing?.hasApiKey ? (
                      <label className='flex items-center gap-2 text-sm'>
                        <Checkbox
                          checked={form.clearApiKey}
                          onCheckedChange={(checked) =>
                            setForm({ ...form, clearApiKey: checked === true })
                          }
                        />
                        Remove the saved key
                      </label>
                    ) : null}
                    <p className='text-xs text-muted-foreground'>
                      If no key is saved here, the CLI falls back to the {form.envKey}{' '}
                      environment variable.
                    </p>
                  </>
                ) : (
                  <>
                    <p className='text-xs text-muted-foreground'>
                      Uses the existing CLI sign-in. Codex uses your ChatGPT login.
                    </p>
                    {form.runtime === 'dsh' ? (
                      <p className='text-xs text-warning'>
                        The DeepSeek harness runs headless; use an API key unless you
                        provision credentials for the CLI.
                      </p>
                    ) : null}
                  </>
                )}
                <details>
                  <summary className='cursor-pointer text-sm text-muted-foreground'>
                    Advanced
                  </summary>
                  <div className='pt-3'>
                    <Field>
                      <FieldLabel htmlFor='model-command'>Command override</FieldLabel>
                      <Input
                        className='border-input bg-background'
                        id='model-command'
                        value={form.command}
                        placeholder={
                          form.runtime === 'antigravity'
                            ? '/path/to/agy'
                            : form.runtime === 'dsh'
                              ? '/path/to/dsh'
                              : '/path/to/codex'
                        }
                        onChange={(event) =>
                          setForm({ ...form, command: event.target.value })
                        }
                      />
                      <span className='text-xs text-muted-foreground'>
                        Leave blank to use the detected CLI.
                      </span>
                    </Field>
                  </div>
                </details>
              </>
            ) : null}
            {editing && editScope === 'provider' ? (
              <div className='flex flex-col gap-2 rounded-lg border border-destructive/30 p-3 sm:flex-row sm:items-center sm:justify-between'>
                <div className='min-w-0'>
                  <p className='text-sm font-medium'>Remove {editing.providerName}</p>
                  <p className='text-xs text-muted-foreground'>
                    Removes{' '}
                    {
                      settings.models.filter(
                        (model) => model.providerName === editing.providerName,
                      ).length
                    }{' '}
                    model
                    {settings.models.filter(
                      (model) => model.providerName === editing.providerName,
                    ).length === 1
                      ? ''
                      : 's'}{' '}
                    and any saved API keys from {owner}.
                  </p>
                </div>
                <Button
                  type='button'
                  variant='outline'
                  className='text-destructive'
                  disabled={saving}
                  onClick={() => {
                    setRemoveProviderError('')
                    setRemoveProviderTarget(editing.providerName)
                  }}
                >
                  Remove provider
                </Button>
              </div>
            ) : null}
            {formError ? (
              <p role='alert' className='text-sm text-destructive'>
                {formError}
              </p>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              variant='outline'
              onClick={() => setDialogOpen(false)}
              disabled={saving}
            >
              Cancel
            </Button>
            <Button onClick={() => void save()} disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={Boolean(removeProviderTarget)}
        onOpenChange={(open) => {
          if (!open && !removingProvider) {
            setRemoveProviderTarget(null)
            setRemoveProviderError('')
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removeProviderTarget}?</AlertDialogTitle>
            <AlertDialogDescription>
              All{' '}
              {
                settings.models.filter(
                  (model) => model.providerName === removeProviderTarget,
                ).length
              }{' '}
              models from this provider and any saved API keys are removed from {owner}.
              Existing conversations keep their model. This cannot be undone.
              {removingLastProvider
                ? providerSource?.scope === 'project' &&
                  providerSource.source.type === 'own' &&
                  providerSource.globalAvailable
                  ? ' This is the last provider, so this project switches to the Agent Center accounts.'
                  : providerSource?.source.type === 'own' ||
                      providerSource?.scope === 'global'
                    ? ` This is the last provider, so ${owner} has no providers until you add one.`
                    : ''
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {removeProviderError ? (
            <p role='alert' className='text-sm text-destructive'>
              {removeProviderError}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removingProvider}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={removingProvider}
              onClick={(event) => {
                event.preventDefault()
                void removeProvider()
              }}
            >
              {removingProvider ? 'Removing…' : 'Remove provider'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete {deleteTarget?.label}?</AlertDialogTitle>
            <AlertDialogDescription>
              The model is removed from {owner}. Its saved API key is removed from this
              model in {owner}. This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()}>Delete</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
