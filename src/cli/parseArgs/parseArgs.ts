export type ParsedArgs = {
  positionals: string[]
  flags: Record<string, string | boolean | string[]>
}

const BOOLEAN_FLAGS = new Set([
  'json',
  'all',
  'help',
  'version',
  'confirm-human',
  'authorize-model-use',
  'completed-only',
  'standalone',
  'confirm-hooks',
  'inherit-worktrees',
  'implementation-only',
  'include-context',
  'scheduled',
  'confirm-schedule',
  'skip-rubrics',
  'force',
  'allow-self-review',
  'no-repository',
  'dry-run',
  'agent-approved',
  'no-approve',
  'confirm-problem',
  'confirm-users',
  'confirm-outcome',
  'confirm-worth-building',
  'approve',
])

export function parseArgs(props: { argv: string[] }): ParsedArgs {
  const flags: Record<string, string | boolean | string[]> = {}
  const positionals: string[] = []

  for (let index = 0; index < props.argv.length; index += 1) {
    const token = props.argv[index]
    if (!token.startsWith('--')) {
      positionals.push(token)
      continue
    }

    const equalsIndex = token.indexOf('=')
    const name = token.slice(2, equalsIndex >= 0 ? equalsIndex : undefined)
    if (!name) continue

    let value: string | boolean = true
    if (equalsIndex >= 0) {
      value = token.slice(equalsIndex + 1)
    } else if (
      !BOOLEAN_FLAGS.has(name) &&
      index + 1 < props.argv.length &&
      !props.argv[index + 1].startsWith('--')
    ) {
      value = props.argv[index + 1]
      index += 1
    }

    const previous = flags[name]
    if (previous === undefined) {
      flags[name] = value
    } else if (Array.isArray(previous)) {
      previous.push(String(value))
    } else {
      flags[name] = [String(previous), String(value)]
    }
  }

  return { positionals, flags }
}

export function getStringFlag(props: {
  args: ParsedArgs
  name: string
}): string | undefined {
  const value = props.args.flags[props.name]
  if (Array.isArray(value)) return value.at(-1)
  if (typeof value === 'string') return value
  return undefined
}

export function getStringFlags(props: { args: ParsedArgs; name: string }): string[] {
  const value = props.args.flags[props.name]
  if (value === undefined) return []
  if (Array.isArray(value)) return value
  if (typeof value === 'string') return [value]
  return []
}

export function getBooleanFlag(props: { args: ParsedArgs; name: string }): boolean {
  return props.args.flags[props.name] === true || props.args.flags[props.name] === 'true'
}
