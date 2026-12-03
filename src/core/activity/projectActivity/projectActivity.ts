import { createHash, randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { statSync } from 'node:fs'
import { readFile, stat } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { promisify } from 'node:util'

import { getDatabase } from '../../database/databaseConnection/databaseConnection'
import { runTransaction } from '../../database/runTransaction/runTransaction'
import { resolveRepositoryRoot } from '../../repositories/featureRepository/resolveRepositoryRoot/resolveRepositoryRoot'

export type ActivityProject = { projectId: string; repositoryRoot: string }
export type ProjectLocation = {
  root: string
  checkoutWitness?: string
  gitWitness?: string
  remoteHint?: string
}

export function activityKey(props: { parts: readonly (string | number)[] }): string {
  return createHash('sha256').update(JSON.stringify(props.parts)).digest('hex')
}

const execGit = promisify(execFile)
const locations = new Map<string, { location: ProjectLocation; checkedAt: number }>()

export async function activityDirectoryWitness(props: {
  path: string
}): Promise<{ fingerprint?: string }> {
  const info = await stat(props.path, { bigint: true }).catch(() => undefined)
  if (!info?.isDirectory() || !info.ino || !info.birthtimeNs) return {}
  return {
    fingerprint: activityKey({
      parts: [String(info.dev), String(info.ino), String(info.birthtimeNs)],
    }),
  }
}

export async function inspectActivityLocation(props: {
  root: string
}): Promise<{ location: ProjectLocation }> {
  const { root } = await resolveRepositoryRoot({ root: props.root })
  const { fingerprint: checkoutWitness } = await activityDirectoryWitness({ path: root })
  const cached = locations.get(root)
  if (
    checkoutWitness &&
    cached?.location.checkoutWitness === checkoutWitness &&
    Date.now() - cached.checkedAt < 60_000
  )
    return { location: cached.location }
  const git = join(root, '.git')
  const gitInfo = await stat(git).catch(() => undefined)
  const gitPointer =
    gitInfo?.isFile() && gitInfo.size < 4096
      ? await readFile(git, 'utf8').catch(() => '')
      : ''
  const gitPath = gitPointer.startsWith('gitdir: ')
    ? resolve(root, gitPointer.slice(8).trim())
    : git
  const { fingerprint: gitWitness } = await activityDirectoryWitness({ path: gitPath })
  const remote =
    gitWitness &&
    (await execGit(
      'git',
      ['-C', root, 'config', '--local', '--get-regexp', '^remote\\..*\\.url$'],
      { timeout: 1000, maxBuffer: 32_768 },
    ).catch(() => undefined))
  const location = {
    root,
    checkoutWitness,
    gitWitness,
    remoteHint: remote
      ? activityKey({ parts: [remote.stdout.trim().split('\n').sort().join('\n')] })
      : undefined,
  }
  if (locations.size >= 128) locations.delete(locations.keys().next().value!)
  locations.set(root, { location, checkedAt: Date.now() })
  return { location }
}

export function registerActivityLocation(props: {
  location: ProjectLocation
  projectId?: string
  busyTimeoutMs?: number
}): { project: ActivityProject } {
  const { database } = getDatabase({
    repositoryRoot: props.location.root,
    busyTimeoutMs: props.busyTimeoutMs,
  })
  const current = () =>
    database
      .prepare('SELECT * FROM activity_locations WHERE root = ?')
      .get(props.location.root)
  const currentLocation = current()
  // A changed physical checkout at the same path can be a different project.
  if (
    !props.projectId &&
    currentLocation?.checkout_witness &&
    currentLocation.checkout_witness === props.location.checkoutWitness
  )
    return {
      project: {
        projectId: String(currentLocation.project_id),
        repositoryRoot: props.location.root,
      },
    }
  const { result } = runTransaction({
    database,
    run: () => {
      const stored = current()
      if (
        props.projectId &&
        !database
          .prepare('SELECT 1 FROM activity_projects WHERE id = ?')
          .get(props.projectId)
      )
        throw new Error('Unknown activity project ID.')
      const matches = database
        .prepare(`
        SELECT root, project_id, checkout_witness FROM activity_locations
        WHERE checkout_witness = ? OR git_witness = ?
        UNION
        SELECT root, project_id, checkout_witness FROM activity_location_history
        WHERE checkout_witness = ? OR git_witness = ?
      `)
        .all(
          props.location.checkoutWitness ?? null,
          props.location.gitWitness ?? null,
          props.location.checkoutWitness ?? null,
          props.location.gitWitness ?? null,
        )
        .filter((row) => {
          const info = statSync(String(row.root), { bigint: true, throwIfNoEntry: false })
          if (!info) return true
          const fingerprint = activityKey({
            parts: [String(info.dev), String(info.ino), String(info.birthtimeNs)],
          })
          return Boolean(row.checkout_witness && row.checkout_witness !== fingerprint)
        })
      const candidates = [...new Set(matches.map((row) => String(row.project_id)))]
      const existing =
        stored &&
        (!stored.checkout_witness ||
          !props.location.checkoutWitness ||
          stored.checkout_witness === props.location.checkoutWitness)
          ? String(stored.project_id)
          : undefined
      const projectId =
        props.projectId ??
        existing ??
        (candidates.length === 1 ? candidates[0] : randomUUID())
      // A v1 ID is retained as a permanent ID. Its original path is a legacy anchor.
      database
        .prepare(
          'INSERT INTO activity_projects (id, repository_root) VALUES (?, ?) ON CONFLICT(id) DO NOTHING',
        )
        .run(projectId, `activity:${projectId}`)
      if (
        stored?.checkout_witness &&
        stored.checkout_witness !== props.location.checkoutWitness
      )
        database
          .prepare('INSERT OR IGNORE INTO activity_location_history VALUES (?, ?, ?, ?)')
          .run(
            stored.root!,
            stored.checkout_witness,
            stored.git_witness ?? null,
            stored.project_id!,
          )
      database
        .prepare(`
        INSERT INTO activity_locations (root, project_id, checkout_witness, git_witness, remote_hint)
        VALUES (?, ?, ?, ?, ?) ON CONFLICT(root) DO UPDATE SET
          project_id = excluded.project_id,
          checkout_witness = COALESCE(excluded.checkout_witness, activity_locations.checkout_witness),
          git_witness = COALESCE(excluded.git_witness, activity_locations.git_witness),
          remote_hint = COALESCE(excluded.remote_hint, activity_locations.remote_hint)
      `)
        .run(
          props.location.root,
          projectId,
          props.location.checkoutWitness ?? null,
          props.location.gitWitness ?? null,
          props.location.remoteHint ?? null,
        )
      return { project: { projectId, repositoryRoot: props.location.root } }
    },
  })
  return result
}

export async function resolveActivityProject(props: {
  root: string
}): Promise<{ project: ActivityProject }> {
  return registerActivityLocation(await inspectActivityLocation(props))
}

export async function reassociateActivityProject(props: {
  root: string
  projectId: string
}): Promise<{ project: ActivityProject }> {
  const { location } = await inspectActivityLocation(props)
  return registerActivityLocation({ location, projectId: props.projectId })
}

export async function listActivityProjects(props: { root: string }) {
  const { location } = await inspectActivityLocation(props)
  const { database } = getDatabase({ repositoryRoot: location.root })
  const rows = database
    .prepare(`
    SELECT projects.id AS project_id, locations.root, locations.remote_hint
    FROM activity_projects AS projects LEFT JOIN activity_locations AS locations ON locations.project_id = projects.id
    ORDER BY locations.root, projects.id
  `)
    .all()
  return {
    projects: rows.map((row) => ({
      projectId: String(row.project_id),
      root: row.root ? String(row.root) : undefined,
      sameRemote: Boolean(location.remoteHint && row.remote_hint === location.remoteHint),
    })),
  }
}
