import { runPublishingWorker } from '../../modules/content/core/publishing/runPublishingWorker/runPublishingWorker'
import { pollGitActivity } from '../../core/activity/gitActivity/gitActivityPolicy/gitActivityPolicy'
import { gitActivityPolicyId } from '../../core/activity/gitActivity/contract'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'
import { buildExternalHook } from '../buildExternalHook/buildExternalHook'
import { ingestExternalHook } from '../../core/activity/externalActivity/ingestExternalHook/ingestExternalHook'
import type { ExternalActivityAdapter } from '../../core/activity/externalActivity/adapterContract'
import {
  externalAdapterRegistry,
  externalCapabilities,
} from '../../core/activity/externalActivity/adapterRegistry/adapterRegistry'
import { collectExternalActivity } from '../../core/activity/externalActivity/collectExternalActivity/collectExternalActivity'
import { readExternalSettings } from '../../core/activity/externalActivity/externalConfig/externalConfig'
import {
  describeExternalIntegration,
  manageExternalIntegration,
  pollExternalIntegrations,
} from '../../core/activity/externalActivity/manageExternalActivity/manageExternalActivity'
import { manageExternalSchedule } from '../../core/activity/externalActivity/manageExternalSchedule/manageExternalSchedule'
import { resolveUserDataDirectory } from '../../core/storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { AgentCenterError, ERROR_CODES } from '../../core/errors/AgentCenterError'
import {
  getBooleanFlag,
  getStringFlag,
  getStringFlags,
  type ParsedArgs,
} from '../parseArgs/parseArgs'
import type { CommandResult } from './types'
import { readBoundFeature } from '../../core/runtime/boundFeature/boundFeature'

const gitPolicy: ExternalActivityAdapter = {
  version: 1,
  id: gitActivityPolicyId,
  harness: 'git',
  clients: [],
  detect: () => ({ clients: [] }),
}

function invalid(props: { message: string }): never {
  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: props.message,
  })
}

function shellQuote(props: { value: string }) {
  return { quoted: `'${props.value.replaceAll("'", "'\\''")}'` }
}

function collectorCommand(props: { args: string[]; executable?: string }) {
  const { userDataDirectory } = resolveUserDataDirectory({})
  const launcher = props.executable
    ? [props.executable]
    : [
        '--import',
        createRequire(import.meta.url).resolve('tsx'),
        fileURLToPath(new URL('../ac.ts', import.meta.url)),
      ]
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
    ...launcher,
    ...props.args,
  ]
  return { command: argumentsList.map((value) => shellQuote({ value }).quoted).join(' ') }
}

