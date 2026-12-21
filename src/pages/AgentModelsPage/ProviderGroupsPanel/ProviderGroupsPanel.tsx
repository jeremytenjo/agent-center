import {
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  SettingsIcon,
  Trash2Icon,
} from 'lucide-react'
import { Popover as PopoverPrimitive } from 'radix-ui'
import { Badge } from '../../../components/ui/Ui'
import { ProviderTabs } from '../ProviderTabs/ProviderTabs'
import { Button } from '../../../components/ui/button'
import { Card } from '../../../components/ui/card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../../../components/ui/dropdown-menu'
import { Field, FieldLabel } from '../../../components/ui/field'
import { Input } from '../../../components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/ui/select'
import { ProviderLogo } from '../../../components/ProviderLogo/ProviderLogo'
import { CodexAccountsCard } from '../../../components/CodexAccounts/CodexAccountsCard'
import { ClaudeAccountCard } from '../../../components/ClaudeAccount/ClaudeAccountCard/ClaudeAccountCard'
import { revalidateProviderUsage } from '../../../hooks/useProviderUsage/useProviderUsage'
import { type ProviderRow, effortDisplay } from '../agentModelsForm'
import { ModelStatus, ProviderUsageDisplay } from '../ModelStatus/ModelStatus'
import { AddModelDropdown } from '../AddModelDropdown/AddModelDropdown'
import type { AgentModelsView } from '../deriveAgentModelsView/deriveAgentModelsView'

export function ProviderGroupsPanel({ model }: { model: AgentModelsView }) {
  const {
    groups,
    settings,
    availableErrors,
    savingProviderDefault,
    importingModelKey,
    openEdit,
    load,
    setProviderDefault,
    setProviderEffort,
    savingProviderEffort,
    saveProviderKey,
    providerKeyDrafts,
    setProviderKeyDrafts,
    savingProviderKey,
    owner,
    availableModels,
    importModel,
    openCreate,
    setDeleteTarget,
  } = model
  return (
    <ProviderTabs
      groups={groups}
      renderGroup={(group) => {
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
            <div className='flex flex-col gap-3 px-5 py-4'>
              <div className='flex flex-wrap items-center justify-between gap-3'>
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
            <div className='px-5 pt-0 pb-5'>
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
                {defaultModel ? <ProviderUsageDisplay model={defaultModel} /> : null}
                {keyModel ? (
                  <form
                    className='flex flex-col gap-3 rounded-xl bg-secondary/50 p-4 @[560px]:flex-row @[560px]:items-end'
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
                    Could not load all provider models: {availableErrors[group.label]}
                  </p>
                ) : null}
                <div className='flex flex-col gap-2.5'>
                  <div className='flex items-center justify-between gap-3'>
                    <h3 className='text-sm font-semibold text-foreground'>Models</h3>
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
                              {isDefault ? <Badge tone='good'>Default</Badge> : null}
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
                                <DropdownMenuItem onSelect={() => openEdit(configured)}>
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
            </div>
          </Card>
        )
      }}
    />
  )
}
