import { z } from 'zod'

export const wireObject = z.record(z.string(), z.unknown())
export const rpcId = z.union([z.number(), z.string()])
export const configOptions = z.array(
  z.object({
    id: z.string(),
    category: z.string().optional(),
    currentValue: z.string(),
    options: z.array(z.object({ value: z.string(), name: z.string() })),
  }),
)
export const sessionSchema = z.object({
  sessionId: z.string().min(1),
  configOptions: z.array(z.unknown()).optional(),
  models: z
    .object({
      currentModelId: z.string(),
      availableModels: z.array(z.object({ modelId: z.string(), name: z.string() })),
    })
    .optional(),
})
export const permissionOptions = z.array(
  z.object({ kind: z.string(), optionId: z.string() }),
)

export type AntigravitySession = z.infer<typeof sessionSchema>

/** Sends one ACP request and resolves with its result. */
export type AntigravityCall = (request: {
  method: string
  params: unknown
  timeout?: number
}) => Promise<unknown>

/** The message a failed ACP response shows, pointing to sign-in for an auth failure. */
export function rpcErrorMessage(props: { error: Record<string, unknown> }): string {
  if (props.error.code === -32000)
    return 'Sign in to Antigravity with agy acp --login, then try again.'
  return typeof props.error.message === 'string'
    ? props.error.message
    : 'Antigravity ACP request failed.'
}
