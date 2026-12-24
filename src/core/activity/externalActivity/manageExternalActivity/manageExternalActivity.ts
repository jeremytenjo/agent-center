import { gitActivityPolicyId } from '../../gitActivity/contract'
import { access, realpath } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import { featureIdSchema } from '../../../../schemas/ids'
import { loadFeatureBundle } from '../../../features/loadFeatureBundle/loadFeatureBundle'
import { resolveUserDataDirectory } from '../../../storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { assertOutsideRepository } from '../../../database/resolveDatabasePath/resolveDatabasePath'
import { readActivityIntakeDiagnostics } from '../../activitySpool/activityIntakeDiagnostics/activityIntakeDiagnostics'
import {
  activityKey,
  activityDirectoryWitness,
  resolveActivityProject,
} from '../../projectActivity/projectActivity'
import { externalCapabilities } from '../adapterRegistry/adapterRegistry'
import type { ExternalActivityAdapter } from '../adapterContract'
import {
  configureExternalHook,
  externalPolicySchema,
  inspectExternalHook,
  readExternalSettings,
  updateExternalSettings,
} from '../externalConfig/externalConfig'
import { findExternalCheckout } from '../externalProjects/externalProjects'
import {
  listExternalPolicyProjects,
  resolveExternalPermission,
} from '../externalAuthorization/externalAuthorization'
import { collectExternalActivity } from '../collectExternalActivity/collectExternalActivity'

export async function describeExternalIntegration(props: {
  adapter: ExternalActivityAdapter
  root?: string
  hookCommand?: string
  hookFile?: string
}) {
  const { settings } = await readExternalSettings()
  const selection = settings.integrations[props.adapter.id]
  const hook = await inspectExternalHook({
    adapter: props.adapter,
    command: props.hookCommand,
  }).catch(() => ({
    installed: false,
    error:
      'Could not read provider hook configuration. Check the provider’s global JSON file.',
  }))
  const artifactMissing =
    'count' in hook && Boolean(hook.count) && props.hookFile
      ? await access(props.hookFile).then(
          () => false,
          () => true,
        )
      : false
  const stale = ('stale' in hook && hook.stale) || artifactMissing
  return {
    integration: {
      id: props.adapter.id,
      version: props.adapter.version,
      harness: props.adapter.harness,
      defaultProvider: props.adapter.defaultProvider,
      clients: props.adapter.clients,
      limitations: props.adapter.limitations ?? [],
      detection: props.adapter.detect().clients,
      enabled: selection?.enabled ?? false,
      policy: selection?.policy ?? {
        scope: 'individual',
        trustedDirectories: [],
        inheritWorktrees: false,
      },
      exclusions: selection?.exclusions ?? [],
      authorizedProjects: Object.values(selection?.projects ?? {}).map(
        ({ root, owner, featureId }) => ({ root, owner, featureId }),
      ),
      ...externalCapabilities({ adapter: props.adapter }),
      hook: {
        ...hook,
        stale,
        artifactMissing,
        file: props.adapter.hook?.file,
        repair: stale
          ? `ac activity external repair ${props.adapter.id} --confirm-hooks`
          : undefined,
      },
      diagnostics: props.root
        ? readActivityIntakeDiagnostics({ root: props.root })
        : undefined,
    },
  }
}

type ManageProps = {
  adapter: ExternalActivityAdapter
  action:
    | 'enable'
    | 'disable'
    | 'authorize'
    | 'revoke'
    | 'bind'
    | 'install'
    | 'remove'
    | 'policy'
  root?: string
  cwd?: string
  owner?: string
  featureId?: string
  nativeSession?: string
  client?: string
  scope?: string
  trustedDirectories?: string[]
  inheritWorktrees?: boolean
  hookAuthorized?: boolean
  hookCommand?: string
}

type Settings = Awaited<ReturnType<typeof readExternalSettings>>['settings']
type Selection = NonNullable<Settings['integrations'][string]>
type Checkout = NonNullable<Awaited<ReturnType<typeof findExternalCheckout>>['location']>

const selectionOf = (props: { settings: Settings; adapterId: string }): Selection =>
  props.settings.integrations[props.adapterId] ?? { enabled: false, projects: {} }

