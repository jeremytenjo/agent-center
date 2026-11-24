import { useState } from 'react'
import { ArrowLeftIcon } from 'lucide-react'

import { CodexAccountsCard } from '../../CodexAccounts/CodexAccountsCard'
import { ProviderLogo } from '../../ProviderLogo/ProviderLogo'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { apiPost } from '../../../utils/api'
import type { AgentModelSettingsView } from '../../../schemas/agentModel.schema'

type ProviderChoice = 'openai' | 'deepseek'

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

/** Apply the chosen provider to the project, not just to the setup chat. */
async function selectProjectModel(props: {
  settings: AgentModelSettingsView
  providerName: string
}): Promise<void> {
  const preferredId = props.settings.providerDefaults[props.providerName]
  const model =
    props.settings.models.find((candidate) => candidate.id === preferredId) ??
    props.settings.models.find(
      (candidate) => candidate.providerName === props.providerName && candidate.enabled,
    ) ??
    props.settings.models.find(
      (candidate) => candidate.providerName === props.providerName,
    )
  if (!model) return
  await apiPost({
    path: `/api/agent-models/${encodeURIComponent(model.id)}/default`,
    body: {},
  })
}

/** Inline provider setup shown while the project has no usable model. */
export function SetupProviderPicker(props: { onChanged: () => void }) {
  const [choice, setChoice] = useState<ProviderChoice | null>(null)
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const chooseOpenAi = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const settings = await apiPost<AgentModelSettingsView>({
        path: '/api/agent-models/import',
        body: {
          providerName: 'OpenAI',
          modelId: 'gpt-6.1-terra',
          label: 'GPT-6.1 Terra',
          makeDefault: true,
        },
      })
      await selectProjectModel({ settings, providerName: 'OpenAI' })
      setChoice('openai')
      props.onChanged()
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  const connectDeepSeek = async (): Promise<void> => {
    const key = apiKey.trim()
    if (!key || busy) return
    setBusy(true)
    setError('')
    try {
      const settings = await apiPost<AgentModelSettingsView>({
        path: '/api/agent-models/provider-key',
        body: { providerName: 'DeepSeek', apiKey: key },
      })
      await selectProjectModel({ settings, providerName: 'DeepSeek' })
      setApiKey('')
      props.onChanged()
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  if (choice === 'openai')
    return (
      <div className='flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto'>
        <Button
          variant='ghost'
          size='sm'
          className='-ml-2 w-fit px-2'
          onClick={() => setChoice(null)}
        >
          <ArrowLeftIcon data-icon='inline-start' />
          Providers
        </Button>
        <CodexAccountsCard onChanged={props.onChanged} />
        {error ? (
          <p role='alert' className='text-xs text-destructive'>
            {error}
          </p>
        ) : null}
      </div>
    )

  if (choice === 'deepseek')
    return (
      <form
        className='flex flex-col gap-2'
        onSubmit={(event) => {
          event.preventDefault()
          void connectDeepSeek()
        }}
      >
        <Button
          type='button'
          variant='ghost'
          size='sm'
          className='-ml-2 w-fit px-2'
          onClick={() => setChoice(null)}
        >
          <ArrowLeftIcon data-icon='inline-start' />
          Providers
        </Button>
        <label htmlFor='setup-deepseek-key' className='text-xs font-medium'>
          DeepSeek API key
        </label>
        <Input
          id='setup-deepseek-key'
          type='password'
          value={apiKey}
          autoFocus
          autoComplete='off'
          placeholder='sk-...'
          disabled={busy}
          onChange={(event) => setApiKey(event.target.value)}
        />
        <p className='text-[11px] text-pretty text-muted-foreground'>
          Stored locally for this project and never returned to the browser.
        </p>
        <Button
          type='submit'
          size='sm'
          className='w-fit'
          disabled={busy || !apiKey.trim()}
        >
          {busy ? 'Connecting…' : 'Connect DeepSeek'}
        </Button>
        {error ? (
          <p role='alert' className='text-xs text-destructive'>
            {error}
          </p>
        ) : null}
      </form>
    )

  return (
    <div className='flex flex-col gap-2'>
      <p className='text-xs text-pretty text-muted-foreground'>
        Which AI provider should this project use?
      </p>
      <Button
        type='button'
        variant='outline'
        className='h-auto justify-start gap-2.5 py-2.5'
        disabled={busy}
        onClick={() => void chooseOpenAi()}
      >
        <ProviderLogo provider='openai' className='size-4' />
        <span className='flex min-w-0 flex-col items-start'>
          <span className='text-sm font-medium'>OpenAI</span>
          <span className='text-[11px] font-normal text-muted-foreground'>
            {busy ? 'Connecting…' : 'Sign in with Codex'}
          </span>
        </span>
      </Button>
      <Button
        type='button'
        variant='outline'
        className='h-auto justify-start gap-2.5 py-2.5'
        disabled={busy}
        onClick={() => {
          setError('')
          setChoice('deepseek')
        }}
      >
        <ProviderLogo provider='deepseek' className='size-4' />
        <span className='flex min-w-0 flex-col items-start'>
          <span className='text-sm font-medium'>DeepSeek</span>
          <span className='text-[11px] font-normal text-muted-foreground'>
            Use an API key
          </span>
        </span>
      </Button>
      {error ? (
        <p role='alert' className='text-xs text-destructive'>
          {error}
        </p>
      ) : null}
    </div>
  )
}
