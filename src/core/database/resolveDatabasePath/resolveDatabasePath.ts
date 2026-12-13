import path from 'node:path'

import { resolveUserDataDirectory } from '../../storage/resolveUserDataDirectory/resolveUserDataDirectory'
import { DATABASE_ERROR_REASONS, DatabaseError } from '../databaseError/databaseError'
import { canonicalPath } from '../databaseIsolation/databaseIsolation'

export const databaseFileName = 'agent-center.sqlite'

/**
 * The installation's single database: `<userData>/agent-center.sqlite`.
 * `AGENT_CENTER_DATABASE_PATH` names the file directly for tests and tooling;
 * otherwise the user data folder decides, so an isolated profile
 * (`AGENT_CENTER_USER_DATA`) always gets its own database.
 */
export function resolveDatabasePath(props: {
  env?: NodeJS.ProcessEnv
  platform?: NodeJS.Platform
  home?: string
}): { databasePath: string } {
  const env = props.env ?? process.env
  const configured = env.AGENT_CENTER_DATABASE_PATH?.trim()
  if (configured) {
    if (!path.isAbsolute(configured))
      throw new DatabaseError({
        reason: DATABASE_ERROR_REASONS.invalidPath,
        message: 'AGENT_CENTER_DATABASE_PATH must be an absolute path.',
      })
    return { databasePath: path.resolve(configured) }
  }
  const userDataDirectory = resolveUserDataDirectory({
    env,
    platform: props.platform,
    home: props.home,
  }).userDataDirectory
  return { databasePath: path.join(userDataDirectory, databaseFileName) }
}

/**
 * Refuses a database or backup path inside a project repository, so operational
 * data is never written where it could be committed.
 */
export function assertOutsideRepository(props: {
  target: string
  repositoryRoot?: string
}): { target: string } {
  if (!props.repositoryRoot) return { target: props.target }
  const target = canonicalPath({ target: props.target }).canonical
  const root = canonicalPath({ target: props.repositoryRoot }).canonical
  const relative = path.relative(root, target)
  const inside =
    relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
  if (inside)
    throw new DatabaseError({
      reason: DATABASE_ERROR_REASONS.insideRepository,
      message:
        'Refusing to write the Agent Center database inside a project repository. Use the default application data location or set AGENT_CENTER_DATABASE_PATH outside the repository.',
    })
  return { target: props.target }
}
