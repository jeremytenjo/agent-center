import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import { mkdir, open, rename, unlink } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { z } from 'zod'
import { resolveUserDataDirectory } from '../../../storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { assertOutsideRepository } from '../../../database/resolveDatabasePath/resolveDatabasePath'
import type { ExternalActivityAdapter } from '../adapterContract'
import { object } from '../utils/nativeValues'

const permission = z.object({
  root: z.string(),
  owner: z.string().optional(),
  ownerWitness: z.string().optional(),
  repositoryWitness: z.string().optional(),
  featureId: z.string().optional(),
})
export const externalScopeSchema = z.enum(['individual', 'registered', 'trusted'])
export const externalPolicySchema = z.object({
  scope: externalScopeSchema,
  trustedDirectories: z
    .array(z.object({ root: z.string(), witness: z.string() }))
    .max(32),
  inheritWorktrees: z.boolean(),
})
const integration = z.object({
  enabled: z.boolean(),
  projects: z.record(z.string(), permission),
  policy: externalPolicySchema.optional(),
  exclusions: z.array(z.object({ root: z.string(), witness: z.string() })).optional(),
  sessions: z
    .record(z.string(), z.object({ cwd: z.string(), client: z.string().optional() }))
    .optional(),
})
const settingsSchema = z.object({
  version: z.literal(1),
  integrations: z.record(z.string(), integration),
})
export type ExternalSettings = z.infer<typeof settingsSchema>
export type ExternalPreferences = ExternalSettings['integrations'][string]
export type ExternalPermission = z.infer<typeof permission>

export function externalConfigFile() {
  const { userDataDirectory } = resolveUserDataDirectory({})
  if (!isAbsolute(userDataDirectory))
    throw new Error('Agent Center user data directory must be absolute.')
  return { file: join(userDataDirectory, 'external-activity.json') }
}

const maxConfig = 4 * 1024 * 1024

async function readPrivateJson(props: { file: string }) {
  const handle = await open(
    props.file,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  ).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!handle) return { raw: undefined, data: undefined }
  try {
    const stat = await handle.stat()
    if (!stat.isFile() || stat.size > maxConfig || stat.nlink !== 1)
      throw new Error('Configuration must be a bounded regular file.')
    const buffer = Buffer.alloc(stat.size + 1)
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0)
    if (bytesRead !== stat.size)
      throw new Error('Configuration changed during reading. Retry the command.')
    const raw = buffer.subarray(0, bytesRead).toString('utf8')
    return { raw, data: JSON.parse(raw) as unknown }
  } finally {
    await handle.close()
  }
}

async function editJson(props: {
  file: string
  update: (props: { data: unknown }) => unknown
  root?: string
}) {
  assertOutsideRepository({ target: props.file, repositoryRoot: props.root })
  await mkdir(dirname(props.file), { recursive: true, mode: 0o700 })
  const lockFile = `${props.file}.agent-center.lock`
  const temp = `${props.file}.${randomUUID()}.tmp`
  const lock = await open(lockFile, 'wx', 0o600).catch(() => {
    throw new Error(
      `Configuration is locked at ${lockFile}. Retry when the other command finishes. Remove a stale lock only after checking that no edit is running.`,
    )
  })
  try {
    const { data, raw } = await readPrivateJson({ file: props.file })
    const updated = props.update({ data })
    if (updated === undefined || JSON.stringify(data) === JSON.stringify(updated))
      return { changed: false }
    const encoded = `${JSON.stringify(updated, null, 2)}\n`
    if (Buffer.byteLength(encoded) > maxConfig)
      throw new Error('Configuration exceeds its supported size.')
    const handle = await open(temp, 'wx', 0o600)
    try {
      await handle.writeFile(encoded)
      await handle.sync()
    } finally {
      await handle.close()
    }
    if ((await readPrivateJson({ file: props.file })).raw !== raw)
      throw new Error('Configuration changed during editing. Retry the command.')
    await rename(temp, props.file)
    return { changed: true }
  } finally {
    await lock.close()
    // Wait for both: Promise.all settles on the first failure (the temp file is
    // usually gone), which returned before the lock was removed and made the
    // next edit report a lock that no command held.
    await Promise.allSettled([unlink(lockFile), unlink(temp)])
  }
}

function settingsFrom(props: { data: unknown }): { settings: ExternalSettings } {
  return {
    settings:
      props.data === undefined
        ? { version: 1, integrations: {} }
        : settingsSchema.parse(props.data),
  }
}

export async function readExternalSettings() {
  const { data } = await readPrivateJson(externalConfigFile())
  return settingsFrom({ data })
}

export async function updateExternalSettings(props: {
  root?: string
  update: (props: { settings: ExternalSettings }) => void
}) {
  return editJson({
    file: externalConfigFile().file,
    root: props.root,
    update: ({ data }) => {
      const { settings } = settingsFrom({ data })
      props.update({ settings })
      return settingsSchema.parse(settings)
    },
  })
}

