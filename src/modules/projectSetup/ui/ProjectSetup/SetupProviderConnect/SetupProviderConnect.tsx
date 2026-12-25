import { useState } from 'react'

import {
  ClaudeAccountChooser,
  type ClaudeAccountChoice,
} from '../../../../providers/ui/ClaudeAccount/ClaudeAccountChooser/ClaudeAccountChooser'
import { CodexAccountChooser } from '../../../../providers/ui/CodexAccounts/CodexAccountChooser/CodexAccountChooser'
import { Alert, AlertDescription } from '../../../../../components/ui/alert'
import { Button } from '../../../../../components/ui/button'
import { ErrorMessage } from '../../../../../components/ui/ErrorMessage/ErrorMessage'
import { Input } from '../../../../../components/ui/input'
import { apiPost } from '../../../../../utils/api/api/api'
import type { AgentModelSettingsView } from '../../../../../schemas/agentModel.schema'
import { useProviderScope } from '../../../../providers/lib/useProviderScope/useProviderScope'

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

function AntigravityConnect(props: {
  busy: boolean
  error: string
  onConnect: () => void
}) {
  return (
    <div className='flex flex-col gap-3'>
      <p className='text-sm text-muted-foreground'>
        Install the Antigravity CLI and run <code>agy acp --login</code> in your terminal
        to sign in.
      </p>
      {props.error ? (
        <Alert variant='destructive' role='alert'>
          <AlertDescription>{props.error}</AlertDescription>
        </Alert>
      ) : null}
      <Button
        type='button'
        size='sm'
        className='w-fit'
        disabled={props.busy}
        onClick={() => props.onConnect()}
      >
        {props.busy ? 'Connecting…' : 'Connect Antigravity'}
      </Button>
    </div>
  )
}

function DeepSeekKeyForm(props: {
  apiKey: string
  onApiKeyChange: (apiKey: string) => void
  owner: string
  busy: boolean
  connected: boolean
  error: string
  onSubmit: () => void
}) {
  return (
    <form
      className='flex flex-col gap-2'
      onSubmit={(event) => {
        event.preventDefault()
        props.onSubmit()
      }}
    >
      <label htmlFor='setup-deepseek-key' className='text-xs font-medium'>
        DeepSeek API key
      </label>
      <Input
        id='setup-deepseek-key'
        type='password'
        value={props.apiKey}
        autoFocus
        autoComplete='off'
        placeholder='sk-...'
        disabled={props.busy || props.connected}
        onChange={(event) => props.onApiKeyChange(event.target.value)}
      />
      <p className='text-[11px] text-pretty text-muted-foreground'>
        Stored locally for {props.owner} and never returned to the browser.
      </p>
      <Button
        type='submit'
        size='sm'
        className='w-fit'
        disabled={props.busy || props.connected || !props.apiKey.trim()}
      >
        {props.connected ? 'Connected' : props.busy ? 'Connecting…' : 'Connect DeepSeek'}
      </Button>
      {props.error ? <ErrorMessage size='sm' message={props.error} /> : null}
    </form>
  )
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

  /** Runs one connection at a time and reports it to the setup chat. */
  const attempt = async (action: () => Promise<void>): Promise<void> => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await action()
      props.onChanged()
      props.onConnected()
    } catch (failure) {
      setError(messageOf(failure))
    } finally {
      setBusy(false)
    }
  }

  // Runs only after the user picked a signed-in Codex account or finished a
  // new sign-in, so OpenAI is never added on the click that opened the dialog.
  const connectOpenAi = (): Promise<void> =>
    attempt(async () => {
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
    })

  const connectDeepSeek = async (): Promise<void> => {
    const key = apiKey.trim()
    if (!key) return
    await attempt(async () => {
      const settings = await apiPost<AgentModelSettingsView>({
        path: '/api/agent-models/provider-key',
        body: { providerName: 'DeepSeek', apiKey: key },
      })
      await selectProjectModel({ settings, providerName: 'DeepSeek' })
      setApiKey('')
      setConnected(true)
    })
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

  const connectAntigravity = (): Promise<void> =>
    attempt(async () => {
      await apiPost<AgentModelSettingsView>({
        path: '/api/agent-models/connect-antigravity',
        body: {},
      })
    })

  if (props.provider === 'antigravity')
    return (
      <AntigravityConnect
        busy={busy}
        error={error}
        onConnect={() => void connectAntigravity()}
      />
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
          <ErrorMessage
            size='sm'
            message={error}
            actions={
              <Button
                type='button'
                variant='outline'
                size='sm'
                disabled={busy}
                onClick={() => void connectOpenAi()}
              >
                {busy ? 'Connecting…' : 'Retry'}
              </Button>
            }
          />
        ) : null}
      </div>
    )

  return (
    <DeepSeekKeyForm
      apiKey={apiKey}
      onApiKeyChange={setApiKey}
      owner={owner}
      busy={busy}
      connected={connected}
      error={error}
      onSubmit={() => void connectDeepSeek()}
    />
  )
}
