import type { DatabaseSchema } from '../../../../../core/database/databaseSchemas/databaseSchemas'

export const publishingDatabaseSchema: DatabaseSchema = {
  owner: 'content-publishing',
  description: 'Publishing account references, authorized jobs and operational attempts',
  migrations: [
    {
      version: 1,
      name: 'Publishing accounts and queue',
      sql: `
      CREATE TABLE publishing_accounts (
        id TEXT PRIMARY KEY, destination TEXT NOT NULL, external_id TEXT NOT NULL,
        project_id TEXT, reference TEXT NOT NULL, metadata TEXT NOT NULL,
        connected INTEGER NOT NULL DEFAULT 1
      ) STRICT;
      CREATE UNIQUE INDEX publishing_account_identity
        ON publishing_accounts(destination, external_id, coalesce(project_id, ''))
        WHERE connected = 1;
      CREATE TABLE publishing_jobs (
        id TEXT PRIMARY KEY, project_id TEXT NOT NULL, checkout TEXT NOT NULL,
        content_id TEXT NOT NULL, feature_id TEXT, destination TEXT NOT NULL,
        account_id TEXT REFERENCES publishing_accounts(id), fingerprint TEXT NOT NULL,
        duplicate_key TEXT NOT NULL, payload TEXT NOT NULL, status TEXT NOT NULL,
        created_at INTEGER NOT NULL, due_at INTEGER NOT NULL, expires_at INTEGER NOT NULL,
        claim TEXT, lease_until INTEGER, attempts INTEGER NOT NULL DEFAULT 0,
        receipts TEXT NOT NULL DEFAULT '[]', diagnostic TEXT
      ) STRICT;
      CREATE UNIQUE INDEX publishing_job_payload ON publishing_jobs(duplicate_key)
        WHERE status != 'cancelled';
      CREATE INDEX publishing_job_queue ON publishing_jobs(project_id, checkout, status, due_at);
      CREATE TABLE publishing_attempts (
        job_id TEXT NOT NULL REFERENCES publishing_jobs(id), number INTEGER NOT NULL,
        started_at INTEGER NOT NULL, finished_at INTEGER, outcome TEXT,
        PRIMARY KEY(job_id, number)
      ) STRICT;
    `,
    },
    {
      version: 2,
      name: 'Publishing media checkpoints and token refresh leases',
      sql: `
      ALTER TABLE publishing_jobs ADD COLUMN prepared TEXT NOT NULL DEFAULT '[]';
      CREATE TABLE publishing_refresh_leases (
        destination TEXT NOT NULL, reference TEXT NOT NULL, claim TEXT NOT NULL, expires_at INTEGER NOT NULL,
        PRIMARY KEY(destination, reference)
      ) STRICT;
    `,
    },
    {
      version: 3,
      name: 'Publishing remote removal frees the payload for republication',
      sql: `
      DROP INDEX publishing_job_payload;
      CREATE UNIQUE INDEX publishing_job_payload ON publishing_jobs(duplicate_key)
        WHERE status NOT IN ('cancelled', 'removed');
    `,
    },
    {
      version: 4,
      name: 'Publishing accounts each project chooses from the global ones',
      sql: `
      CREATE TABLE publishing_account_projects (
        account_id TEXT NOT NULL REFERENCES publishing_accounts(id),
        project_id TEXT NOT NULL,
        selected INTEGER NOT NULL,
        PRIMARY KEY(account_id, project_id)
      ) STRICT;
    `,
    },
  ],
}
