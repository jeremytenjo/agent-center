/**
 * Development commands for the local Agent Center database.
 *
 *   npm run db:status            health, settings, FTS5 and migration state
 *   npm run db:check             full integrity check
 *   npm run db:migrate           apply pending migrations
 *   npm run db:backup [-- --output <file>]
 *
 * The database is the one `resolveDatabasePath` names; set
 * AGENT_CENTER_USER_DATA or AGENT_CENTER_DATABASE_PATH to target another one.
 * Output is JSON. Nothing here prints stored rows.
 */
import { backupDatabase } from '../../src/core/database/backupDatabase/backupDatabase'
import {
  closeAllDatabases,
  getDatabase,
} from '../../src/core/database/databaseConnection/databaseConnection'
import { isDatabaseError } from '../../src/core/database/databaseError/databaseError'
import { inspectDatabase } from '../../src/core/database/inspectDatabase/inspectDatabase'
import { resolveDatabasePath } from '../../src/core/database/resolveDatabasePath/resolveDatabasePath'

const usage = 'Usage: database.ts <status|check|migrate|backup> [--output <file>]'

async function run(props: {
  args: string[]
}): Promise<{ output: unknown; exitCode: number }> {
  const databasePath = resolveDatabasePath({}).databasePath
  const repositoryRoot = process.env.AC_ROOT ?? process.cwd()
  const command = props.args[0]
  if (command === 'status' || command === 'check') {
    const health = inspectDatabase({
      databasePath,
      repositoryRoot,
      check: command === 'check' ? 'full' : 'quick',
    }).health
    return {
      output: health,
      exitCode: health.status === 'unhealthy' || health.status === 'unavailable' ? 1 : 0,
    }
  }
  if (command === 'migrate') {
    const database = getDatabase({ databasePath, repositoryRoot }).database
    return {
      output: {
        path: databasePath,
        migrations: inspectDatabase({ databasePath, repositoryRoot }).health.migrations,
        open: database.isOpen,
      },
      exitCode: 0,
    }
  }
  if (command === 'backup') {
    const outputIndex = props.args.indexOf('--output')
    const database = getDatabase({ databasePath, repositoryRoot }).database
    const result = await backupDatabase({
      database,
      destination: outputIndex >= 0 ? props.args[outputIndex + 1] : undefined,
      repositoryRoot,
    })
    return { output: result.backup, exitCode: 0 }
  }
  return {
    output: { error: { code: 'E_INVALID_ARGUMENTS', message: usage } },
    exitCode: 2,
  }
}

run({ args: process.argv.slice(2) })
  .then((result) => {
    console.log(JSON.stringify(result.output, null, 2))
    process.exitCode = result.exitCode
  })
  .catch((error: unknown) => {
    if (!isDatabaseError(error)) throw error
    console.log(JSON.stringify(error.toJSON(), null, 2))
    process.exitCode = error.exitCode
  })
  .finally(() => closeAllDatabases())
