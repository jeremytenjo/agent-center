import { useState } from 'react'

import {
  ClaudeAccountChooser,
  type ClaudeAccountChoice,
} from '@agent-center/modules/providers/ui/ClaudeAccount/ClaudeAccountChooser/ClaudeAccountChooser'
import { CodexAccountChooser } from '@agent-center/modules/providers/ui/CodexAccounts/CodexAccountChooser/CodexAccountChooser'
import { Alert, AlertDescription } from '@agent-center/components/ui/alert'
import { Button } from '@agent-center/components/ui/button'
import { Input } from '@agent-center/components/ui/input'
import { apiPost } from '@agent-center/utils/api/api/api'
import type { AgentModelSettingsView } from '@agent-center/schemas/agentModel.schema'
import { useProviderScope } from '@agent-center/modules/providers/lib/useProviderScope/useProviderScope'

export type SetupProviderChoice = 'openai' | 'deepseek' | 'claude' | 'antigravity'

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
  /** Who the connection is saved for, when it differs from the provider scope. */
  owner?: string
  onChanged: () => void
  onConnected: () => void
}) {
  const scoped = useProviderScope()
  const owner = props.owner ?? scoped.owner
  const [apiKey, setApiKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [connected, setConnected] = useState(false)
  const [error, setError] = useState('')

  // Runs only after the user picked a signed-in Codex account or finished a
  // new sign-in, so OpenAI is never added on the click that opened the dialog.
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
      props.onConnected()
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
      setConnected(true)
      props.onChanged()
      props.onConnected()
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  // Claude connects only with a signed-in account; the server rechecks it.
  const connectClaude = async (account: ClaudeAccountChoice): Promise<void> => {
    await apiPost<AgentModelSettingsView>({
      path: '/api/agent-models/connect-claude',
      body: { account },
    })
    props.onChanged()
    props.onConnected()
  }

  const connectAntigravity = async (): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await apiPost<AgentModelSettingsView>({
        path: '/api/agent-models/connect-antigravity',
        body: {},
      })
      props.onChanged()
      props.onConnected()
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  if (props.provider === 'antigravity')
    return (
      <div className='flex flex-col gap-3'>
        <p className='text-sm text-muted-foreground'>
          Install the Antigravity CLI and run <code>agy acp --login</code> in your
          terminal to sign in.
        </p>
        {error ? (
          <Alert variant='destructive' role='alert'>
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <Button
          type='button'
          size='sm'
          className='w-fit'
          disabled={busy}
          onClick={() => void connectAntigravity()}
        >
          {busy ? 'Connecting…' : 'Connect Antigravity'}
        </Button>
      </div>
    )

  if (props.provider === 'claude')
    return (
      <div className='flex min-h-0 flex-col gap-2 overflow-y-auto'>
        <ClaudeAccountChooser onChosen={connectClaude} />
      </div>
    )

  if (props.provider === 'openai')
    return (
      <div className='flex min-h-0 flex-col gap-2 overflow-y-auto'>
        <CodexAccountChooser onChosen={connectOpenAi} />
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
        Stored locally for {owner} and never returned to the browser.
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
