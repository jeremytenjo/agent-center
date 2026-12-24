import { realpath, stat } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { readActivityIntakeDiagnostics } from '../../activitySpool/activityIntakeDiagnostics/activityIntakeDiagnostics'
import { drainActivitySpool } from '../../activitySpool/drainActivitySpool/drainActivitySpool'
import {
  listActivityCheckpoints,
  listInternalNativeSessions,
  markActivitySourceMissing,
} from '../../activityStorage/activityStorage'
import {
  registerActivityLocation,
  type ActivityProject,
} from '../../projectActivity/projectActivity'
import {
  assertOutsideRepository,
  resolveDatabasePath,
} from '../../../database/resolveDatabasePath/resolveDatabasePath'
import { resolveUserDataDirectory } from '../../../storage/resolveUserDataDirectory/resolveUserDataDirectory'
import type { ExternalActivityAdapter, HookDelivery } from '../adapterContract'
import { collectNativeHistory } from '../collectNativeHistory/collectNativeHistory'
import { collectExternalTranscript } from '../collectExternalTranscript/collectExternalTranscript'
import type { ExternalSettings } from '../externalConfig/externalConfig'
import {
  findExternalCheckout,
  withinDirectory,
} from '../externalProjects/externalProjects'
import {
  authorizedDestination,
  resolveExternalPermission,
} from '../externalAuthorization/externalAuthorization'
import { listTranscriptPaths, transcriptCursorSchema } from '../utils/readTranscript'

type CollectProps = {
  adapter: ExternalActivityAdapter
  settings: ExternalSettings
  cwd: string
  delivery?: HookDelivery
  transcript?: string
  range?: { since?: string; until?: string }
  deadline?: number
  includeDiagnostics?: boolean
  discovery?: Map<
    NonNullable<ExternalActivityAdapter['transcripts']>[number],
    ReturnType<typeof listTranscriptPaths>
  >
}

type Totals = ReturnType<typeof emptyTotals>

type TranscriptContext = Omit<
  Parameters<typeof collectExternalTranscript>[0],
  'source' | 'path'
>

const emptyTotals = () => ({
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
})

const countIssue = (props: { totals: Totals; issue: string; count?: number }) => {
  props.totals.issues[props.issue] =
    (props.totals.issues[props.issue] ?? 0) + (props.count ?? 1)
}

export async function collectExternalActivity(props: CollectProps) {
  const totals = emptyTotals()
  const preferences = props.settings.integrations[props.adapter.id]
  if (
    !preferences?.enabled ||
    !(props.adapter.transcripts?.length || props.adapter.history?.length)
  )
    return { ...totals, state: 'disabled-or-unsupported' }
  const { location, common } = await resolveCheckout({
    cwd: props.cwd,
    delivery: props.delivery,
    roots: Object.values(preferences.projects).map(({ root }) => root),
  })
  const { permission } = location
    ? await resolveExternalPermission({ preferences, location, common })
    : {}
  if (!location || !permission) return { ...totals, state: 'unauthorized-workspace' }
  const { destination } = await authorizedDestination({
    checkout: location,
    permission,
    preferences,
    common,
  })
  if (!destination) return { ...totals, state: 'unresolved-owner' }
  assertStorageOutsideSources({ adapter: props.adapter, repositoryRoot: location.root })
  for (const cwd of props.delivery?.workspaces ?? []) {
    if (
      (await findExternalCheckout({ cwd })).location?.checkoutWitness !==
      location.checkoutWitness
    )
      return { ...totals, state: 'unresolved-multi-root-workspace' }
  }
  const { project } = openProject({ destination, delivery: props.delivery })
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
  const checkoutLookup = Promise.resolve({ location, common })
  const context: TranscriptContext = {
    adapter: props.adapter,
    checkout: location,
    gitCheckout: Boolean(common),
    destination,
    project,
    permission,
    preferences,
    checkpoints,
    internalSessionIds,
    checkoutCache: new Map([
      [props.cwd, checkoutLookup],
      [location.root, checkoutLookup],
    ]),
    delivery: props.delivery,
    range: props.range,
    deadline: props.deadline,
  }
  await collectTranscripts({ props, context, selectedTranscript, visitedPaths, totals })
  if (project && checkpoints && !props.range && !selectedTranscript && !totals.capped)
    await markMissingTranscripts({
      project,
      checkpoints,
      workspace: location.checkoutWitness,
      visitedPaths,
      totals,
    })
  if (project && !props.delivery)
    await collectHistories({ context, project, selectedTranscript, visitedPaths, totals })
  if (selectedTranscript && !visitedPaths.size) {
    totals.unresolved += 1
    totals.issues['use-a-recognized-native-transcript-path'] = 1
  }
  if (props.includeDiagnostics === false) return { ...totals, state: 'enabled' }
  let diagnostics
  try {
    diagnostics = readActivityIntakeDiagnostics({ root: destination.root })
  } catch {
    totals.issues['check-activity-intake-diagnostics'] = 1
  }
  return { ...totals, state: 'enabled', diagnostics }
}

