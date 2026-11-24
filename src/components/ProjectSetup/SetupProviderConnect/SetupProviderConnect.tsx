import { useEffect, useState } from 'react'

import { CodexAccountsCard } from '../../CodexAccounts/CodexAccountsCard'
import { Button } from '../../ui/button'
import { Input } from '../../ui/input'
import { apiPost } from '../../../utils/api'
import type { AgentModelSettingsView } from '../../../schemas/agentModel.schema'

export type SetupProviderChoice = 'openai' | 'deepseek'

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

/**
 * Connect one provider for the project. The choice happens in the setup chat;
 * this component only completes the connection the user picked.
 */
export function SetupProviderConnect(props: {
  provider: SetupProviderChoice
  onChanged: () => void
  onConnected: () => void
}) {
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState('')

  const connectOpenAi = async (): Promise<void> => {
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
      props.onChanged()
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    if (props.provider !== 'openai') return
    void connectOpenAi()
    // The provider is fixed for the lifetime of the dialog.
  }, [props.provider])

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
      setConnected(true)
      props.onChanged()
      props.onConnected()
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  if (props.provider === 'openai')
    return (
      <div className='flex min-h-0 flex-col gap-2 overflow-y-auto'>
        <CodexAccountsCard onChanged={props.onChanged} />
        {error ? (
          <>
            <p role='alert' className='text-xs text-destructive'>
              {error}
            </p>
            <Button
              type='button'
              variant='outline'
              size='sm'
              className='w-fit'
              disabled={busy}
              onClick={() => void connectOpenAi()}
            >
              {busy ? 'Connecting…' : 'Retry'}
            </Button>
          </>
        ) : null}
      </div>
    )

  return (
    <form
      className='flex flex-col gap-2'
      onSubmit={(event) => {
        event.preventDefault()
        void connectDeepSeek()
      }}
    >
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
        disabled={busy || connected}
        onChange={(event) => setApiKey(event.target.value)}
      />
      <p className='text-[11px] text-pretty text-muted-foreground'>
        Stored locally for this project and never returned to the browser.
      </p>
      <Button
        type='submit'
        size='sm'
        className='w-fit'
        disabled={busy || connected || !apiKey.trim()}
      >
        {connected ? 'Connected' : busy ? 'Connecting…' : 'Connect DeepSeek'}
      </Button>
      {error ? (
        <p role='alert' className='text-xs text-destructive'>
          {error}
        </p>
      ) : null}
    </form>
  )
}
