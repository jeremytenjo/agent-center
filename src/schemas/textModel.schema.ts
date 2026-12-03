export type TextModel = (props: { prompt: string }) => Promise<{
  text: string
  model: string
  provider: string
  mechanism?: 'api' | 'authenticated-cli'
  inputTokens?: number
  outputTokens?: number
  cachedTokens?: number
}>
