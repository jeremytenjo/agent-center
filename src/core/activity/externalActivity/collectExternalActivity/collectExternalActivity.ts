import { realpath, stat } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import {
  drainActivitySpool,
  readActivityIntakeDiagnostics,
} from '../../activitySpool/activitySpool'
import {
  listActivityCheckpoints,
  listInternalNativeSessions,
  markActivitySourceMissing,
} from '../../activityStorage/activityStorage'
import {
  registerActivityLocation,
  type ActivityProject,
  type ProjectLocation,
} from '../../projectActivity/projectActivity'
import {
  assertOutsideRepository,
  resolveDatabasePath,
} from '../../../database/resolveDatabasePath/resolveDatabasePath'
import { resolveUserDataDirectory } from '../../../storage/resolveUserDataDirectory/resolveUserDataDirectory'
import type { ExternalActivityAdapter, HookDelivery } from '../adapterContract'
import { collectExternalTranscript } from '../collectExternalTranscript/collectExternalTranscript'
import type {
  ExternalPermission,
  ExternalSettings,
} from '../externalConfig/externalConfig'
import {
  findExternalCheckout,
  withinDirectory,
} from '../externalProjects/externalProjects'
import { listTranscriptPaths, transcriptCursorSchema } from '../utils/readTranscript'

async function authorizedDestination(props: {
  checkout: ProjectLocation
  permission: ExternalPermission
  common?: string
}) {
  if (!props.permission.owner) return { destination: props.checkout }
  const owner = await findExternalCheckout({
    cwd: props.permission.owner,
    explicit: true,
  })
  return {
    destination:
      owner.location &&
      owner.location.checkoutWitness === props.permission.ownerWitness &&
      props.common &&
      props.common === owner.common
        ? owner.location
        : undefined,
  }
}