export async function manageExternalIntegration(props: ManageProps) {
  const { location, common } = props.root
    ? await findExternalCheckout({ cwd: props.root, explicit: true })
    : {}
  if (props.root && !location)
    throw new Error(
      'Use the canonical checkout root or a standalone workspace directory.',
    )
  const boundary =
    location ??
    (props.cwd ? (await findExternalCheckout({ cwd: props.cwd })).location : undefined)
  if (props.action === 'install' || props.action === 'remove') {
    return configureExternalHook({
      adapter: props.adapter,
      root: boundary?.root,
      authorized: props.hookAuthorized === true,
      command: props.action === 'install' ? props.hookCommand : undefined,
    })
  }
  if (props.action === 'policy') return updatePolicy({ props, root: boundary?.root })
  if (props.action === 'enable' || props.action === 'disable') {
    return updateExternalSettings({
      root: boundary?.root,
      update: ({ settings }) => {
        const selection = selectionOf({ settings, adapterId: props.adapter.id })
        selection.enabled = props.action === 'enable'
        settings.integrations[props.adapter.id] = selection
      },
    })
  }
  const witness = location?.checkoutWitness
  if (!location || !witness)
    throw new Error('Pass --root with the workspace to authorize or revoke.')
  return updateProjectAccess({ props, location, witness, common })
}

async function updatePolicy(props: { props: ManageProps; root?: string }) {
  const { props: request } = props
  const trustedDirectories = await Promise.all(
    (request.trustedDirectories ?? []).map(async (directory) => {
      if (!isAbsolute(directory)) throw new Error('Pass an absolute trusted directory.')
      const root = await realpath(directory)
      const { fingerprint } = await activityDirectoryWitness({ path: root })
      if (!fingerprint) throw new Error(`Trusted directory is not a directory: ${root}`)
      return { root, witness: fingerprint }
    }),
  )
  const policy = externalPolicySchema.parse({
    scope: request.scope,
    trustedDirectories,
    inheritWorktrees: request.inheritWorktrees === true,
  })
  if ((policy.scope === 'trusted') !== Boolean(trustedDirectories.length))
    throw new Error(
      'Trusted scope requires --directory. Other scopes take no directories.',
    )
  return updateExternalSettings({
    root: props.root,
    update: ({ settings }) => {
      const selection = selectionOf({ settings, adapterId: request.adapter.id })
      selection.policy = policy
      settings.integrations[request.adapter.id] = selection
    },
  })
}

/** Authorizes or revokes a workspace, or binds a native session to it. */
async function updateProjectAccess(props: {
  props: ManageProps
  location: Checkout
  witness: string
  common?: string
}) {
  const { props: request, location, witness, common } = props
  const { location: owner, common: ownerCommon } = request.owner
    ? await findExternalCheckout({ cwd: request.owner, explicit: true })
    : {}
  if (
    request.owner &&
    (!owner || owner.root === location.root || !common || common !== ownerCommon)
  ) {
    throw new Error(
      'The owner and workspace must be distinct linked worktrees from the same Git checkout.',
    )
  }
  const root = owner?.root ?? location.root
  const { userDataDirectory } = resolveUserDataDirectory({})
  assertOutsideRepository({
    target: join(userDataDirectory, 'external-activity.json'),
    repositoryRoot: root,
  })
  const repositoryWitness =
    request.adapter.id === gitActivityPolicyId && common
      ? (await activityDirectoryWitness({ path: common })).fingerprint
      : undefined
  if (
    request.adapter.id === gitActivityPolicyId &&
    request.action === 'authorize' &&
    !repositoryWitness
  )
    throw new Error('Git activity requires a Git checkout with a stable identity.')
  const selectedFeature =
    request.action === 'authorize'
      ? (await prepareAuthorization({ request, owner, location, root })).featureId
      : request.featureId
  const { settings } =
    request.action === 'bind' ? await readExternalSettings() : { settings: undefined }
  const bindingPreferences = settings?.integrations[request.adapter.id]
  const bindPermission =
    bindingPreferences &&
    (
      await resolveExternalPermission({
        preferences: bindingPreferences,
        location,
        common,
      })
    ).permission
  return updateExternalSettings({
    root: location.root,
    update: ({ settings }) => {
      const selection = selectionOf({ settings, adapterId: request.adapter.id })
      if (request.action === 'authorize') {
        if (selection.exclusions)
          selection.exclusions = selection.exclusions.filter(
            (entry) => entry.root !== location.root && entry.witness !== witness,
          )
        selection.projects[witness] = {
          root: location.root,
          owner: owner?.root,
          ownerWitness: owner?.checkoutWitness,
          repositoryWitness,
          featureId: selectedFeature,
        }
      } else if (request.action === 'revoke')
        revokeProject({ selection, root: location.root, witness })
      else
        bindSession({
          request,
          selection,
          root: location.root,
          allowed:
            Boolean(bindPermission) &&
            JSON.stringify(selection) === JSON.stringify(bindingPreferences),
        })
      settings.integrations[request.adapter.id] = selection
    },
  })
}

