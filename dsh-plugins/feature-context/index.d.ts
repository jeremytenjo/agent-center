export const inject: string[]

export function apply(ctx: {
  systemPrompt: {
    section: (section: {
      name: string
      order: number
      text: string
      interpolate?: boolean
    }) => void
  }
  on: (
    event: string,
    handler: (
      request: { agent?: unknown; signal?: AbortSignal; questions: unknown[] },
      next: () => Promise<unknown>,
    ) => Promise<unknown>,
  ) => void
}): void
