import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import {
  externalAdapterRegistry,
  externalCapabilities,
} from '../../core/activity/externalActivity/adapterRegistry/adapterRegistry'
import { collectExternalActivity } from '../../core/activity/externalActivity/collectExternalActivity/collectExternalActivity'
import {
  readExternalSettings,
  readExternalStdin,
} from '../../core/activity/externalActivity/externalConfig/externalConfig'
import {
  describeExternalIntegration,
  manageExternalIntegration,
  pollExternalIntegrations,
} from '../../core/activity/externalActivity/manageExternalActivity/manageExternalActivity'
import { manageExternalSchedule } from '../../core/activity/externalActivity/manageExternalSchedule/manageExternalSchedule'
import { resolveUserDataDirectory } from '../../core/storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { AgentCenterError, ERROR_CODES } from '../../core/errors/AgentCenterError'
import { getBooleanFlag, getStringFlag, type ParsedArgs } from '../parseArgs/parseArgs'
import type { CommandResult } from './types'

function invalid(props: { message: string }): never {
  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: props.message,
  })
}

function shellQuote(props: { value: string }) {
  return { quoted: `'${props.value.replaceAll("'", "'\\''")}'` }
}

function collectorCommand(props: { args: string[] }) {
  const { userDataDirectory } = resolveUserDataDirectory({})
  const runtime = createRequire(import.meta.url).resolve('tsx')
  const cli = fileURLToPath(new URL('../ac.ts', import.meta.url))
  const argumentsList = [
    '/usr/bin/env',
    `AGENT_CENTER_USER_DATA=${userDataDirectory}`,
    ...[
      'AGENT_CENTER_DATABASE_PATH',
      'AGENT_CENTER_ACTIVITY_SPOOL',
      'CODEX_HOME',
      'CLAUDE_CONFIG_DIR',
      'DSH_HOME',
    ].flatMap((key) => (process.env[key] ? [`${key}=${process.env[key]}`] : [])),
    process.execPath,
    '--import',
    runtime,
    cli,
    ...props.args,
  ]
  return { command: argumentsList.map((value) => shellQuote({ value }).quoted).join(' ') }
}

function dateFlag(props: { args: ParsedArgs; name: string }) {
  const value = getStringFlag(props)
  if (!value && props.args.flags[props.name] === undefined) return { date: undefined }
  const ms = Date.parse(value ?? '')
  if (
    !value ||
    !Number.isFinite(ms) ||
    !/^\d{4}-\d\d-\d\d(?:T.*(?:Z|[+-]\d\d:\d\d))?$/.test(value)
  ) {
    invalid({
      message: `Use an ISO date or an ISO timestamp with timezone for --${props.name}.`,
    })
  }
  return { date: new Date(ms).toISOString() }
}