/** Checks the feature a workspace will report to, resolving a linked worktree's own feature. */
async function prepareAuthorization(props: {
  request: ManageProps
  owner?: Checkout
  location: Checkout
  root: string
}): Promise<{ featureId?: string }> {
  let featureId = props.request.featureId
  if (props.owner && !featureId) {
    const { verifyExternalWorktree } =
      await import('../verifyExternalWorktree/verifyExternalWorktree')
    featureId = (
      await verifyExternalWorktree({
        root: props.owner.root,
        worktree: props.location.root,
      })
    ).featureId
  }
  if (featureId)
    await loadFeatureBundle({
      root: props.root,
      featureId: featureIdSchema.parse(featureId),
    })
  await resolveActivityProject({ root: props.root })
  return { featureId }
}

function revokeProject(props: { selection: Selection; root: string; witness: string }) {
  const { selection } = props
  delete selection.projects[props.witness]
  selection.exclusions = [
    ...(selection.exclusions ?? []).filter(
      (entry) => entry.root !== props.root && entry.witness !== props.witness,
    ),
    { root: props.root, witness: props.witness },
  ]
  if (selection.sessions)
    selection.sessions = Object.fromEntries(
      Object.entries(selection.sessions).filter(
        ([, binding]) => binding.cwd !== props.root,
      ),
    )
}

function bindSession(props: {
  request: ManageProps
  selection: Selection
  root: string
  allowed: boolean
}) {
  const { request, selection } = props
  const nativeSession = request.nativeSession
  if (
    !request.adapter.requiresBinding ||
    !nativeSession ||
    !/^[\w-]{1,128}$/.test(nativeSession)
  )
    throw new Error(
      'This command requires an integration with explicit session binding and a valid native session ID.',
    )
  if (!props.allowed)
    throw new Error('Authorize collection for this checkout before binding a session.')
  if (
    request.client &&
    !request.adapter.clients.some((client) => client.id === request.client)
  )
    throw new Error('Unknown integration client.')
  const key = activityKey({ parts: [nativeSession] })
  const sessions = selection.sessions ?? {}
  if (sessions[key] && sessions[key].cwd !== props.root)
    throw new Error('This native session is already bound to another checkout.')
  sessions[key] = { cwd: props.root, client: request.client }
  selection.sessions = sessions
}

export async function pollExternalIntegrations(props: {
  adapters: ReadonlyMap<string, ExternalActivityAdapter>
}) {
  const { settings } = await readExternalSettings()
  const reports = []
  const discovery: NonNullable<
    Parameters<typeof collectExternalActivity>[0]['discovery']
  > = new Map()
  const capped: string[] = []
  for (const adapter of props.adapters.values()) {
    const prefs = settings.integrations[adapter.id]
    if (!prefs?.enabled || !(adapter.transcripts?.length || adapter.history?.length))
      continue
    const candidates = await listExternalPolicyProjects({ preferences: prefs })
    if (candidates.capped) capped.push(adapter.id)
    for (const root of candidates.roots) {
      try {
        const result = await collectExternalActivity({
          adapter,
          settings,
          cwd: root,
          discovery,
        })
        if (result.state === 'enabled')
          reports.push({ integration: adapter.id, root, result })
      } catch {
        reports.push({ integration: adapter.id, root, result: { state: 'unavailable' } })
      }
    }
  }
  return { reports, capped }
}
