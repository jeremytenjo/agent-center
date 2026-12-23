import type { RouteContext } from '../../../api/routeContext/routeContext'
import type { DebugRow } from '../../../../schemas/debug.schema'
import { resolveDatabasePath } from '../../../../core/database/resolveDatabasePath/resolveDatabasePath'
import { inspectDatabase } from '../../../../core/database/inspectDatabase/inspectDatabase'
import { join, dirname } from 'node:path'
import { readdir, stat } from 'node:fs/promises'
import {
  field,
  bytes,
  cleanLog,
  timestamp,
  diskUsage,
  userData,
} from '../debugViewFormat/debugViewFormat'
import { runGit } from '../../../../core/git/runGit/runGit'
import { readHostState } from '../../../../../desktop/hostSnapshot/hostState/hostState'
import {
  readUpdateLog,
  readUpdateHistory,
} from '../../../../../desktop/hostUpdateLog/hostUpdateLog'

export async function database(context: RouteContext): Promise<DebugRow[]> {
  const { databasePath } = resolveDatabasePath({})
  const { health } = inspectDatabase({
    databasePath,
    repositoryRoot: context.options.root,
  })
  const folder = join(dirname(databasePath), 'backups')
  const backupNames = await readdir(folder).catch(() => [])
  const backups = await Promise.all(
    backupNames
      .filter((name) => /^pre-migration-.*\.sqlite$/.test(name))
      .sort()
      .reverse()
      .slice(0, 30)
      .map(async (name) => ({
        name,
        info: await stat(join(folder, name)).catch(() => null),
      })),
  )
  return [
    {
      id: 'database',
      title: 'Local database',
      status: health.status,
      tone:
        health.status === 'healthy'
          ? 'good'
          : health.status === 'needs_migration'
            ? 'warning'
            : 'bad',
      fields: [
        field('Size', bytes(health.sizeBytes)),
        field('SQLite', health.runtime.sqlite ?? '—'),
        field(
          'Integrity',
          health.integrity ? (health.integrity.ok ? 'Passed' : 'Failed') : 'Unavailable',
        ),
        field('Journal', health.settings?.journalMode ?? '—'),
        field(
          'Backups',
          backupNames.filter((name) => /^pre-migration-.*\.sqlite$/.test(name)).length,
        ),
      ],
      ...(health.error ? { detail: cleanLog(health.error.message) } : {}),
    },
    ...health.migrations.map((migration): DebugRow => ({
      id: `migration:${migration.owner}`,
      title: migration.owner,
      status: migration.state,
      tone:
        migration.state === 'current'
          ? 'good'
          : migration.state === 'pending'
            ? 'warning'
            : 'bad',
      fields: [
        field('Applied version', migration.appliedVersion),
        field('Expected version', migration.latestVersion),
      ],
    })),
    ...backups.map(({ name, info }): DebugRow => ({
      id: name,
      title: 'Migration backup',
      fields: [
        field('File', name),
        field('Size', info ? bytes(info.size) : 'Unavailable'),
        field('Created', timestamp(info?.mtime.toISOString())),
      ],
    })),
  ]
}

export async function worktrees(context: RouteContext): Promise<DebugRow[]> {
  const workspaces = await context.workspaces.list().catch(() => [])
  return Promise.all(
    workspaces.slice(0, 100).map(async (workspace): Promise<DebugRow> => {
      const [status, size] = await Promise.all([
        runGit({
          root: workspace.path,
          args: ['status', '--porcelain'],
          timeoutMs: 5000,
        }),
        workspace.main ? Promise.resolve('—') : diskUsage(workspace.path),
      ])
      const clean = status.ok && !status.stdout
      const merged =
        !workspace.main &&
        clean &&
        workspace.branch &&
        (
          await runGit({
            root: context.options.root,
            args: ['merge-base', '--is-ancestor', workspace.branch, 'main'],
            timeoutMs: 5000,
          })
        ).ok
      return {
        id: workspace.id,
        title: workspace.name,
        status: workspace.main
          ? 'Main'
          : !status.ok
            ? 'Unavailable'
            : clean
              ? 'Clean'
              : 'Changes present',
        tone: clean ? 'good' : 'neutral',
        fields: [
          field('Branch', workspace.branch ?? 'Detached'),
          field('Disk usage', size),
          field('Last commit', timestamp(workspace.lastModified)),
          field(
            'Cleanup',
            workspace.main
              ? 'Main checkout'
              : merged
                ? 'Clean and merged'
                : 'Keep for review',
          ),
        ],
      }
    }),
  )
}

export async function updates(): Promise<DebugRow[]> {
  const [state, update, { entries }, previewRevision] = await Promise.all([
    readHostState({ userData: userData() }),
    readUpdateLog({ userData: userData(), maxLines: 10 }),
    readUpdateHistory({ userData: userData() }),
    process.env.AGENT_CENTER_HOME
      ? runGit({
          root: process.env.AGENT_CENTER_HOME,
          args: ['rev-parse', 'HEAD'],
          timeoutMs: 2000,
        })
      : Promise.resolve(null),
  ])
  return [
    {
      id: 'build',
      title: 'Agent Center build',
      fields: [
        field(
          'Running build',
          process.env.AGENT_CENTER_BUILD === 'dev' ? 'Preview' : 'Agent Center',
        ),
        field('Installed commit', state.current?.commit ?? 'Source checkout'),
        field(
          'Running revision',
          previewRevision?.ok ? previewRevision.stdout : (state.current?.commit ?? '—'),
        ),
        field('Previous commit', state.previous?.commit ?? '—'),
        field('Installed at', timestamp(state.current?.createdAt)),
      ],
    },
    ...(update
      ? [
          {
            id: 'update',
            title: 'Latest update',
            status: update.finishedAt
              ? update.ok
                ? 'Succeeded'
                : 'Failed'
              : 'In progress',
            tone: (update.finishedAt
              ? update.ok
                ? 'good'
                : 'bad'
              : 'neutral') as DebugRow['tone'],
            fields: [
              field('Started', update.startedAt),
              field('Finished', timestamp(update.finishedAt)),
              field('Target commit', update.summary?.to ?? '—'),
              field('Changes', update.summary?.total ?? '—'),
            ],
            ...(update.message ? { detail: cleanLog(update.message) } : {}),
          },
        ]
      : []),
    ...entries
      .filter((entry) => entry.startedAt !== update?.startedAt)
      .map((entry): DebugRow => ({
        id: `update:${entry.startedAt}`,
        title: 'Previous update',
        status: entry.ok ? 'Succeeded' : 'Failed',
        tone: entry.ok ? 'good' : 'bad',
        fields: [
          field('Started', entry.startedAt),
          field('Finished', entry.finishedAt),
          field('Commit', entry.commit ?? '—'),
        ],
        ...(entry.message ? { detail: cleanLog(entry.message) } : {}),
      })),
  ]
}