function managedHookCommand(props: { adapter: ExternalActivityAdapter }) {
  const { userDataDirectory } = resolveUserDataDirectory({})
  const file = join(userDataDirectory, 'external-hook', 'external-hook.mjs')
  const { command } = collectorCommand({
    args: ['activity', 'external', 'ingest', props.adapter.id, '--json'],
    executable: file,
  })
  // Native stdout is reserved for hook control.
  const response = props.adapter.hook?.response
  return {
    file,
    command: `${command} >/dev/null 2>/dev/null || printf '%s\\n' 'Agent Center activity intake failed. Run ac activity external status.' >&2; ${response ? `printf '%s\\n' ${shellQuote({ value: response }).quoted}` : ':'}`,
  }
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
  if (action === 'list' || action === 'detect') return runExternalActivityList()
  if (action === 'poll') return runExternalActivityPoll(props)
  if (action === 'command') {
    const { command } = collectorCommand({
      args: ['activity', 'external', 'poll', '--json'],
    })
    return { data: { command }, human: command }
  }
  if (action === 'schedule') {
    if (id !== 'install' && id !== 'remove' && id !== 'status' && id !== 'repair')
      invalid({ message: 'Use schedule install, repair, remove, or status.' })
    const { command } = collectorCommand({
      args: ['activity', 'external', 'poll', '--json', '--scheduled'],
    })
    const result = await manageExternalSchedule({
      action: id,
      command,
      confirm: getBooleanFlag({ args: props.args, name: 'confirm-schedule' }),
    })
    return {
      data: result,
      human: result.supported
        ? `Background reconciliation ${result.installed ? 'installed' : 'inactive'}.${'diagnostic' in result && result.diagnostic ? ' ' + result.diagnostic : ''}`
        : 'Managed scheduling is available on macOS. Use ac activity external command with a local scheduler on this platform.',
    }
  }
  if (
    id === gitActivityPolicyId &&
    (readBoundFeature().featureId ||
      !['status', 'enable', 'disable', 'authorize', 'revoke', 'policy'].includes(action))
  )
    invalid({
      message: 'Use Git policy settings or ac activity git reconcile from the project.',
    })
  const adapter = id === gitActivityPolicyId ? gitPolicy : id && adapters.get(id)
  if (!adapter)
    invalid({ message: 'Specify an integration from ac activity external list.' })
  if (action === 'status') {
    const hook = managedHookCommand({ adapter })
    const result = await describeExternalIntegration({
      adapter,
      root,
      hookCommand: hook.command,
      hookFile: hook.file,
    })
    return { data: result, human: JSON.stringify(result.integration, null, 2) }
  }
  if (action === 'ingest') {
    if (!adapter.hook)
      invalid({ message: 'This integration does not accept lifecycle hook input.' })
    const { result } = await ingestExternalHook({ id: adapter.id })
    return {
      data: result,
      human:
        'messages' in result
          ? `${adapter.id} · ${result.state} · ${result.messages} messages observed`
          : 'No supported transcript delivery.',
    }
  }
  if (action === 'import' || action === 'reconcile') {
    const { settings } = await readExternalSettings()
    if (!(adapter.transcripts?.length || adapter.history?.length))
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
    action === 'repair' ||
    action === 'policy' ||
    action === 'remove'
  ) {
    const owner = getStringFlag({ args: props.args, name: 'owner' })
    const confirm = getBooleanFlag({ args: props.args, name: 'confirm-hooks' })
    let hookCommand: string | undefined
    if (
      (action === 'install' || action === 'repair') &&
      confirm &&
      externalCapabilities({ adapter }).capabilities.managedHooks
    ) {
      const hook = managedHookCommand({ adapter })
      await buildExternalHook({ file: hook.file, root: root ?? props.cwd })
      hookCommand = hook.command
    }
    const result = await manageExternalIntegration({
      adapter,
      action: action === 'repair' ? 'install' : action,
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
      scope: props.args.positionals[4],
      trustedDirectories: getStringFlags({ args: props.args, name: 'directory' }),
      inheritWorktrees: getBooleanFlag({ args: props.args, name: 'inherit-worktrees' }),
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
      'Unknown external activity command. Run ac --help for the available actions.',
  })
}

async function runExternalActivityList(): Promise<CommandResult> {
  const { adapters } = externalAdapterRegistry
  const integrations = await Promise.all(
    [...adapters.values(), gitPolicy].map(async (adapter) => {
      const hook = managedHookCommand({ adapter })
      return (
        await describeExternalIntegration({
          adapter,
          hookCommand: hook.command,
          hookFile: hook.file,
        })
      ).integration
    }),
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

async function runExternalActivityPoll(props: {
  args: ParsedArgs
  cwd: string
}): Promise<CommandResult> {
  const { adapters } = externalAdapterRegistry
  const external = await pollExternalIntegrations({ adapters })
  const publishing =
    props.args.flags.scheduled === true ? await runPublishingWorker() : undefined
  const result = {
    ...external,
    ...(await pollGitActivity({})),
    ...(publishing ? { publishing } : {}),
  }
  if (
    props.args.flags.scheduled === true &&
    (result.git.some((report) => report.result.state !== 'enabled') ||
      result.reports.some(
        (report) =>
          report.result.state === 'unavailable' ||
          ('failed' in report.result && report.result.failed > 0),
      ))
  )
    throw new Error(
      'Scheduled activity reconciliation had failures. Run ac activity external poll --json for details.',
    )
  return {
    data: result,
    human:
      result.reports.length || result.git.length
        ? [
            ...result.reports,
            ...result.git.map((item) => ({ ...item, integration: 'git' })),
          ]
            .map((item) => `${item.integration} ${item.root} · ${item.result.state}`)
            .join('\n')
        : 'No enabled integrations with authorized workspaces.',
  }
}
