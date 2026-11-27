import { useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import useSWR from 'swr'
import {
  ArrowLeftIcon,
  ChevronRightIcon,
  Loader2Icon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  RefreshCwIcon,
  SearchIcon,
  SettingsIcon,
  Trash2Icon,
} from 'lucide-react'
import { Popover as PopoverPrimitive } from 'radix-ui'
import { cn } from 'cn'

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
import {
  effectiveUsageWindows,
  formatResetCountdown,
  usageWindowLabel,
  visibleUsageWindows,
} from '../../components/ProviderUsageStatus/utils/providerUsageDisplay'
import { CodexAccountsCard } from '../../components/CodexAccounts/CodexAccountsCard'
import { ClaudeAccountCard } from '../../components/ClaudeAccount/ClaudeAccountCard/ClaudeAccountCard'
import { SetupProviderDialog } from '../../components/ProjectSetup/SetupProviderDialog/SetupProviderDialog'
import type { SetupProviderChoice } from '../../components/ProjectSetup/SetupProviderConnect/SetupProviderConnect'
import type {
  AgentModelSettingsView,
  AgentModelSummary,
} from '../../schemas/agentModel.schema'
import type { AgentType } from '../../schemas/agentType.schema'
import { useNow } from '../../hooks/useNow/useNow'
import {
  revalidateProviderUsage,
  useProviderUsage,
} from '../../hooks/useProviderUsage/useProviderUsage'
import { groupAgentModels } from '../../lib/agentModels'
import { capitalizeName } from '../../lib/formatName'
import { apiDelete, apiGet, apiPost } from '../../utils/api'
import { useProviderScope } from '../../components/ProviderScope/ProviderScope'
import { useProviderSource } from '../AgentSettingsPage/ProviderSourceSettings/ProviderSourceSettings'

const effortDisplay = (value: string): string =>
  value === 'xhigh'
    ? 'XHigh'
    : value === 'minimal'
      ? 'Minimal'
      : value.charAt(0).toUpperCase() + value.slice(1)

type Provider = AgentModelSummary['provider']
type Runtime = AgentModelSummary['runtime']
type AuthType = 'cli' | 'api-key'
type DiscoveredModel = {
  id: string
  name: string
  description?: string
  efforts?: string[]
  defaultEffort?: string
}
type AvailableModelsResponse = {
  providers: Record<string, DiscoveredModel[]>
  errors: Record<string, string>
}
type ProviderRow = {
  key: string
  id: string
  name: string
  description?: string
  configured?: AgentModelSummary
}

type ModelForm = {
  label: string
  description: string
  provider: Provider
  providerName: string
  model: string
  runtime: Runtime
  authType: AuthType
  envKey: string
  apiKey: string
  clearApiKey: boolean
  command: string
  enabled: boolean
}

const providerPresets: Record<Provider, { providerName: string; runtime: Runtime }> = {
  openai: { providerName: 'OpenAI', runtime: 'codex' },
  deepseek: { providerName: 'DeepSeek', runtime: 'dsh' },
  anthropic: { providerName: 'Claude', runtime: 'claude' },
  custom: { providerName: '', runtime: 'codex' },
}

const emptyForm = (): ModelForm => ({
  label: '',
  description: '',
  provider: 'openai',
  providerName: 'OpenAI',
  model: '',
  runtime: 'codex',
  authType: 'cli',
  envKey: 'OPENAI_API_KEY',
  apiKey: '',
  clearApiKey: false,
  command: '',
  enabled: true,
})

const formForModel = (model: AgentModelSummary): ModelForm => ({
  label: model.label,
  description: model.description,
  provider: model.provider,
  providerName: model.providerName,
  model: model.model,
  runtime: model.runtime,
  authType: model.auth.type,
  envKey:
    model.auth.type === 'api-key'
      ? model.auth.envKey
      : model.runtime === 'dsh'
        ? 'DEEPSEEK_API_KEY'
        : 'OPENAI_API_KEY',
  apiKey: '',
  clearApiKey: false,
  command: model.command ?? '',
  enabled: model.enabled,
})

function ModelStatus(props: { model: AgentModelSummary }) {
  if (!props.model.enabled) return <Badge tone='neutral'>Hidden</Badge>
  if (!props.model.commandAvailable) return <Badge tone='warn'>CLI not found</Badge>
  if (props.model.auth.type === 'api-key' && !props.model.hasApiKey)
    return <Badge tone='warn'>Needs API key</Badge>
  if (
    (props.model.runtime === 'codex' || props.model.runtime === 'claude') &&
    props.model.auth.type === 'cli' &&
    props.model.signedIn === false
  )
    return <Badge tone='warn'>Sign-in required</Badge>
  return <Badge tone='good'>Ready</Badge>
}

const LOW_USAGE_THRESHOLD = 30

function ProviderUsageDisplay(props: { model: AgentModelSummary }) {
  const { now } = useNow()
  const { usage, error, isLoading, supported, refresh } = useProviderUsage({
    model: props.model,
  })
  if (!supported) return null
  const effective =
    usage?.kind === 'limits' ? effectiveUsageWindows({ windows: usage.windows }) : null
  const visibleWindows = effective ? visibleUsageWindows(effective).windows : []
  return (
    <div
      className='rounded-xl bg-secondary/50 px-4 py-3.5'
      aria-label={`${props.model.providerName} usage`}
    >
      <div className='flex items-center justify-between gap-3'>
        <h3 className='text-xs font-medium text-foreground/75'>
          {usage?.kind === 'balance' ? 'Available balance' : 'Usage limits'}
        </h3>
        <Button
          type='button'
          variant='ghost'
          size='icon-sm'
          className='size-6 text-foreground/70 hover:text-foreground'
          aria-label={`Refresh ${props.model.providerName} usage`}
          title='Refresh usage'
          onClick={() => refresh()}
        >
          <RefreshCwIcon className='size-3.5' />
        </Button>
      </div>
      {isLoading ? (
        <p className='mt-2 text-xs text-foreground/70'>Loading…</p>
      ) : error ? (
        <p className='mt-2 text-xs text-foreground/70'>Usage unavailable</p>
      ) : usage?.kind === 'balance' ? (
        <div className='mt-2 flex flex-wrap gap-5'>
          {usage.balances.map((balance) => (
            <p key={balance.currency} className='text-base font-semibold tabular-nums'>
              {balance.total}{' '}
              <span className='text-xs font-normal text-foreground/70'>
                {balance.currency}
              </span>
            </p>
          ))}
        </div>
      ) : usage?.kind === 'limits' ? (
        <div className='mt-3 grid gap-4 sm:grid-cols-2'>
          {visibleWindows.map((window) => {
            const { label } = usageWindowLabel({ minutes: window.minutes })
            const low = window.remaining <= LOW_USAGE_THRESHOLD || window.blockedByWeekly
            return (
              <div
                key={`${window.minutes}-${window.resetsAt}`}
                className='flex min-w-0 flex-col gap-2'
              >
                <div className='flex items-baseline justify-between gap-3'>
                  <span className='text-xs font-medium text-foreground/80'>{label}</span>
                  <span className='flex items-baseline gap-1 tabular-nums'>
                    <span
                      className={cn(
                        'text-base font-semibold',
                        low ? 'text-warning' : 'text-foreground',
                      )}
                    >
                      {window.remaining}%
                    </span>
                    <span
                      className={cn(
                        'text-xs font-normal',
                        low ? 'text-warning/85' : 'text-foreground/70',
                      )}
                    >
                      left
                    </span>
                  </span>
                </div>
                <div
                  className='h-2 overflow-hidden rounded-full bg-background/80'
                  role='progressbar'
                  aria-label={`${label} usage remaining`}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={window.remaining}
                >
                  <div
                    className={cn(
                      'h-full rounded-full transition-[width]',
                      low ? 'bg-warning' : 'bg-foreground/75',
                    )}
                    style={{ width: `${window.remaining}%` }}
                  />
                </div>
                {window.resetsAt ? (
                  <span
                    className='text-xs text-foreground/65'
                    title={new Date(window.resetsAt * 1000).toLocaleString()}
                  >
                    {`Resets in ${formatResetCountdown({ resetsAt: window.resetsAt, now })}`}
                    {window.blockedByWeekly ? ' · weekly limit reached' : ''}
                  </span>
                ) : null}
              </div>
            )
          })}
        </div>
      ) : null}
    </div>
  )
}

type ModelGroup = ReturnType<typeof groupAgentModels>[number]

function AddModelDropdown(props: {
  groups: ModelGroup[]
  available: Record<string, DiscoveredModel[]>
  errors: Record<string, string>
  configuredModels: AgentModelSummary[]
  importingKey: string | null
  onAdd: (providerName: string, model: DiscoveredModel) => void
  onCustom?: () => void
  onBack?: () => void
  title?: string
  showCustom?: boolean
}) {
  const [query, setQuery] = useState('')
  const needle = query.trim().toLowerCase()
  const grouped = props.groups.map((group) => ({
    group,
    available: (props.available[group.label] ?? [])
      .filter(
        (model) =>
          !props.configuredModels.some(
            (configured) =>
              configured.providerName === group.label &&
              (configured.model === model.id || configured.id === model.id),
          ),
      )
      .filter(
        (model) =>
          !needle ||
          [model.id, model.name, model.description ?? '']
            .join(' ')
            .toLowerCase()
            .includes(needle),
      ),
  }))
  const total = grouped.reduce((sum, entry) => sum + entry.available.length, 0)
  return (
    <div className='flex max-h-[min(26rem,var(--radix-popover-content-available-height))] w-80 flex-col overflow-hidden'>
      <div className='flex items-center gap-1 px-2 py-2'>
        {props.onBack ? (
          <button
            type='button'
            aria-label='Back to providers'
            onClick={props.onBack}
            className='rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground'
          >
            <ArrowLeftIcon className='size-3.5' />
          </button>
        ) : null}
        <p className='text-xs font-medium text-muted-foreground'>
          {props.title ?? 'Add from a provider'}
        </p>
      </div>
      <div className='px-2 pb-2'>
        <div className='relative'>
          <SearchIcon
            aria-hidden='true'
            className='pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-muted-foreground'
          />
          <Input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder='Search models'
            aria-label='Search models'
            className='h-8 bg-muted/40 pl-7 text-xs'
            autoFocus
          />
        </div>
      </div>
      <div className='min-h-0 flex-1 overflow-y-auto px-1'>
        {needle && total === 0 ? (
          <p className='px-2 py-6 text-center text-xs text-muted-foreground'>
            No models match “{query.trim()}”.
          </p>
        ) : null}
        {grouped.map(({ group, available }) => {
          if (needle && available.length === 0) return null
          return (
            <div key={group.label} className='pb-1'>
              <div className='flex items-center gap-1.5 px-2 py-1.5'>
                <ProviderLogo
                  provider={group.provider}
                  className='size-3.5 text-muted-foreground'
                />
                <span className='text-xs font-medium'>{group.label}</span>
                {available.length > 0 ? (
                  <span className='ml-auto text-[11px] text-muted-foreground'>
                    {available.length} available
                  </span>
                ) : null}
              </div>
              {available.length > 0 ? (
                available.map((model) => {
                  const importing = props.importingKey === `${group.label}:${model.id}`
                  return (
                    <PopoverPrimitive.Close asChild key={model.id}>
                      <button
                        type='button'
                        onClick={() => props.onAdd(group.label, model)}
                        disabled={Boolean(props.importingKey)}
                        className='flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-muted disabled:opacity-50'
                      >
                        <span className='flex min-w-0 flex-1 flex-col'>
                          <span className='truncate text-xs font-medium'>
                            {model.name}
                          </span>
                          {model.description ? (
                            <span className='truncate text-[11px] text-muted-foreground'>
                              {model.description}
                            </span>
                          ) : null}
                        </span>
                        {importing ? (
                          <Loader2Icon
                            aria-hidden='true'
                            className='size-3.5 shrink-0 animate-spin text-muted-foreground'
                          />
                        ) : (
                          <PlusIcon
                            aria-hidden='true'
                            className='size-3.5 shrink-0 text-muted-foreground'
                          />
                        )}
                      </button>
                    </PopoverPrimitive.Close>
                  )
                })
              ) : (
                <p className='px-2 pb-1.5 text-[11px] text-muted-foreground'>
                  {props.errors[group.label] ?? 'All offered models are added.'}
                </p>
              )}
            </div>
          )
        })}
      </div>
      {props.showCustom === false || !props.onCustom ? null : (
        <div className='border-t border-border p-1'>
          <PopoverPrimitive.Close asChild>
            <button
              type='button'
              onClick={props.onCustom}
              className='flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-muted'
            >
              <PlusIcon aria-hidden='true' className='size-3.5 text-muted-foreground' />
              <span className='flex flex-col'>
                <span className='font-medium'>Custom model…</span>
                <span className='text-[11px] text-muted-foreground'>
                  Configure a model manually for this provider
                </span>
              </span>
            </button>
          </PopoverPrimitive.Close>
        </div>
      )}
    </div>
  )
}

function AddProviderDropdown(props: {
  groups: ModelGroup[]
  available: Record<string, DiscoveredModel[]>
  errors: Record<string, string>
  configuredModels: AgentModelSummary[]
  configuredProviders: string[]
  importingKey: string | null
  onAdd: (providerName: string, model: DiscoveredModel) => void
  onConnect: (provider: SetupProviderChoice) => void
}) {
  const [selected, setSelected] = useState<string | null>(null)
  const group = selected
    ? props.groups.find((candidate) => candidate.label === selected)
    : undefined
  if (group)
    return (
      <AddModelDropdown
        groups={[group]}
        available={props.available}
        errors={props.errors}
        configuredModels={props.configuredModels}
        importingKey={props.importingKey}
        onAdd={props.onAdd}
        onBack={() => setSelected(null)}
        title='Add a model'
        showCustom={false}
      />
    )
  const availableCount = (label: string): number =>
    (props.available[label] ?? []).filter(
      (model) =>
        !props.configuredModels.some(
          (configured) =>
            configured.providerName === label &&
            (configured.model === model.id || configured.id === model.id),
        ),
    ).length
  return (
    <div className='flex max-h-[min(26rem,var(--radix-popover-content-available-height))] w-72 flex-col overflow-hidden'>
      <p className='px-3 py-2 text-xs font-medium text-muted-foreground'>Providers</p>
      <div className='min-h-0 flex-1 overflow-y-auto px-1'>
        {props.groups.map((candidate) => {
          // A provider that is not set up has no account or key yet, so its
          // discovered models and lookup errors do not apply to this project.
          const connectChoice: SetupProviderChoice | null =
            props.configuredProviders.includes(candidate.label)
              ? null
              : candidate.provider === 'openai'
                ? 'openai'
                : candidate.provider === 'anthropic'
                  ? 'claude'
                  : candidate.provider === 'deepseek'
                    ? 'deepseek'
                    : null
          if (connectChoice)
            return (
              <PopoverPrimitive.Close asChild key={candidate.label}>
                <button
                  type='button'
                  onClick={() => props.onConnect(connectChoice)}
                  className='flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted'
                >
                  <ProviderLogo
                    provider={candidate.provider}
                    className='size-4 shrink-0 text-muted-foreground'
                  />
                  <span className='flex min-w-0 flex-1 flex-col'>
                    <span className='text-sm font-medium'>{candidate.label}</span>
                    <span className='text-[11px] text-muted-foreground'>
                      {connectChoice === 'openai' || connectChoice === 'claude'
                        ? 'Not set up · Sign in to connect'
                        : 'Not set up · Add an API key to connect'}
                    </span>
                  </span>
                  <ChevronRightIcon
                    aria-hidden='true'
                    className='size-3.5 shrink-0 text-muted-foreground'
                  />
                </button>
              </PopoverPrimitive.Close>
            )
          const count = availableCount(candidate.label)
          return (
            <button
              key={candidate.label}
              type='button'
              onClick={() => setSelected(candidate.label)}
              className='flex w-full items-center gap-2 rounded-lg px-2 py-2 text-left transition-colors hover:bg-muted'
            >
              <ProviderLogo
                provider={candidate.provider}
                className='size-4 shrink-0 text-muted-foreground'
              />
              <span className='flex min-w-0 flex-1 flex-col'>
                <span className='text-sm font-medium'>{candidate.label}</span>
                <span className='text-[11px] text-muted-foreground'>
                  {props.errors[candidate.label] ?? `${count} available`}
                </span>
              </span>
              <ChevronRightIcon
                aria-hidden='true'
                className='size-3.5 shrink-0 text-muted-foreground'
              />
            </button>
          )
        })}
      </div>
    </div>
  )
}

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
    scope === 'project' && Boolean(providerSource) && providerSource?.source.type !== 'own'
  const inheritedFrom = providerSource?.source.type === 'global' ? 'Agent Center' : 'shared'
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
      envKey: defaults.runtime === 'dsh' ? 'DEEPSEEK_API_KEY' : 'OPENAI_API_KEY',
    })
    setDiscoveredModels([])
    setDiscoverError(null)
  }
  const updateRuntime = (runtime: Runtime): void => {
    setForm({
      ...form,
      runtime,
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
            : await apiPost<AgentModelSettingsView>({ path: '/api/agent-models', body }),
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
            : 'custom'
      byLabel.set(label, { provider, label, models: [] })
    }
    for (const [label, provider] of [
      ['OpenAI', 'openai'],
      ['Claude', 'anthropic'],
      ['DeepSeek', 'deepseek'],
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
        const current = settings.typeDefaults[type.id]
        return (
          (current?.modelId ?? type.defaultModelId) === settings.defaultModelId &&
          (current?.effort ?? type.defaultEffort) === globalEffort
        )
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
          <Card>
            <CardContent className='flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between'>
              <div className='min-w-0'>
                <h2 className='flex items-center gap-2 text-sm font-medium'>
                  {scope === 'global' ? 'Agent Center default' : 'Project default'}
                  {overrideBadge(['defaultModelId', 'defaultEffort'])}
                </h2>
                <p className='text-xs text-foreground/70'>
                  Used for new agents and tasks that do not choose a provider-specific
                  model or effort.
                </p>
                {defaultUsedEverywhere ? (
                  <p className='mt-2 text-xs text-foreground/70'>
                    Used for every agent type, feature planning, and commit messages.
                  </p>
                ) : (
                  <Button
                    type='button'
                    size='sm'
                    variant='outline'
                    className='mt-2'
                    disabled={applyingDefault}
                    onClick={() => void applyDefaultEverywhere()}
                  >
                    {applyingDefault ? 'Applying…' : 'Use for everything'}
                  </Button>
                )}
              </div>
              <div className='flex flex-wrap items-center gap-2'>
                <Select
                  value={settings.defaultModelId}
                  onValueChange={(value) => void setGlobalDefault(value)}
                  disabled={savingGlobalDefault}
                >
                  <SelectTrigger
                    className='w-full sm:w-64'
                    aria-label={`${scope === 'global' ? 'Agent Center' : 'Project'} default model`}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {settings.models
                      .filter((model) => model.enabled)
                      .map((model) => (
                        <SelectItem key={model.id} value={model.id}>
                          {model.label}
                          <span className='ml-auto text-xs text-muted-foreground'>
                            {model.providerName}
                          </span>
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                <span className='text-xs text-foreground/70'>Effort</span>
                <Select
                  value={globalEffort}
                  onValueChange={(value) => void setGlobalEffort(value)}
                  disabled={savingGlobalEffort}
                >
                  <SelectTrigger
                    className='w-28'
                    aria-label={`${scope === 'global' ? 'Agent Center' : 'Project'} default effort`}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {globalEfforts.map((effort) => (
                      <SelectItem key={effort} value={effort}>
                        {effortDisplay(effort)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>
          {(() => {
            const types = scopedTypes.filter((type) => !type.archivedAt)
            if (types.length === 0) return null
            const enabled = settings.models.filter((model) => model.enabled)
            const enabledIds = new Set(enabled.map((model) => model.id))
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
                      const value = settings.typeDefaults[type.id]
                      const requestedModel = value?.modelId ?? type.defaultModelId
                      const modelId = enabledIds.has(requestedModel)
                        ? requestedModel
                        : settings.defaultModelId
                      const model = settings.models.find(
                        (candidate) => candidate.id === modelId,
                      )
                      const efforts = model?.efforts?.length
                        ? model.efforts
                        : ['low', 'medium', 'high']
                      const requestedEffort = value?.effort ?? type.defaultEffort
                      const effort = efforts.includes(requestedEffort)
                        ? requestedEffort
                        : model?.defaultEffort && efforts.includes(model.defaultEffort)
                          ? model.defaultEffort
                          : efforts[0]
                      return (
                        <div
                          key={type.id}
                          className='flex flex-col gap-3 rounded-xl border border-border/60 bg-secondary/30 px-4 py-2.5 lg:flex-row lg:items-center lg:gap-4'
                        >
                          <div className='flex shrink-0 items-center gap-2'>
                            <span className='text-sm font-semibold text-foreground'>
                              {capitalizeName(type.name)}
                            </span>
                            {type.builtIn ? <Badge tone='neutral'>Built-in</Badge> : null}
                            {overrideBadge([`typeDefaults:${type.id}`])}
                          </div>
                          <span
                            className='hidden h-4 w-px shrink-0 bg-border lg:block'
                            aria-hidden='true'
                          />
                          <p
                            className='min-w-0 flex-1 truncate text-xs text-foreground/70'
                            title={type.description || type.id}
                          >
                            {type.description || type.id}
                          </p>
                          <span
                            className='hidden h-4 w-px shrink-0 bg-border lg:block'
                            aria-hidden='true'
                          />
                          <div className='flex shrink-0 flex-wrap items-center gap-2.5'>
                            <Select
                              value={modelId}
                              onValueChange={(next) =>
                                void setTypeDefault(type.id, { modelId: next })
                              }
                              disabled={savingTypeDefault === type.id}
                            >
                              <SelectTrigger
                                size='sm'
                                className='w-full bg-background/60 sm:w-56'
                                aria-label={`${capitalizeName(type.name)} default model`}
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {enabled.map((candidate) => (
                                  <SelectItem key={candidate.id} value={candidate.id}>
                                    {candidate.label}
                                    <span className='ml-auto text-xs text-foreground/65'>
                                      {candidate.providerName}
                                    </span>
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                            <span className='text-xs text-foreground/70'>Effort</span>
                            <Select
                              value={effort}
                              onValueChange={(next) =>
                                void setTypeDefault(type.id, { effort: next })
                              }
                              disabled={savingTypeDefault === type.id}
                            >
                              <SelectTrigger
                                size='sm'
                                className='w-28 bg-background/60'
                                aria-label={`${capitalizeName(type.name)} default effort`}
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {efforts.map((candidate) => (
                                  <SelectItem key={candidate} value={candidate}>
                                    {effortDisplay(candidate)}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </CardContent>
              </Card>
            )
          })()}
          <Card>
            <CardContent className='flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between'>
              <div className='min-w-0'>
                <h2 className='flex items-center gap-2 text-sm font-medium'>
                  Create feature model
                  {overrideBadge(['planningModelId', 'planningEffort'])}
                </h2>
                <p className='text-xs text-foreground/70'>
                  Used by the planning agent when you create a feature. You can still
                  choose another model in the create dialog.
                </p>
              </div>
              <div className='flex flex-wrap items-center gap-2'>
                <Select
                  value={settings.planningModelId}
                  onValueChange={(value) => void setPlanningModel(value)}
                  disabled={savingPlanningModel}
                >
                  <SelectTrigger
                    className='w-full sm:w-64'
                    aria-label='Create feature model'
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {settings.models
                      .filter((model) => model.enabled)
                      .map((model) => (
                        <SelectItem key={model.id} value={model.id}>
                          {model.label}
                          <span className='ml-auto text-xs text-muted-foreground'>
                            {model.providerName}
                          </span>
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                <span className='text-xs text-foreground/70'>Effort</span>
                <Select
                  value={planningEffort}
                  onValueChange={(value) => void setPlanningEffort(value)}
                  disabled={savingPlanningEffort}
                >
                  <SelectTrigger className='w-28' aria-label='Create feature effort'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {planningEfforts.map((effort) => (
                      <SelectItem key={effort} value={effort}>
                        {effortDisplay(effort)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>
          <Card>
            <CardContent className='flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between'>
              <div className='min-w-0'>
                <h2 className='flex items-center gap-2 text-sm font-medium'>
                  Commit message model
                  {overrideBadge(['commitMessageModelId', 'commitMessageEffort'])}
                </h2>
                <p className='text-xs text-foreground/70'>
                  Model used by Source control to generate commit messages.
                </p>
              </div>
              <div className='flex flex-wrap items-center gap-2'>
                <Select
                  value={settings.commitMessageModelId}
                  onValueChange={(value) => void setCommitMessageModel(value)}
                  disabled={savingCommitModel}
                >
                  <SelectTrigger
                    className='w-full sm:w-64'
                    aria-label='Commit message model'
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {settings.models
                      .filter((model) => model.enabled)
                      .map((model) => (
                        <SelectItem key={model.id} value={model.id}>
                          {model.label}
                          <span className='ml-auto text-xs text-muted-foreground'>
                            {model.providerName}
                          </span>
                        </SelectItem>
                      ))}
                  </SelectContent>
                </Select>
                <span className='text-xs text-foreground/70'>Effort</span>
                <Select
                  value={commitEffort}
                  onValueChange={(value) => void setCommitMessageEffort(value)}
                  disabled={savingCommitEffort}
                >
                  <SelectTrigger className='w-28' aria-label='Commit message effort'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {commitEfforts.map((effort) => (
                      <SelectItem key={effort} value={effort}>
                        {effortDisplay(effort)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </CardContent>
          </Card>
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
                              Saved locally for {owner} and never returned to the
                              browser.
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
                          <SelectItem value='claude'>Claude Code</SelectItem>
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
                      <SelectItem value='api-key'>API key</SelectItem>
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
                          setForm({ ...form, envKey: event.target.value.toUpperCase() })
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
                          form.runtime === 'dsh' ? '/path/to/dsh' : '/path/to/codex'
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
              models from this provider and any saved API keys are removed from{' '}
              {owner}. Existing conversations keep their model. This cannot be undone.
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
              The model is removed from {owner}. Its saved API key is removed from
              this model in {owner}. This cannot be undone.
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