/**
 * Finds the checkout a hook ran in. A hook delivery from outside any repository
 * falls back to the one enabled project root that contains its directory.
 */
async function resolveCheckout(props: {
  cwd: string
  delivery?: HookDelivery
  roots: string[]
}): Promise<Awaited<ReturnType<typeof findExternalCheckout>>> {
  const found = await findExternalCheckout({ cwd: props.cwd, explicit: !props.delivery })
  if (found.location || !found.notRepository || !props.delivery) return found
  const canonical = isAbsolute(props.cwd)
    ? await realpath(props.cwd).catch(() => undefined)
    : undefined
  const matches = canonical
    ? props.roots.filter(
        (root) =>
          withinDirectory({ directory: root, path: canonical }).relativePath !==
          undefined,
      )
    : []
  if (matches.length !== 1) return found
  const { location, common } = await findExternalCheckout({
    cwd: matches[0],
    explicit: true,
  })
  return { location, common, notRepository: found.notRepository }
}

/** Refuses to run when Agent Center's own storage sits inside the checkout or a history store. */
function assertStorageOutsideSources(props: {
  adapter: ExternalActivityAdapter
  repositoryRoot: string
}) {
  const { userDataDirectory } = resolveUserDataDirectory({})
  const databasePath =
    process.env.AGENT_CENTER_DATABASE_PATH &&
    !isAbsolute(process.env.AGENT_CENTER_DATABASE_PATH)
      ? undefined
      : resolveDatabasePath({}).databasePath
  const spoolPath =
    process.env.AGENT_CENTER_ACTIVITY_SPOOL ??
    join(userDataDirectory, 'activity-ingestion.sqlite')
  ;[databasePath, spoolPath].forEach((target) => {
    if (!target) return
    assertOutsideRepository({ target, repositoryRoot: props.repositoryRoot })
    props.adapter.history?.forEach((source) => {
      if (source.kind === 'sqlite' && source.path)
        assertOutsideRepository({ target, repositoryRoot: dirname(source.path) })
    })
  })
}

function openProject(props: {
  destination: TranscriptContext['destination']
  delivery?: HookDelivery
}): { project: ActivityProject | undefined } {
  try {
    drainActivitySpool({
      location: props.destination,
      limit: props.delivery ? 4 : undefined,
    })
    return {
      project: registerActivityLocation({
        location: props.destination,
        busyTimeoutMs: props.delivery ? 50 : undefined,
      }).project,
    }
  } catch {
    // Authorized hook deliveries can still use the independent intake spool.
    if (!props.delivery)
      throw new Error(
        'Primary activity storage is unavailable. Restore it and run reconciliation.',
      )
    return { project: undefined }
  }
}

