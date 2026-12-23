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

export async function manageExternalIntegration(props: {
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
}) {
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
  const { userDataDirectory } = resolveUserDataDirectory({})
  if (props.action === 'install' || props.action === 'remove') {
    return configureExternalHook({
      adapter: props.adapter,
      root: boundary?.root,
      authorized: props.hookAuthorized === true,
      command: props.action === 'install' ? props.hookCommand : undefined,
    })
  }
  if (props.action === 'policy') {
    const trustedDirectories = await Promise.all(
      (props.trustedDirectories ?? []).map(async (directory) => {
        if (!isAbsolute(directory)) throw new Error('Pass an absolute trusted directory.')
        const root = await realpath(directory)
        const { fingerprint } = await activityDirectoryWitness({ path: root })
        if (!fingerprint) throw new Error(`Trusted directory is not a directory: ${root}`)
        return { root, witness: fingerprint }
      }),
    )
    const policy = externalPolicySchema.parse({
      scope: props.scope,
      trustedDirectories,
      inheritWorktrees: props.inheritWorktrees === true,
    })
    if ((policy.scope === 'trusted') !== Boolean(trustedDirectories.length))
      throw new Error(
        'Trusted scope requires --directory. Other scopes take no directories.',
      )
    return updateExternalSettings({
      root: boundary?.root,
      update: ({ settings }) => {
        const selection = settings.integrations[props.adapter.id] ?? {
          enabled: false,
          projects: {},
        }
        selection.policy = policy
        settings.integrations[props.adapter.id] = selection
      },
    })
  }
  if (props.action === 'enable' || props.action === 'disable') {
    return updateExternalSettings({
      root: boundary?.root,
      update: ({ settings }) => {
        const selection = settings.integrations[props.adapter.id] ?? {
          enabled: false,
          projects: {},
        }
        selection.enabled = props.action === 'enable'
        settings.integrations[props.adapter.id] = selection
      },
    })
  }
  const witness = location?.checkoutWitness
  if (!location || !witness)
    throw new Error('Pass --root with the workspace to authorize or revoke.')
  const { location: owner, common: ownerCommon } = props.owner
    ? await findExternalCheckout({ cwd: props.owner, explicit: true })
    : {}
  if (
    props.owner &&
    (!owner || owner.root === location.root || !common || common !== ownerCommon)
  ) {
    throw new Error(
      'The owner and workspace must be distinct linked worktrees from the same Git checkout.',
    )
  }
  const root = owner?.root ?? location.root
  assertOutsideRepository({
    target: join(userDataDirectory, 'external-activity.json'),
    repositoryRoot: root,
  })
  const repositoryWitness =
    props.adapter.id === gitActivityPolicyId && common
      ? (await activityDirectoryWitness({ path: common })).fingerprint
      : undefined
  if (
    props.adapter.id === gitActivityPolicyId &&
    props.action === 'authorize' &&
    !repositoryWitness
  )
    throw new Error('Git activity requires a Git checkout with a stable identity.')
  let selectedFeature = props.featureId
  if (props.action === 'authorize') {
    if (owner && !selectedFeature) {
      const { verifyExternalWorktree } =
        await import('../verifyExternalWorktree/verifyExternalWorktree')
      selectedFeature = (
        await verifyExternalWorktree({ root: owner.root, worktree: location.root })
      ).featureId
    }
    if (selectedFeature) {
      const featureId = featureIdSchema.parse(selectedFeature)
      await loadFeatureBundle({ root, featureId })
    }
    await resolveActivityProject({ root })
  }
  const nativeSession = props.nativeSession
  const { settings } =
    props.action === 'bind' ? await readExternalSettings() : { settings: undefined }
  const bindingPreferences = settings?.integrations[props.adapter.id]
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
      const selection = settings.integrations[props.adapter.id] ?? {
        enabled: false,
        projects: {},
      }
      if (props.action === 'authorize') {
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
      } else if (props.action === 'revoke') {
        delete selection.projects[witness]
        selection.exclusions = [
          ...(selection.exclusions ?? []).filter(
            (entry) => entry.root !== location.root && entry.witness !== witness,
          ),
          { root: location.root, witness },
        ]
        if (selection.sessions) {
          selection.sessions = Object.fromEntries(
            Object.entries(selection.sessions).filter(
              ([, binding]) => binding.cwd !== location.root,
            ),
          )
        }
      } else {
        if (
          !props.adapter.requiresBinding ||
          !nativeSession ||
          !/^[\w-]{1,128}$/.test(nativeSession)
        ) {
          throw new Error(
            'This command requires an integration with explicit session binding and a valid native session ID.',
          )
        }
        if (
          !bindPermission ||
          JSON.stringify(selection) !== JSON.stringify(bindingPreferences)
        )
          throw new Error(
            'Authorize collection for this checkout before binding a session.',
          )
        if (
          props.client &&
          !props.adapter.clients.some((client) => client.id === props.client)
        )
          throw new Error('Unknown integration client.')
        const key = activityKey({ parts: [nativeSession] })
        const sessions = selection.sessions ?? {}
        if (sessions[key] && sessions[key].cwd !== location.root)
          throw new Error('This native session is already bound to another checkout.')
        sessions[key] = { cwd: location.root, client: props.client }
        selection.sessions = sessions
      }
      settings.integrations[props.adapter.id] = selection
    },
  })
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
