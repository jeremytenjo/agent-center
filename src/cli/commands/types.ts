import type { ParsedArgs } from '../parseArgs/parseArgs'

export type CommandContext = {
  root: string
  args: ParsedArgs
  cwd?: string
}

export type CommandResult = {
  data: unknown
  human: string
}
