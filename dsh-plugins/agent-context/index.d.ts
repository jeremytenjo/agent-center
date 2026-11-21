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
}): void