const marker = '# agent-center-external-activity:'
function isManaged(props: { handler: unknown; id: string }): boolean {
  const { value } = object({ value: props.handler })
  return (
    value.type === 'command' &&
    typeof value.command === 'string' &&
    value.command.endsWith(` ${marker}${props.id}`)
  )
}

function hookEntries(props: {
  data: unknown
  adapter: ExternalActivityAdapter
  command?: string
  inspect?: boolean
  expectedCommand?: string
}): {
  data?: Record<string, unknown>
  count: number
  matched?: number
  covered?: number
} {
  if (!props.adapter.hook) return { count: 0 }
  const config = props.adapter.hook
  const { value: top } = object({ value: props.data })
  if (props.data !== undefined && top !== props.data)
    throw new Error('Provider settings must contain a JSON object.')
  const existing = top[config.namespace ?? 'hooks']
  const { value: hooks } = object({ value: existing })
  if (existing !== undefined && hooks !== existing)
    throw new Error('Provider hooks must contain a JSON object.')
  let count = 0
  let matched = 0
  let covered = 0
  const next = { ...hooks }
  config.events.forEach((event) => {
    const before = count
    const groups = hooks[event]
    if (groups !== undefined && !Array.isArray(groups))
      throw new Error(`Provider hook event ${event} must contain an array.`)
    const retained = (groups ?? []).flatMap((group: unknown) => {
      if (config.namespace) {
        if (!isManaged({ handler: group, id: props.adapter.id })) return [group]
        count += 1
        if (object({ value: group }).value.command === props.expectedCommand) matched += 1
        return []
      }
      const { value } = object({ value: group })
      if (!Array.isArray(value.hooks)) return [group]
      const handlers = value.hooks.filter(
        (handler) => !isManaged({ handler, id: props.adapter.id }),
      )
      count += value.hooks.length - handlers.length
      matched += value.hooks.filter(
        (handler) =>
          isManaged({ handler, id: props.adapter.id }) &&
          object({ value: handler }).value.command === props.expectedCommand,
      ).length
      if (handlers.length === value.hooks.length) return [group]
      return handlers.length ||
        Object.keys(value).some((key) => key !== 'hooks' && key !== 'matcher')
        ? [{ ...value, hooks: handlers }]
        : []
    })
    if (count === before + 1) covered += 1
    if (props.command) {
      const handler = {
        type: 'command',
        command: `${props.command} ${marker}${props.adapter.id}`,
        timeout: 5,
        ...(config.async ? { async: true } : {}),
      }
      retained.push(config.namespace ? handler : { hooks: [handler] })
    }
    if (retained.length) next[event] = retained
    else delete next[event]
  })
  if (props.inspect || (count === 0 && !props.command)) return { count, matched, covered }
  const data = { ...top }
  if (Object.keys(next).length) data[config.namespace ?? 'hooks'] = next
  else delete data[config.namespace ?? 'hooks']
  return { data, count }
}

export async function inspectExternalHook(props: {
  adapter: ExternalActivityAdapter
  command?: string
}) {
  if (!props.adapter.hook) return { installed: false, expected: 0, count: 0 }
  const { data } = await readPrivateJson({ file: props.adapter.hook.file })
  const { count, matched, covered } = hookEntries({
    data,
    adapter: props.adapter,
    inspect: true,
    expectedCommand: props.command && `${props.command} ${marker}${props.adapter.id}`,
  })
  const expected = props.adapter.hook.events.length
  const installed = covered === expected
  const stale =
    count > 0 && (!installed || Boolean(props.command && matched !== expected))
  return { installed, expected, count, stale }
}

export async function configureExternalHook(props: {
  adapter: ExternalActivityAdapter
  authorized: boolean
  command?: string
  root?: string
}) {
  if (!props.authorized)
    throw new Error(
      'Pass --confirm-hooks to authorize editing the provider’s global configuration.',
    )
  if (!props.adapter.hook || process.platform === 'win32')
    throw new Error(
      'Managed hooks are unavailable for this integration on this platform.',
    )
  try {
    return await editJson({
      file: props.adapter.hook.file,
      root: props.root,
      update: ({ data }) =>
        hookEntries({ data, adapter: props.adapter, command: props.command }).data,
    })
  } catch (error) {
    throw new Error(
      `Could not update ${props.adapter.hook.file}. Check permissions and valid JSON, then retry or remove only Agent Center’s marked hooks. ${error instanceof Error ? error.message : ''}`,
    )
  }
}

export async function readExternalStdin() {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    size += chunk.length
    if (size > 1024 * 1024) throw new Error('Hook input exceeded 1 MiB.')
    chunks.push(chunk)
  }
  return { input: JSON.parse(Buffer.concat(chunks).toString('utf8')) as unknown }
}