export async function collectExternalActivity(props: {
  adapter: ExternalActivityAdapter
  settings: ExternalSettings
  cwd: string
  delivery?: HookDelivery
  transcript?: string
  range?: { since?: string; until?: string }
  deadline?: number
}) {
  const totals = {
    processed: 0,
    unchanged: 0,
    unresolved: 0,
    missing: 0,
    malformed: 0,
    records: 0,
    messages: 0,
    failed: 0,
    incomplete: 0,
    pending: false,
    capped: false,
    issues: {} as Record<string, number>,
  }
  const preferences = props.settings.integrations[props.adapter.id]
  if (!preferences?.enabled || !props.adapter.transcripts?.length)
    return { ...totals, state: 'disabled-or-unsupported' }
  let { location, common } = await findExternalCheckout({
    cwd: props.cwd,
    explicit: !props.delivery,
  })
  if (!location && props.delivery) {
    const canonical = isAbsolute(props.cwd)
      ? await realpath(props.cwd).catch(() => undefined)
      : undefined
    const matches = canonical
      ? Object.values(preferences.projects).filter(
          ({ root }) =>
            withinDirectory({ directory: root, path: canonical }).relativePath !==
            undefined,
        )
      : []
    if (matches.length === 1)
      ({ location, common } = await findExternalCheckout({
        cwd: matches[0].root,
        explicit: true,
      }))
  }
  const permission =
    location?.checkoutWitness && preferences.projects[location.checkoutWitness]
  if (!location || !permission) return { ...totals, state: 'unauthorized-workspace' }
  const { destination } = await authorizedDestination({
    checkout: location,
    permission,
    common,
  })
  if (!destination) return { ...totals, state: 'unresolved-owner' }
  const { userDataDirectory } = resolveUserDataDirectory({})
  const databasePath =
    process.env.AGENT_CENTER_DATABASE_PATH &&
    !isAbsolute(process.env.AGENT_CENTER_DATABASE_PATH)
      ? undefined
      : resolveDatabasePath({}).databasePath
  const spoolPath =
    process.env.AGENT_CENTER_ACTIVITY_SPOOL ??
    join(userDataDirectory, 'activity-ingestion.sqlite')
  const storagePaths = [databasePath, spoolPath]
  storagePaths.forEach((target) => {
    if (target) assertOutsideRepository({ target, repositoryRoot: location.root })
  })
  if (props.delivery?.workspaces) {
    for (const cwd of props.delivery.workspaces) {
      if (
        (await findExternalCheckout({ cwd })).location?.checkoutWitness !==
        location.checkoutWitness
      ) {
        return { ...totals, state: 'unresolved-multi-root-workspace' }
      }
    }
  }
  let project: ActivityProject | undefined
  try {
    drainActivitySpool({ location: destination, limit: props.delivery ? 4 : undefined })
    project = registerActivityLocation({
      location: destination,
      busyTimeoutMs: props.delivery ? 50 : undefined,
    }).project
  } catch {
    // Authorized hook deliveries can still use the independent intake spool.
    if (!props.delivery)
      throw new Error(
        'Primary activity storage is unavailable. Restore it and run reconciliation.',
      )
  }
  const checkpoints =
    project && !props.delivery
      ? listActivityCheckpoints({
          project,
          processor: `external:${props.adapter.id}:v${props.adapter.version}`,
        }).checkpoints
      : undefined
  const internalSessionIds =
    project && props.adapter.internalRuntime
      ? listInternalNativeSessions({ project, runtime: props.adapter.internalRuntime })
          .sessionIds
      : undefined
  const selectedTranscript = props.delivery?.path ?? props.transcript
  const visitedPaths = new Set<string>()
  const checkoutCache = new Map([[props.cwd, Promise.resolve({ location, common })]])
  for (const source of props.adapter.transcripts) {
    const { paths, capped } = selectedTranscript
      ? { paths: [selectedTranscript], capped: false }
      : await listTranscriptPaths({ source })
    totals.capped ||= capped
    for (const path of paths) {
      if (props.deadline && Date.now() > props.deadline) {
        totals.capped = true
        break
      }
      if (selectedTranscript) {
        const { relativePath } = withinDirectory({ directory: source.directory, path })
        if (!relativePath || !source.match({ relativePath })) continue
      }
      try {
        visitedPaths.add(path)
        const result = await collectExternalTranscript({
          adapter: props.adapter,
          source,
          path,
          checkout: location,
          gitCheckout: Boolean(common),
          destination,
          project,
          permission,
          preferences,
          checkpoints,
          internalSessionIds,
          checkoutCache,
          delivery: props.delivery,
          range: props.range,
          deadline: props.deadline,
        })
        totals[result.status] += 1
        totals.malformed += result.malformed
        totals.records += result.records
        totals.messages += result.messages
        totals.incomplete += Number(result.incomplete)
        totals.pending ||= result.pending
      } catch (error) {
        totals.failed += 1
        const cause = error as NodeJS.ErrnoException
        const issue =
          cause.code === 'EACCES' || cause.code === 'EPERM'
            ? 'check-transcript-permissions'
            : cause.code?.startsWith('Z_') || cause.code?.startsWith('ERR_ZSTD')
              ? 'check-compressed-transcript-format'
              : 'check-activity-status-and-retry'
        totals.issues[issue] = (totals.issues[issue] ?? 0) + 1
      }
    }
  }
  if (project && checkpoints && !props.range && !selectedTranscript && !totals.capped) {
    for (const [sourceKey, raw] of checkpoints) {
      const parsed = transcriptCursorSchema.safeParse(JSON.parse(raw))
      if (
        !parsed.success ||
        parsed.data.workspace !== location.checkoutWitness ||
        !parsed.data.path
      )
        continue
      if (visitedPaths.has(parsed.data.path)) continue
      const missing = await stat(parsed.data.path).then(
        () => false,
        (error: NodeJS.ErrnoException) => error.code === 'ENOENT',
      )
      if (missing && markActivitySourceMissing({ project, sourceKey }).changed)
        totals.missing += 1
    }
  }
  if (selectedTranscript && !visitedPaths.size) {
    totals.unresolved += 1
    totals.issues['use-a-recognized-native-transcript-path'] = 1
  }
  let diagnostics
  try {
    diagnostics = readActivityIntakeDiagnostics({ root: destination.root })
  } catch {
    totals.issues['check-activity-intake-diagnostics'] = 1
  }
  return { ...totals, state: 'enabled', diagnostics }
}
