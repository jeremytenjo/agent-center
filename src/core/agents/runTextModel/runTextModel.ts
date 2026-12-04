import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TextModel } from '../../../schemas/textModel.schema'
import {
  agentModelRuntimeError,
  createAgentModelConnection,
  readAgentModelSettings,
} from '../agentModelSettings/agentModelSettings'
import { readClaudeAuthStatus } from '../claudeAccounts/claudeAccounts'
import { runClaudePrompt } from '../runClaudePrompt/runClaudePrompt'
import { executeTextApi } from './utils/executeTextApi'

export function createTextModel(props: {
  root: string
  modelId?: string
  authenticatedOnly?: boolean
  beforeTransmit?: (model: {
    id: string
    name: string
    provider: string
    mechanism: 'api' | 'authenticated-cli'
    account?: 'machine' | 'project'
  }) => void
}): { execute: TextModel } {
  return {
    execute: async (input) => {
      const { settings } = await readAgentModelSettings({ root: props.root })
      const model = settings.models.find(
        (candidate) =>
          candidate.enabled &&
          candidate.id === (props.modelId ?? settings.defaultModelId),
      )
      if (!model) throw new Error('Select an enabled model from AI Providers.')
      if (model.auth.type === 'api-key') {
        if (props.authenticatedOnly)
          throw new Error('This run requires a signed-in CLI model.')
        const apiKey = model.apiKey ?? process.env[model.auth.envKey]
        if (!apiKey) throw new Error('The selected model needs its configured API key.')
        props.beforeTransmit?.({
          id: model.id,
          name: model.model,
          provider: model.provider,
          mechanism: 'api',
        })
        return executeTextApi({ model, apiKey, prompt: input.prompt })
      }
      if (model.runtime !== 'claude')
        throw new Error(
          'Select a configured Claude Code sign-in or an API-key model for isolated text execution.',
        )
      const readiness = agentModelRuntimeError({ model })
      if (readiness) throw new Error(readiness)
      const connection = createAgentModelConnection({ model })
      // A sign-in run must not silently bill a key present in the parent environment.
      delete connection.env.ANTHROPIC_API_KEY
      delete connection.env.ANTHROPIC_AUTH_TOKEN
      if (
        [
          'CLAUDE_CODE_USE_BEDROCK',
          'CLAUDE_CODE_USE_VERTEX',
          'CLAUDE_CODE_USE_FOUNDRY',
          'ANTHROPIC_BASE_URL',
          'CLAUDE_CODE_OAUTH_TOKEN',
        ].some((name) => connection.env[name])
      )
        throw new Error(
          'Isolated subscription execution requires Claude Code’s built-in sign-in and endpoint.',
        )
      const auth = await readClaudeAuthStatus({
        command: connection.command,
        configDir: connection.env.CLAUDE_CONFIG_DIR ?? null,
        base: connection.env,
      })
      if (!auth.subscriptionAuthenticated)
        throw new Error(
          'The configured Claude Code account did not confirm a first-party subscription.',
        )
      const directory = await mkdtemp(join(tmpdir(), 'ac-text-'))
      try {
        props.beforeTransmit?.({
          id: model.id,
          name: model.model,
          provider: model.provider,
          mechanism: 'authenticated-cli',
          account: settings.claudeAccount ?? 'machine',
        })
        const result = await runClaudePrompt({
          root: directory,
          model: model.model,
          effort: model.defaultEffort,
          connection,
          prompt: input.prompt,
          isolated: true,
        })
        return {
          text: result.text,
          model: model.model,
          provider: model.provider,
          mechanism: 'authenticated-cli',
          inputTokens: result.inputTokens,
          outputTokens: result.outputTokens,
          cachedTokens: result.cachedTokens,
        }
      } finally {
        await rm(directory, { recursive: true, force: true })
      }
    },
  }
}
