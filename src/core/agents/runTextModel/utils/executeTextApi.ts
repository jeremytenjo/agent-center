import { z } from 'zod'
import type { TextModel } from '../../../../schemas/textModel.schema'
import type { AgentModelConfig } from '../../../../schemas/agentModel.schema'

const tokens = z.number().int().nonnegative().optional()
const textBlock = z.object({ type: z.string(), text: z.string().optional() })
const responses = z.object({
  status: z.literal('completed'),
  output: z.array(z.object({ content: z.array(textBlock).optional() })),
  usage: z
    .object({
      input_tokens: tokens,
      output_tokens: tokens,
      input_tokens_details: z.object({ cached_tokens: tokens }).optional(),
      cache_read_input_tokens: tokens,
      cache_creation_input_tokens: tokens,
    })
    .nullish(),
})
const messages = z.object({
  stop_reason: z.literal('end_turn'),
  content: z.array(textBlock),
  usage: z
    .object({
      input_tokens: tokens,
      output_tokens: tokens,
      input_tokens_details: z.object({ cached_tokens: tokens }).optional(),
      cache_read_input_tokens: tokens,
      cache_creation_input_tokens: tokens,
    })
    .optional(),
})
const completions = z.object({
  choices: z
    .array(
      z.object({
        finish_reason: z.literal('stop'),
        message: z.object({ content: z.string() }),
      }),
    )
    .min(1),
  usage: z
    .object({
      prompt_tokens: tokens,
      completion_tokens: tokens,
      prompt_cache_hit_tokens: tokens,
    })
    .optional(),
})

export async function executeTextApi(props: {
  model: AgentModelConfig
  apiKey: string
  prompt: string
}): ReturnType<TextModel> {
  const model = props.model
  const apiKey = props.apiKey
  if (model.provider === 'custom' || model.provider === 'google')
    throw new Error('The model has no text API adapter.')
  const endpoint = {
    openai: 'https://api.openai.com/v1/responses',
    anthropic: 'https://api.anthropic.com/v1/messages',
    deepseek: 'https://api.deepseek.com/chat/completions',
  }[model.provider]
  const requestMessages = [{ role: 'user', content: props.prompt }]
  const body =
    model.provider === 'openai'
      ? {
          model: model.model,
          input: props.prompt,
          store: false,
          max_output_tokens: 6000,
          text: { format: { type: 'json_object' } },
        }
      : {
          model: model.model,
          messages: requestMessages,
          max_tokens: 6000,
          ...(model.provider === 'deepseek'
            ? { response_format: { type: 'json_object' } }
            : {}),
        }
  const credentials =
    model.provider === 'anthropic'
      ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
      : { authorization: 'Bearer ' + apiKey }
  const headers = new Headers({ 'content-type': 'application/json' })
  Object.entries(credentials).forEach(([key, value]) => {
    if (value) headers.set(key, value)
  })
  const response = await fetch(endpoint, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(90_000),
  })
  if (!response.ok) {
    await response.body?.cancel()
    throw new Error('Knowledge model request failed with HTTP ' + response.status + '.')
  }
  const payload: unknown = await response.json()
  const identity = {
    model: model.model,
    provider: model.provider,
    mechanism: 'api' as const,
  }
  if (model.provider === 'openai') {
    const result = responses.safeParse(payload)
    if (!result.success)
      throw new Error('OpenAI returned an incomplete knowledge response.')
    return {
      ...identity,
      text: result.data.output
        .flatMap((item) => item.content ?? [])
        .filter((item) => item.type === 'output_text')
        .map((item) => item.text ?? '')
        .join(''),
      inputTokens:
        result.data.usage?.input_tokens === undefined
          ? undefined
          : result.data.usage.input_tokens +
            (result.data.usage.cache_read_input_tokens ?? 0) +
            (result.data.usage.cache_creation_input_tokens ?? 0),
      outputTokens: result.data.usage?.output_tokens,
      cachedTokens:
        result.data.usage?.input_tokens_details?.cached_tokens ??
        result.data.usage?.cache_read_input_tokens,
    }
  }
  if (model.provider === 'anthropic') {
    const result = messages.safeParse(payload)
    if (!result.success)
      throw new Error('Anthropic returned an incomplete knowledge response.')
    return {
      ...identity,
      text: result.data.content
        .filter((item) => item.type === 'text')
        .map((item) => item.text ?? '')
        .join(''),
      inputTokens:
        result.data.usage?.input_tokens === undefined
          ? undefined
          : result.data.usage.input_tokens +
            (result.data.usage.cache_read_input_tokens ?? 0) +
            (result.data.usage.cache_creation_input_tokens ?? 0),
      outputTokens: result.data.usage?.output_tokens,
      cachedTokens:
        result.data.usage?.input_tokens_details?.cached_tokens ??
        result.data.usage?.cache_read_input_tokens,
    }
  }
  const result = completions.safeParse(payload)
  if (!result.success)
    throw new Error('DeepSeek returned an incomplete knowledge response.')
  return {
    ...identity,
    text: result.data.choices[0]!.message.content,
    inputTokens: result.data.usage?.prompt_tokens,
    outputTokens: result.data.usage?.completion_tokens,
    cachedTokens: result.data.usage?.prompt_cache_hit_tokens,
  }
}
