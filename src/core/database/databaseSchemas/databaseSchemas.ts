import { publishingDatabaseSchema } from '../../publishing/publishingDatabaseSchema/publishingDatabaseSchema'
import { editorialGenerationDatabaseSchema } from '../../content/editorialGenerationDatabaseSchema/editorialGenerationDatabaseSchema'
import { writingDatabaseSchema } from '../../writing/writingDatabaseSchema/writingDatabaseSchema'

import { contentDatabaseSchema } from '../../content/contentDatabaseSchema/contentDatabaseSchema'

import { knowledgeDatabaseSchema } from '../../knowledge/knowledgeDatabaseSchema/knowledgeDatabaseSchema'
import { activityDatabaseSchema } from '../../activity/activityDatabaseSchema/activityDatabaseSchema'
import { DATABASE_ERROR_REASONS, DatabaseError } from '../databaseError/databaseError'

/**
 * One forward-only step of a feature's schema. `sql` runs inside a transaction
 * the migration runner owns, so it must not contain its own BEGIN, COMMIT,
 * ROLLBACK or END statements. Never edit a migration after it ships: add a new
 * version instead, because applied migrations are checked by checksum.
 */
export type DatabaseMigration = {
  version: number
  name: string
  sql: string
  /** Prepends repair SQL only for this exact historical prerequisite. */
  legacyPrerequisite?: { version: number; checksum: string; sql: string }
}

/**
 * The tables one feature owns. Owners are kebab-case feature ids. Versions
 * start at 1 and increase by one.
 */
export type DatabaseSchema = {
  owner: string
  description: string
  migrations: DatabaseMigration[]
}

/**
 * Every schema the application uses. A feature that stores operational data
 * registers its schema here. Repository
 * files stay authoritative: tables either hold non-rebuildable operational
 * records or derived indexes that can be rebuilt from the repository.
 */
export const databaseSchemas: DatabaseSchema[] = [
  activityDatabaseSchema,
  knowledgeDatabaseSchema,
  contentDatabaseSchema,
  editorialGenerationDatabaseSchema,
  writingDatabaseSchema,
  publishingDatabaseSchema,
]

const ownerPattern = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/
const transactionStatement = /^\s*(BEGIN|COMMIT|END|ROLLBACK)\b/im
const triggerBody = /(^\s*CREATE TRIGGER\b[^;]*?)\bBEGIN\b[\s\S]*?^\s*END;/gim

function invalid(props: {
  message: string
  owner?: string
  version?: number
}): DatabaseError {
  return new DatabaseError({
    reason: DATABASE_ERROR_REASONS.migrationInvalid,
    message: props.message,
    details: {
      ...(props.owner ? { owner: props.owner } : {}),
      ...(props.version !== undefined ? { version: props.version } : {}),
    },
  })
}

/** Checks the registry shape before any migration runs. */
export function validateDatabaseSchemas(props: { schemas: DatabaseSchema[] }): {
  schemas: DatabaseSchema[]
} {
  const owners = new Set<string>()
  props.schemas.forEach((schema) => {
    if (!ownerPattern.test(schema.owner))
      throw invalid({
        message: `Database schema owner "${schema.owner}" must be a kebab-case feature id.`,
        owner: schema.owner,
      })
    if (owners.has(schema.owner))
      throw invalid({
        message: `Database schema owner "${schema.owner}" is registered twice.`,
        owner: schema.owner,
      })
    owners.add(schema.owner)
    schema.migrations.forEach((migration, index) => {
      if (migration.version !== index + 1)
        throw invalid({
          message: `Migrations for "${schema.owner}" must be numbered 1, 2, 3… in order; found version ${migration.version} at position ${index + 1}.`,
          owner: schema.owner,
          version: migration.version,
        })
      if (!migration.name.trim() || !migration.sql.trim())
        throw invalid({
          message: `Migration ${schema.owner} v${migration.version} needs a name and SQL.`,
          owner: schema.owner,
          version: migration.version,
        })
      const legacy = migration.legacyPrerequisite
      if (
        legacy &&
        (!Number.isInteger(legacy.version) ||
          legacy.version < 1 ||
          legacy.version >= migration.version ||
          !/^[a-f0-9]{64}$/.test(legacy.checksum) ||
          !legacy.sql.trim())
      )
        throw invalid({
          message: `Migration ${schema.owner} v${migration.version} requires an exact checksum and SQL for an earlier version.`,
          owner: schema.owner,
          version: migration.version,
        })
      if (
        [migration.sql, legacy?.sql ?? ''].some((sql) =>
          transactionStatement.test(sql.replace(triggerBody, '$1')),
        )
      )
        throw invalid({
          message: `Migration ${schema.owner} v${migration.version} must not control transactions; the runner wraps each migration in one.`,
          owner: schema.owner,
          version: migration.version,
        })
    })
  })
  return { schemas: props.schemas }
}
