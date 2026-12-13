import { backupDatabase } from '../../core/database/backupDatabase/backupDatabase'
import { getDatabase } from '../../core/database/databaseConnection/databaseConnection'
import { openDatabase } from '../../core/database/openDatabase/openDatabase'
import {
  DATABASE_ERROR_REASONS,
  DatabaseError,
} from '../../core/database/databaseError/databaseError'
import { inspectDatabase } from '../../core/database/inspectDatabase/inspectDatabase'
import { resolveDatabasePath } from '../../core/database/resolveDatabasePath/resolveDatabasePath'
import { AgentCenterError, ERROR_CODES } from '../../core/errors/AgentCenterError'
import { getStringFlag, type ParsedArgs } from '../parseArgs/parseArgs'

import type { CommandResult } from './types'

/**
 * `ac database <status|check|migrate|backup>`: the local database through the
 * shared core. It works outside a repository and without the desktop app. Output
 * describes the database; it never prints stored rows. `repositoryRoot`, when
 * known, keeps the database and backups out of the repository.
 */
export async function runDatabaseCommand(props: {
  args: ParsedArgs
  repositoryRoot?: string
}): Promise<CommandResult> {
  const subcommand = props.args.positionals[1]
  const databasePath = resolveDatabasePath({}).databasePath
  if (subcommand === 'status' || subcommand === 'check') {
    const health = inspectDatabase({
      databasePath,
      repositoryRoot: props.repositoryRoot,
      check: subcommand === 'check' ? 'full' : 'quick',
    }).health
    if (
      subcommand === 'check' &&
      (health.status === 'unhealthy' || health.status === 'unavailable')
    )
      throw new DatabaseError({
        reason:
          health.error?.reason === DATABASE_ERROR_REASONS.corrupt ||
          health.integrity?.ok === false
            ? DATABASE_ERROR_REASONS.corrupt
            : DATABASE_ERROR_REASONS.openFailed,
        message:
          health.error?.message ??
          'The database failed its integrity or migration check.',
        details: {
          path: databasePath,
          status: health.status,
          messages: health.integrity?.messages ?? [],
        },
      })
    return {
      data: health,
      human: [
        `Database ${health.status}: ${health.path}`,
        health.runtime.sqlite
          ? `SQLite ${health.runtime.sqlite}, FTS5 ${health.fts5 ? 'available' : 'unavailable'}`
          : '',
        health.integrity
          ? `Integrity (${health.integrity.check}): ${health.integrity.ok ? 'ok' : health.integrity.messages.join('; ')}`
          : '',
        ...health.migrations.map(
          (migration) =>
            `${migration.owner}: v${migration.appliedVersion}/${migration.latestVersion} ${migration.state}`,
        ),
        health.error ? `Error (${health.error.reason}): ${health.error.message}` : '',
      ]
        .filter(Boolean)
        .join('\n'),
    }
  }
  if (subcommand === 'migrate') {
    // The one deliberate path that may migrate the primary database from a
    // development checkout; getDatabase backs up a populated database first.
    getDatabase({
      databasePath,
      repositoryRoot: props.repositoryRoot,
      allowDevelopmentMigrations: true,
    })
    const migrations = inspectDatabase({
      databasePath,
      repositoryRoot: props.repositoryRoot,
    }).health.migrations
    return {
      data: { path: databasePath, migrations },
      human: [
        `Database migrated: ${databasePath}`,
        ...migrations.map(
          (migration) => `${migration.owner}: v${migration.appliedVersion}`,
        ),
      ].join('\n'),
    }
  }
  if (subcommand === 'backup') {
    // Back up what is there now: opening without migrating keeps a backup taken
    // before an upgrade free of the upgrade's own changes.
    const { database } = openDatabase({
      databasePath,
      repositoryRoot: props.repositoryRoot,
    })
    const backup = await backupDatabase({
      database,
      destination: getStringFlag({ args: props.args, name: 'output' }),
      repositoryRoot: props.repositoryRoot,
    })
      .then((result) => result.backup)
      .finally(() => database.close())
    return {
      data: backup,
      human: `Backup written: ${backup.path} (${backup.sizeBytes} bytes, integrity ok)`,
    }
  }
  throw new AgentCenterError({
    code: ERROR_CODES.invalidArguments,
    message: 'Usage: ac database <status|check|migrate|backup> [--output <file>]',
  })
}