export async function runExternalActivityCommand(props: {
  args: ParsedArgs
  cwd: string
}): Promise<CommandResult> {
  const action = props.args.positionals[2] ?? 'list'
  const id = props.args.positionals[3]
  const { adapters } = externalAdapterRegistry
  const rootFlag = getStringFlag({ args: props.args, name: 'root' })
  const root = rootFlag ? resolve(props.cwd, rootFlag) : undefined
  if (action === 'list' || action === 'detect') {
    const integrations = await Promise.all(
      [...adapters.values()].map(
        async (adapter) => (await describeExternalIntegration({ adapter })).integration,
      ),
    )
    return {
      data: { integrations },
      human: integrations
        .map(
          (item) =>
            `${item.id} · ${item.enabled ? 'enabled' : 'disabled'} · ${
              item.detection
                .filter((client) => client.installed)
                .map((client) => client.id)
                .join(', ') || 'no detected clients'
            }`,
        )
        .join('\n'),
    }
  }
  if (action === 'poll') {
    const result = await pollExternalIntegrations({ adapters })
    return {
      data: result,
      human: result.reports.length
        ? result.reports
            .map((item) => `${item.integration} ${item.root} · ${item.result.state}`)
            .join('\n')
        : 'No enabled integrations with authorized workspaces.',
    }
  }
  if (action === 'command') {
    const { command } = collectorCommand({
      args: ['activity', 'external', 'poll', '--json'],
    })
    return { data: { command }, human: command }
  }
  if (action === 'schedule') {
    if (id !== 'install' && id !== 'remove' && id !== 'status')
      invalid({ message: 'Use schedule install, remove, or status.' })
    const { command } = collectorCommand({
      args: ['activity', 'external', 'poll', '--json'],
    })
    const result = await manageExternalSchedule({
      action: id,
      command,
      confirm: getBooleanFlag({ args: props.args, name: 'confirm-schedule' }),
    })
    return {
      data: result,
      human: result.supported
        ? `Background reconciliation ${result.installed ? 'installed' : 'inactive'}.`
        : 'Managed scheduling is available on macOS. Use ac activity external command with a local scheduler on this platform.',
    }
  }
  const adapter = id && adapters.get(id)
  if (!adapter)
    invalid({ message: 'Specify an integration from ac activity external list.' })
  if (action === 'status') {
    const result = await describeExternalIntegration({ adapter, root })
    return { data: result, human: JSON.stringify(result.integration, null, 2) }
  }
  if (action === 'ingest') {
    if (!adapter.hook)
      invalid({ message: 'This integration does not accept lifecycle hook input.' })
    const timer = setTimeout(() => process.stdin.destroy(), 1500)
    try {
      const { input } = await readExternalStdin()
      const { delivery } = adapter.hook.read({ input })
      if (!delivery)
        return {
          data: { state: 'unsupported-hook-event' },
          human: 'No supported transcript delivery.',
        }
      const { settings } = await readExternalSettings()
      const result = await collectExternalActivity({
        adapter,
        settings,
        cwd: delivery.cwd,
        delivery,
        deadline: Date.now() + 2500,
      })
      if (result.failed)
        throw new Error(
          'External activity intake failed. Check ac activity external status and retry reconciliation.',
        )
      return {
        data: result,
        human: `${adapter.id} · ${result.state} · ${result.messages} messages observed`,
      }
    } finally {
      clearTimeout(timer)
    }
  }
  if (action === 'import' || action === 'reconcile') {
    const { settings } = await readExternalSettings()
    if (!adapter.transcripts?.length)
      invalid({ message: 'This integration does not support historical import.' })
    const path = getStringFlag({ args: props.args, name: 'transcript' })
    const { date: since } = dateFlag({ args: props.args, name: 'since' })
    const { date: until } = dateFlag({ args: props.args, name: 'until' })
    if (since && until && since >= until)
      invalid({ message: '--since must precede --until.' })
    const result = await collectExternalActivity({
      adapter,
      settings,
      cwd: root ?? props.cwd,
      transcript: path ? resolve(props.cwd, path) : undefined,
      range: since || until ? { since, until } : undefined,
    })
    return {
      data: result,
      human: `${adapter.id} · ${result.state}\n${result.processed} sources processed, ${result.unchanged} unchanged, ${result.unresolved} unresolved, ${result.failed} failed, ${result.missing} missing.\n${result.messages} messages observed, ${result.malformed} malformed records, ${result.incomplete} incomplete sources.${result.pending ? ' Activity intake is pending.' : ''}`,
    }
  }
  if (
    action === 'enable' ||
    action === 'disable' ||
    action === 'authorize' ||
    action === 'revoke' ||
    action === 'bind' ||
    action === 'install' ||
    action === 'remove'
  ) {
    const owner = getStringFlag({ args: props.args, name: 'owner' })
    const confirm = getBooleanFlag({ args: props.args, name: 'confirm-hooks' })
    let hookCommand: string | undefined
    if (
      action === 'install' &&
      confirm &&
      externalCapabilities({ adapter }).capabilities.managedHooks
    ) {
      const { command } = collectorCommand({
        args: ['activity', 'external', 'ingest', adapter.id, '--json'],
      })
      // Native stdout is reserved for hook control. Surface a fixed diagnostic
      // on failure, then return a provider-safe success response.
      const response = adapter.hook?.response
      hookCommand = `${command} >/dev/null 2>/dev/null || printf '%s\\n' 'Agent Center activity intake failed. Run ac activity external status.' >&2; ${
        response ? `printf '%s\\n' ${shellQuote({ value: response }).quoted}` : ':'
      }`
    }
    const result = await manageExternalIntegration({
      adapter,
      action,
      root:
        root ??
        (action === 'authorize' || action === 'revoke' || action === 'bind'
          ? props.cwd
          : undefined),
      cwd: props.cwd,
      owner: owner ? resolve(props.cwd, owner) : undefined,
      featureId: getStringFlag({ args: props.args, name: 'feature' }),
      nativeSession: props.args.positionals[4],
      client: getStringFlag({ args: props.args, name: 'client' }),
      hookAuthorized: confirm,
      hookCommand,
    })
    return {
      data: { id, action, ...result },
      human: result.changed
        ? `${adapter.id} · settings updated.`
        : `${adapter.id} · settings already up to date.`,
    }
  }
  invalid({
    message:
      'Use ac activity external list, detect, status, enable, disable, authorize, revoke, install, remove, import, reconcile, bind, or poll.',
  })
}