async function collectTranscripts(props: {
  props: CollectProps
  context: TranscriptContext
  selectedTranscript?: string
  visitedPaths: Set<string>
  totals: Totals
}) {
  const { totals, selectedTranscript } = props
  const { discovery, deadline } = props.props
  for (const source of props.props.adapter.transcripts ?? []) {
    const { paths, capped } = selectedTranscript
      ? { paths: [selectedTranscript], capped: false }
      : await (discovery?.get(source) ??
          (() => {
            const discovered = listTranscriptPaths({ source })
            discovery?.set(source, discovered)
            return discovered
          })())
    totals.capped ||= capped
    for (const path of paths) {
      if (deadline && Date.now() > deadline) {
        totals.capped = true
        break
      }
      if (selectedTranscript) {
        const { relativePath } = withinDirectory({ directory: source.directory, path })
        if (!relativePath || !source.match({ relativePath })) continue
      }
      try {
        props.visitedPaths.add(path)
        const result = await collectExternalTranscript({ ...props.context, source, path })
        totals[result.status] += 1
        totals.malformed += result.malformed
        totals.records += result.records
        totals.messages += result.messages
        totals.incomplete += Number(result.incomplete)
        totals.pending ||= result.pending
      } catch (error) {
        totals.failed += 1
        countIssue({ totals, issue: transcriptIssue({ error }) })
      }
    }
  }
}

function transcriptIssue(props: { error: unknown }): string {
  const cause = props.error as NodeJS.ErrnoException
  if (cause.code === 'EACCES' || cause.code === 'EPERM')
    return 'check-transcript-permissions'
  if (cause.code?.startsWith('Z_') || cause.code?.startsWith('ERR_ZSTD'))
    return 'check-compressed-transcript-format'
  return 'check-activity-status-and-retry'
}

/** Marks checkpointed transcripts of this workspace that no longer exist on disk. */
async function markMissingTranscripts(props: {
  project: ActivityProject
  checkpoints: Map<string, string>
  workspace: string | undefined
  visitedPaths: Set<string>
  totals: Totals
}) {
  for (const [sourceKey, raw] of props.checkpoints) {
    const parsed = transcriptCursorSchema.safeParse(JSON.parse(raw))
    if (!parsed.success || parsed.data.workspace !== props.workspace || !parsed.data.path)
      continue
    if (props.visitedPaths.has(parsed.data.path)) continue
    const missing = await stat(parsed.data.path).then(
      () => false,
      (error: NodeJS.ErrnoException) => error.code === 'ENOENT',
    )
    if (
      missing &&
      markActivitySourceMissing({ project: props.project, sourceKey }).changed
    )
      props.totals.missing += 1
  }
}

async function collectHistories(props: {
  context: TranscriptContext
  project: ActivityProject
  selectedTranscript?: string
  visitedPaths: Set<string>
  totals: Totals
}) {
  const { context, totals, selectedTranscript } = props
  for (const source of context.adapter.history ?? []) {
    if (selectedTranscript && selectedTranscript !== source.path) continue
    if (source.path && selectedTranscript) props.visitedPaths.add(source.path)
    try {
      const { report, failed } = await collectNativeHistory({
        source,
        adapter: context.adapter,
        checkout: context.checkout,
        gitCheckout: context.gitCheckout,
        checkoutCache: context.checkoutCache,
        destination: context.destination,
        project: props.project,
        permission: context.permission,
        range: context.range,
        internalSessionIds: context.internalSessionIds,
      })
      totals.failed += failed
      totals.pending ||= report.pending
      totals.capped ||= report.capped
      ;(
        [
          'processed',
          'unchanged',
          'unresolved',
          'incomplete',
          'malformed',
          'records',
          'messages',
        ] as const
      ).forEach((field) => {
        totals[field] += report[field]
      })
      Object.entries(report.issues).forEach(([issue, count]) =>
        countIssue({ totals, issue, count }),
      )
    } catch {
      totals.failed += 1
      countIssue({ totals, issue: 'check-native-history-storage-and-retry' })
    }
  }
}
