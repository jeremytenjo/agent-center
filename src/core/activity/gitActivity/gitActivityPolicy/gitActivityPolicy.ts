import {
  assertOutsideRepository,
  resolveDatabasePath,
} from '../../../database/resolveDatabasePath/resolveDatabasePath'
import {
  activityDirectoryWitness,
  registerActivityLocation,
} from '../../projectActivity/projectActivity'
import {
  findExternalCheckout,
  externalWorktreeList,
} from '../../externalActivity/externalProjects/externalProjects'
import {
  authorizedDestination,
  listExternalPolicyProjects,
  resolveExternalPermission,
} from '../../externalActivity/externalAuthorization/externalAuthorization'
import {
  readExternalSettings,
  type ExternalPreferences,
} from '../../externalActivity/externalConfig/externalConfig'
import { reconcileActivity } from '../../reconcileActivity/reconcileActivity'
import {
  reconcileGitActivity,
  type AuthorizedGitRepository,
} from '../reconcileGitActivity/reconcileGitActivity'
import { correlateGitActivity } from '../gitCorrelation/gitCorrelation'

import { gitActivityPolicyId } from '../contract'
import { readBoundFeature } from '../../../runtime/boundFeature/boundFeature'

async function authorizedCheckout(props: {
  root: string
  preferences: ExternalPreferences
}) {
  const { location, common } = await findExternalCheckout({ cwd: props.root })
  if (!common || !location?.checkoutWitness) return {}
  const { permission } = await resolveExternalPermission({
    location,
    common,
    preferences: props.preferences,
  })
  if (!permission) return {}
  const { destination } = await authorizedDestination({
    checkout: location,
    permission,
    preferences: props.preferences,
    common,
  })
  if (!destination) return {}
  return {
    destination,
    common,
    checkout: { root: location.root, checkoutId: location.checkoutWitness },
  }
}

export async function resolveGitActivityRepository(props: {
  root: string
  preferences?: ExternalPreferences
}): Promise<{ repository?: AuthorizedGitRepository }> {
  const preferences =
    props.preferences ??
    (await readExternalSettings()).settings.integrations[gitActivityPolicyId]
  if (!preferences?.enabled) return {}
  const { destination, common, checkout } = await authorizedCheckout({
    root: props.root,
    preferences,
  })
  if (!destination || !common || !checkout) return {}
  const { databasePath } = resolveDatabasePath({})
  ;[destination.root, common, checkout.root].forEach((repositoryRoot) =>
    assertOutsideRepository({ target: databasePath, repositoryRoot }),
  )
  const { project } = registerActivityLocation({ location: destination })
  const candidates = new Set([destination.root, checkout.root])
  const { roots } = await externalWorktreeList({ root: checkout.root })
  roots.forEach((root) => candidates.add(root))
  const excludedRoots = new Set(preferences.exclusions?.map((entry) => entry.root))
  const excludedCheckoutIds = new Set(
    preferences.exclusions?.map((entry) => entry.witness),
  )
  const checkouts: AuthorizedGitRepository['checkouts'] = []
  for (const root of candidates) {
    const { fingerprint } = await activityDirectoryWitness({ path: root })
    if (preferences.exclusions?.some((entry) => entry.witness === fingerprint))
      excludedRoots.add(root)
    if (excludedRoots.has(root)) continue
    if (root === checkout.root) {
      checkouts.push(checkout)
      continue
    }
    const match = await authorizedCheckout({ root, preferences })
    if (
      match.destination?.root === destination.root &&
      match.common === common &&
      match.checkout
    )
      checkouts.push(match.checkout)
  }
  // Prefer the authorized owner checkout. A separately authorized linked
  // checkout can still index the shared refs using only its own HEAD.
  const root =
    checkouts.find((entry) => entry.root === destination.root)?.root ?? checkout.root
  return {
    repository: { project, common, root, checkouts, excludedRoots, excludedCheckoutIds },
  }
}

export async function pollGitActivity(props: { root?: string; limit?: number }) {
  if (readBoundFeature().featureId) return { git: [], gitCapped: false }
  const preferences = (await readExternalSettings()).settings.integrations[
    gitActivityPolicyId
  ]
  if (!preferences?.enabled) return { git: [], gitCapped: false }
  const candidates = props.root
    ? { roots: [props.root], capped: false }
    : await listExternalPolicyProjects({ preferences })
  const groups = new Set<string>()
  const git: { root: string; result: Record<string, unknown> & { state: string } }[] = []
  for (let index = 0; index < candidates.roots.length; index += 4) {
    const batch = await Promise.all(
      candidates.roots.slice(index, index + 4).map(async (root) => {
        try {
          const { repository } = await resolveGitActivityRepository({ root, preferences })
          if (!repository) return undefined
          const group = JSON.stringify([repository.project.projectId, repository.common])
          if (groups.has(group)) return undefined
          groups.add(group)
          const records = await reconcileActivity({
            root: repository.project.repositoryRoot,
          })
          const collected = await reconcileGitActivity({ repository, limit: props.limit })
          const { correlations } = await correlateGitActivity({
            repository,
            repositoryId: collected.repositoryId,
          })
          return {
            root: repository.project.repositoryRoot,
            result: {
              ...collected,
              correlations,
              recordFailures: records.failures,
              state: records.failures ? 'record-failures' : 'enabled',
            },
          }
        } catch {
          return { root, result: { state: 'unavailable' } }
        }
      }),
    )
    git.push(...batch.filter((result) => result !== undefined))
  }
  return { git, gitCapped: candidates.capped }
}
