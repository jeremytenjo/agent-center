import { projectDataDirectory } from '../../../storage/projectDataDirectory/projectDataDirectory'
import { lstat, readdir, realpath } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { readProjects } from '../../../repositories/readProjects/readProjects'
import { resolveUserDataDirectory } from '../../../storage/resolveUserDataDirectory/resolveUserDataDirectory'
import {
  activityDirectoryWitness,
  type ProjectLocation,
} from '../../projectActivity/projectActivity'
import type {
  ExternalPermission,
  ExternalPreferences,
} from '../externalConfig/externalConfig'
import {
  externalWorktreeList,
  findExternalCheckout,
  withinDirectory,
} from '../externalProjects/externalProjects'

function registeredProjects() {
  const { userDataDirectory } = resolveUserDataDirectory({})
  const { projects } = readProjects({
    file: join(userDataDirectory, 'projects.json'),
    legacyFile: join(userDataDirectory, 'project.json'),
    forAuthorization: true,
  })
  return {
    roots: projects.filter((project) => project.available).map((project) => project.path),
  }
}

async function activeTrustedDirectories(props: { preferences: ExternalPreferences }) {
  const directories = props.preferences.policy?.trustedDirectories ?? []
  const roots = await Promise.all(
    directories.map(async (entry) => {
      if ((await realpath(entry.root).catch(() => undefined)) !== entry.root)
        return undefined
      const { fingerprint } = await activityDirectoryWitness({ path: entry.root })
      return fingerprint === entry.witness ? entry.root : undefined
    }),
  )
  return { roots: roots.filter((root): root is string => root !== undefined) }
}

export function externalProjectExcluded(props: {
  preferences: ExternalPreferences
  location: ProjectLocation
}) {
  return {
    excluded: Boolean(
      props.preferences.exclusions?.some(
        (entry) =>
          entry.root === props.location.root ||
          entry.witness === props.location.checkoutWitness,
      ),
    ),
  }
}

async function directPermission(props: {
  preferences: ExternalPreferences
  location: ProjectLocation
  common?: string
}): Promise<{ permission?: ExternalPermission }> {
  const { checkoutWitness, root } = props.location
  if (!checkoutWitness || externalProjectExcluded(props).excluded) return {}
  const explicit = props.preferences.projects[checkoutWitness]
  if (explicit) {
    if (explicit.repositoryWitness) {
      const witness = props.common
        ? (await activityDirectoryWitness({ path: props.common })).fingerprint
        : undefined
      if (witness !== explicit.repositoryWitness) return {}
    }
    return { permission: explicit }
  }
  const scope = props.preferences.policy?.scope
  if (scope === 'registered' && props.common && registeredProjects().roots.includes(root))
    return { permission: { root } }
  // Linked checkouts are eligible through explicit registration or verified inheritance.
  if (scope !== 'trusted' || props.common !== join(root, '.git')) return {}
  const { roots } = await activeTrustedDirectories(props)
  return {
    permission: roots.some(
      (directory) =>
        withinDirectory({ directory, path: root }).relativePath !== undefined,
    )
      ? { root }
      : undefined,
  }
}

export async function resolveExternalPermission(props: {
  preferences: ExternalPreferences
  location: ProjectLocation
  common?: string
}): Promise<{ permission?: ExternalPermission }> {
  const direct = await directPermission(props)
  if (
    direct.permission ||
    !props.preferences.policy?.inheritWorktrees ||
    !props.common ||
    externalProjectExcluded(props).excluded
  )
    return direct
  const ownerRoot = dirname(props.common)
  const relative = withinDirectory({
    directory: join(projectDataDirectory({ root: ownerRoot }), 'worktrees'),
    path: props.location.root,
  }).relativePath
  if (props.common !== join(ownerRoot, '.git') || !relative) return {}
  const owner = await findExternalCheckout({ cwd: ownerRoot, explicit: true })
  if (!owner.location || !owner.location.checkoutWitness || owner.common !== props.common)
    return {}
  const { permission } = await directPermission({
    preferences: props.preferences,
    location: owner.location,
    common: owner.common,
  })
  if (!permission || permission.owner) return {}
  const { verifyExternalWorktree } =
    await import('../verifyExternalWorktree/verifyExternalWorktree')
  const { featureId } = await verifyExternalWorktree({
    root: ownerRoot,
    worktree: props.location.root,
  })
  return {
    permission: featureId
      ? {
          root: props.location.root,
          owner: ownerRoot,
          ownerWitness: owner.location.checkoutWitness,
          featureId,
        }
      : undefined,
  }
}

export async function listExternalPolicyProjects(props: {
  preferences: ExternalPreferences
}) {
  const roots = new Set(
    Object.values(props.preferences.projects).map((entry) => entry.root),
  )
  const scope = props.preferences.policy?.scope
  let capped = false
  if (scope === 'registered')
    registeredProjects().roots.forEach((root) => roots.add(root))
  if (scope === 'trusted') {
    const trusted = await activeTrustedDirectories(props)
    const directories = trusted.roots.map((path) => ({ path, depth: 0 }))
    const ignored = new Set(['.git', '.agent-center', 'node_modules'])
    let visited = 0
    for (const directory of directories) {
      const entries = await readdir(directory.path, { withFileTypes: true }).catch(
        () => [],
      )
      if (entries.some((entry) => entry.name === '.git' && entry.isDirectory()))
        roots.add(directory.path)
      for (const entry of entries) {
        if (++visited >= 20_000) break
        if (!entry.isDirectory() || ignored.has(entry.name)) continue
        if (directory.depth >= 8) {
          capped = true
          continue
        }
        directories.push({
          path: join(directory.path, entry.name),
          depth: directory.depth + 1,
        })
      }
      if (visited >= 20_000) {
        capped = true
        break
      }
    }
  }
  if (props.preferences.policy?.inheritWorktrees) {
    // Snapshot: the loop adds worktree roots to `roots`.
    for (const root of Array.from(roots)) {
      const git = await lstat(join(root, '.git')).catch(() => undefined)
      if (!git?.isDirectory()) continue
      const worktrees = await externalWorktreeList({ root })
      worktrees.roots
        .filter(
          (path) =>
            withinDirectory({
              directory: join(projectDataDirectory({ root: root }), 'worktrees'),
              path,
            }).relativePath,
        )
        .forEach((path) => roots.add(path))
    }
  }
  return { roots: [...roots], capped }
}

export async function authorizedDestination(props: {
  checkout: ProjectLocation
  permission: ExternalPermission
  preferences: ExternalPreferences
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
      !externalProjectExcluded({
        preferences: props.preferences,
        location: owner.location,
      }).excluded &&
      owner.location.checkoutWitness === props.permission.ownerWitness &&
      props.common &&
      props.common === owner.common
        ? owner.location
        : undefined,
  }
}
