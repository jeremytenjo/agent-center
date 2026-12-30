import type { AgentModelConfig } from '../../../schemas/agentModel.schema'
import { defaultAgentModelSettings } from '../../../modules/providers/core/agentModels/agentModels'
import { readAgentModelSettings } from '../agentModelSettings/agentModelSettings'

type Provider = AgentModelConfig['provider']

/** A cheap authenticated read per provider: listing models needs a valid key and costs nothing. */
const checks: Partial<
  Record<Provider, (apiKey: string) => { url: string; headers: Record<string, string> }>
> = {
  deepseek: (apiKey) => ({
    url: 'https://api.deepseek.com/models',
    headers: { Authorization: `Bearer ${apiKey}` },
  }),
  openai: (apiKey) => ({
    url: 'https://api.openai.com/v1/models',
    headers: { Authorization: `Bearer ${apiKey}` },
  }),
  anthropic: (apiKey) => ({
    url: 'https://api.anthropic.com/v1/models',
    headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
  }),
  google: (apiKey) => ({
    url: 'https://generativelanguage.googleapis.com/v1beta/models',
    headers: { 'x-goog-api-key': apiKey },
  }),
}

/**
 * Asks the provider whether it accepts an API key before Agent Center saves it,
 * so a mistyped key is refused where it was entered instead of failing on the
 * first message. Providers without a known endpoint (custom ones) are not
 * checked. Throws with a message meant for the person who typed the key.
 */
export async function checkProviderApiKey(props: {
  root: string
  providerName: string
  apiKey: string
  fetchImpl?: typeof fetch
  timeoutMs?: number
}): Promise<{ checked: boolean }> {
  const providerName = props.providerName.trim()
  const apiKey = props.apiKey.trim()
  const { settings } = await readAgentModelSettings({ root: props.root })
  const hasProvider = settings.models.some(
    (candidate) => candidate.providerName === providerName,
  )
  const model =
    settings.models.find(
      (candidate) =>
        candidate.providerName === providerName && candidate.auth.type === 'api-key',
    ) ??
    (hasProvider
      ? undefined
      : defaultAgentModelSettings.models.find(
          (candidate) =>
            candidate.providerName === providerName && candidate.auth.type === 'api-key',
        ))
  const request = model ? checks[model.provider]?.(apiKey) : undefined
  if (!request) return { checked: false }
  const fetchImpl = props.fetchImpl ?? fetch
  let response: Response
  try {
    response = await fetchImpl(request.url, {
      headers: request.headers,
      signal: AbortSignal.timeout(props.timeoutMs ?? 15_000),
    })
  } catch {
    throw new Error(
      `Couldn’t reach ${providerName} to check this key. Check your connection, then try again.`,
    )
  }
  if (response.ok) return { checked: true }
  if (response.status === 401 || response.status === 403)
    throw new Error(
      `${providerName} refused this key. Check that you copied all of it, then try again.`,
    )
  throw new Error(
    `${providerName} couldn’t check this key right now (status ${response.status}). Try again in a moment.`,
  )
}
