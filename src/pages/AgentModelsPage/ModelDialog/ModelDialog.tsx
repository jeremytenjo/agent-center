import { Button } from '../../../components/ui/button'
import { Checkbox } from '../../../components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '../../../components/ui/dialog'
import { Field, FieldLabel } from '../../../components/ui/field'
import { Input } from '../../../components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../../../components/ui/select'
import { type AuthType, type Provider, type Runtime } from '../agentModelsForm'
import type { AgentModelsView } from '../deriveAgentModelsView/deriveAgentModelsView'

export function ModelDialog({ model }: { model: AgentModelsView }) {
  const {
    dialogOpen,
    setDialogOpen,
    editing,
    editScope,
    discoverModels,
    discovering,
    form,
    setForm,
    discoverError,
    discoveredModels,
    selectDiscoveredModel,
    updateProvider,
    updateRuntime,
    setDiscoveredModels,
    setDiscoverError,
    settings,
    owner,
    saving,
    setRemoveProviderError,
    setRemoveProviderTarget,
    formError,
    save,
  } = model
  return (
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
                <div className='grid grid-cols-1 gap-3 @[560px]:grid-cols-2'>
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
            <div className='flex flex-col gap-2 rounded-lg border border-destructive/30 p-3 @[560px]:flex-row @[560px]:items-center @[560px]:justify-between'>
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
  )
}
