import { join } from 'node:path'
import { featureIdSchema } from '../../../../schemas/ids'
import { featureAgentWorktreePath } from '../../../agents/agentWorktrees/agentWorktrees'
import {
  featureWorktreeBranch,
  featureWorktreePath,
} from '../../../features/featureWorktrees/featureWorktrees'
import { loadFeatureBundle } from '../../../features/loadFeatureBundle/loadFeatureBundle'
import { resolveUserDataDirectory } from '../../../storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { assertOutsideRepository } from '../../../database/resolveDatabasePath/resolveDatabasePath'
import { readActivityIntakeDiagnostics } from '../../activitySpool/activitySpool'
import {
  activityKey,
  resolveActivityProject,
} from '../../projectActivity/projectActivity'
import { externalCapabilities } from '../adapterRegistry/adapterRegistry'
import type { ExternalActivityAdapter } from '../adapterContract'
import {
  configureExternalHook,
  inspectExternalHook,
  readExternalSettings,
  updateExternalSettings,
} from '../externalConfig/externalConfig'
import {
  externalWorktreeBranch,
  findExternalCheckout,
} from '../externalProjects/externalProjects'
import { collectExternalActivity } from '../collectExternalActivity/collectExternalActivity'

export async function describeExternalIntegration(props: {
  adapter: ExternalActivityAdapter
  root?: string
}) {
  const { settings } = await readExternalSettings()
  const selection = settings.integrations[props.adapter.id]
  const hook = await inspectExternalHook({ adapter: props.adapter }).catch(() => ({
    installed: false,
    error:
      'Could not read provider hook configuration. Check the provider’s global JSON file.',
  }))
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
      authorizedProjects: Object.values(selection?.projects ?? {}).map(
        ({ root, owner, featureId }) => ({ root, owner, featureId }),
      ),
      ...externalCapabilities({ adapter: props.adapter }),
      hook: { ...hook, file: props.adapter.hook?.file },
      diagnostics: props.root
        ? readActivityIntakeDiagnostics({ root: props.root })
        : undefined,
    },
  }
}

export async function manageExternalIntegration(props: {
  adapter: ExternalActivityAdapter
  action: 'enable' | 'disable' | 'authorize' | 'revoke' | 'bind' | 'install' | 'remove'
  root?: string
  cwd?: string
  owner?: string
  featureId?: string
  nativeSession?: string
  client?: string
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
  let selectedFeature = props.featureId
  if (props.action === 'authorize') {
    if (owner && !selectedFeature) {
      const { branch } = await externalWorktreeBranch({ root: location.root })
      const candidate = /^ac\/([^/]+)\/([^/]+)$/.exec(branch ?? '')
      const feature = featureIdSchema.safeParse(candidate?.[1])
      if (candidate && feature.success) {
        const bundle = await loadFeatureBundle({ root, featureId: feature.data }).catch(
          () => undefined,
        )
        const featureCheckout =
          bundle &&
          branch === featureWorktreeBranch({ featureId: feature.data }) &&
          location.root === featureWorktreePath({ root, featureId: feature.data })
        const agentCheckout = bundle?.state.featureAgents?.some(
          (agent) =>
            !agent.worktreePrunedAt &&
            agent.worktreeBranch === branch &&
            location.root ===
              featureAgentWorktreePath({
                root,
                featureId: feature.data,
                agentId: agent.id,
              }),
        )
        if (featureCheckout || agentCheckout) selectedFeature = feature.data
      }
    }
    if (selectedFeature) {
      const featureId = featureIdSchema.parse(selectedFeature)
      await loadFeatureBundle({ root, featureId })
    }
    await resolveActivityProject({ root })
  }
  const nativeSession = props.nativeSession
  return updateExternalSettings({
    root: location.root,
    update: ({ settings }) => {
      const selection = settings.integrations[props.adapter.id] ?? {
        enabled: false,
        projects: {},
      }
      if (props.action === 'authorize') {
        selection.projects[witness] = {
          root: location.root,
          owner: owner?.root,
          ownerWitness: owner?.checkoutWitness,
          featureId: selectedFeature,
        }
      } else if (props.action === 'revoke') {
        delete selection.projects[witness]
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
        if (!selection.projects[witness])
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
  for (const adapter of props.adapters.values()) {
    const prefs = settings.integrations[adapter.id]
    if (!prefs?.enabled || !adapter.transcripts?.length) continue
    for (const { root } of Object.values(prefs.projects)) {
      try {
        reports.push({
          integration: adapter.id,
          root,
          result: await collectExternalActivity({ adapter, settings, cwd: root }),
        })
      } catch {
        reports.push({ integration: adapter.id, root, result: { state: 'unavailable' } })
      }
    }
  }
  return { reports }
}
